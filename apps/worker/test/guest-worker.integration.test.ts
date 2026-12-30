import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GcsGuestGateStorage, LocalObjectStorage, meterGuestCall } from "@everlast-lm/cloud";
import {
  acceptReceivedSource,
  admitLinkedImport,
  createDatabase,
  createGuestQuotaGate,
  createNotebook,
  getSourceById,
  reserveSources,
  type Pool,
} from "@everlast-lm/db";
import {
  createTestDatabase,
  seedTestGuestInvitation,
  type TestDatabase,
} from "@everlast-lm/db/testing";
import { buildPdf } from "@everlast-lm/testkit/pdf-builder";
import { createAudioAdapter, createVideoAdapter } from "../src/ingestion/media.ts";
import { normalizeSource, type IngestionDeps } from "../src/ingestion/pipeline.ts";
import { createWebAdapter, type Transport } from "../src/ingestion/web.ts";
import { createWorkerHandler } from "../src/server.ts";

/**
 * [022-guest-invitation-access] T024 — Worker guest source byte/word limits, embedding quota
 * enforcement, and GCS activity watermark updates on job completion (FR-GA-04, FR-GA-05, SC-005).
 */
describe("Worker guest quotas & activity watermark (FR-GA-04, FR-GA-05)", () => {
  let db: TestDatabase;
  let pool: Pool;
  let storageRoot: string;
  let storage: LocalObjectStorage;
  let gate: GcsGuestGateStorage;

  beforeAll(async () => {
    db = await createTestDatabase();
    pool = db.pool;
    storageRoot = mkdtempSync(join(tmpdir(), "everlast-worker-guest-"));
    storage = new LocalObjectStorage({ root: storageRoot, publicBaseUrl: "http://127.0.0.1:8080" });
    gate = new GcsGuestGateStorage(storage, { activityThrottleMs: 0 });
  });

  afterAll(async () => {
    await db.drop();
    rmSync(storageRoot, { recursive: true, force: true });
  });

  async function enqueueTextSource(userId: string, notebookId: string, text: string) {
    const attemptId = randomUUID();
    const [reserved] = await reserveSources(pool, userId, notebookId, [
      {
        attempt_id: attemptId,
        title: "doc.txt",
        media_type: "text/plain",
        declared_bytes: Buffer.byteLength(text, "utf8"),
      },
    ]);
    const source = reserved!.source!;
    const objectName = `notebooks/${notebookId}/sources/${source.id}/raw`;
    const written = await storage.write(objectName, Buffer.from(text, "utf8"), "text/plain");
    await acceptReceivedSource(pool, {
      sourceId: source.id,
      attemptId,
      actualBytes: written.size,
      objectName,
      objectGeneration: written.generation,
    });
    return source.id;
  }

  it("enforces guest word/byte caps, deducts embedding quota, rejects exhausted guest ingestion, and touches GCS activity", async () => {
    const seeded = await seedTestGuestInvitation(pool, {
      maxAiRequests: 1,
      maxTotalTokens: 10_000,
      maxSourceBytes: 10_000,
      maxSourceWords: 120,
    });
    await pool.query(
      `UPDATE users SET guest_status = 'active', guest_activated_at = now(), guest_expires_at = now() + interval '24 hours' WHERE id = $1`,
      [seeded.guestUserId],
    );
    const database = createDatabase(pool);
    const { notebook } = await createNotebook(database, seeded.guestUserId, { title: "Guest NB" });

    let embedCalls = 0;
    const worker = createWorkerHandler(
      {
        pool,
        storage,
        embedder: {
          model: "test-embedder",
          embed(texts) {
            embedCalls += 1;
            return meterGuestCall({ request: texts, usage: () => ({ inputTokens: 75 }) }, () =>
              Promise.resolve(texts.map(() => Array.from({ length: 768 }, () => 0.01))),
            );
          },
        },
        ocr: { name: "none", recognize: () => Promise.resolve(new Map()) },
      },
      { GUEST_ACCESS_ENABLED: "true" },
    );

    // 1. Source exceeding guest maxSourceWords (120) fails with SourceOversizedWords and 0 embed calls.
    const tooManyWordsId = await enqueueTextSource(
      seeded.guestUserId,
      notebook.id,
      Array.from({ length: 130 }, (_, i) => `word${i}`).join(" "),
    );
    await worker.drain();
    const s1 = await pool.query<{ status: string; failure_code: string | null }>(
      "SELECT status, failure_code FROM sources WHERE id = $1",
      [tooManyWordsId],
    );
    expect(s1.rows[0]?.status).toBe("Failed");
    expect(s1.rows[0]?.failure_code).toBe("SourceOversizedWords");
    expect(embedCalls).toBe(0);

    // 2. Valid small source succeeds, counts 75 tokens and no request ([027] T013, FR-GA-07), and updates GCS activity watermark!
    const validId = await enqueueTextSource(
      seeded.guestUserId,
      notebook.id,
      "Everlast LM demo grounded source paragraph.",
    );
    await worker.drain();
    const s2 = await pool.query<{ status: string }>("SELECT status FROM sources WHERE id = $1", [
      validId,
    ]);
    expect(s2.rows[0]?.status).toBe("Ready");
    expect(embedCalls).toBe(1);

    const ledger = await pool.query<{ requests_used: number; tokens_used: string }>(
      "SELECT requests_used, tokens_used FROM guest_quota_ledgers WHERE guest_user_id = $1",
      [seeded.guestUserId],
    );
    expect(ledger.rows[0]?.requests_used).toBe(0);
    expect(Number(ledger.rows[0]?.tokens_used)).toBe(75);
    expect(await gate.readLastActivity()).not.toBeNull();

    // 3. Another source after the only request was used -> fails cleanly with GuestQuotaExceeded & 0 additional embed calls.
    await pool.query("UPDATE guest_quota_ledgers SET requests_used = 1 WHERE guest_user_id = $1", [
      seeded.guestUserId,
    ]);
    const exhaustedId = await enqueueTextSource(
      seeded.guestUserId,
      notebook.id,
      "Second source after AI quota exhaustion.",
    );
    await worker.drain();
    const s3 = await pool.query<{ status: string; failure_code: string | null }>(
      "SELECT status, failure_code FROM sources WHERE id = $1",
      [exhaustedId],
    );
    expect(s3.rows[0]?.status).toBe("Failed");
    expect(s3.rows[0]?.failure_code).toBe("GuestQuotaExceeded");
    expect(embedCalls).toBe(1);
  });

  /** [027-fair-guest-allowance] T019 — Scans and recordings are billed by page and minute (FR-GA-05, FR-SI-01). */
  describe("text recognition and transcription (FR-GA-05, FR-SI-01, Gate v4.7 #3)", () => {
    const SCAN = "Text from the scan.";
    const scannedPdf = buildPdf([{ kind: "image" }]);
    const mixedPdf = buildPdf([{ kind: "text", lines: ["Page with text."] }, { kind: "image" }]);
    const PAGE = "https://media.example.test/v/1";
    const pages: Record<string, { type: string; body: string | Buffer }> = {
      [PAGE]: { type: "text/html", body: `<video src="/clip.mp4"></video>` },
      "https://media.example.test/clip.mp4": { type: "video/mp4", body: "clip" },
      "https://media.example.test/captions.vtt": {
        type: "text/vtt",
        body: "WEBVTT\n\n00:00:00.000 --> 00:00:02.000\nCaptions work.\n",
      },
      "https://media.example.test/scan.pdf": { type: "application/pdf", body: scannedPdf },
    };
    const transport: Transport = {
      request(req) {
        const page = pages[req.url.toString()];
        return Promise.resolve({
          status: page ? 200 : 404,
          headers: { "content-type": page?.type ?? "text/plain" },
          body: (async function* () {
            await Promise.resolve();
            yield Buffer.from(page?.body ?? "no");
          })(),
        });
      },
    };

    async function account(kind: "guest" | "owner") {
      let userId: string = randomUUID();
      if (kind === "guest") {
        userId = (await seedTestGuestInvitation(pool)).guestUserId;
        await pool.query(
          `UPDATE users SET guest_status = 'active', guest_activated_at = now(), guest_expires_at = now() + interval '24 hours' WHERE id = $1`,
          [userId],
        );
      } else {
        await pool.query("INSERT INTO users (id, issuer, subject) VALUES ($1, 'iss', $2)", [
          userId,
          userId,
        ]);
      }
      const { notebook } = await createNotebook(createDatabase(pool), userId, { title: "Media" });
      const paid = { ocr: 0, transcriptions: 0 };
      const transcriber = {
        name: "test-asr",
        transcribe: () => {
          paid.transcriptions += 1;
          return Promise.resolve({ words: [{ text: "Spoken", start_ms: 0, end_ms: 400 }] });
        },
      };
      const web = {
        resolver: {
          lookup: () => Promise.resolve([{ address: "93.184.216.34", family: 4 as const }]),
        },
        transport,
        policy: { privateNetworks: [], allowedPrivateHosts: [] },
      };
      const deps: IngestionDeps = {
        pool,
        storage,
        embedder: { model: "unused", embed: () => Promise.resolve([]) },
        ocr: {
          name: "test-ocr",
          recognize: (_bytes, scanned) => {
            paid.ocr += 1;
            return Promise.resolve(new Map(scanned.map((page) => [page, SCAN])));
          },
        },
        adapters: {
          audio: createAudioAdapter({ transcriber }),
          video: createVideoAdapter({ transcriber, storage, web }),
          web: createWebAdapter(web),
        },
        guestQuota: createGuestQuotaGate(pool, { process: "worker" }),
      };
      const textOf = async (sourceId: string) => {
        const source = (await getSourceById(pool, sourceId))!;
        const { doc } = await normalizeSource(deps, source, () => Promise.resolve());
        return doc.pages.map((p) => p.text).join(" ");
      };
      return {
        userId,
        paid,
        async upload(mediaType: string, bytes: Buffer) {
          const attemptId = randomUUID();
          const [reserved] = await reserveSources(pool, userId, notebook.id, [
            {
              attempt_id: attemptId,
              title: "file",
              media_type: mediaType,
              declared_bytes: bytes.length,
            },
          ]);
          const sourceId = reserved!.source!.id;
          const objectName = `notebooks/${notebook.id}/sources/${sourceId}/raw`;
          const written = await storage.write(objectName, bytes, mediaType);
          await acceptReceivedSource(pool, {
            sourceId,
            attemptId,
            actualBytes: written.size,
            objectName,
            objectGeneration: written.generation,
          });
          return textOf(sourceId);
        },
        async link(kind: "web" | "video", url: string) {
          const admitted = await admitLinkedImport(pool, userId, notebook.id, {
            attempt_id: randomUUID(),
            kind,
            url,
          });
          return textOf(admitted.source.id);
        },
      };
    }

    it("starts neither for a guest and names the reason", async () => {
      const guest = await account("guest");
      const unavailable = expect.objectContaining({ code: "GuestFileTypeUnavailable" });
      await expect(guest.upload("application/pdf", scannedPdf)).rejects.toEqual(unavailable);
      await expect(guest.upload("audio/mpeg", Buffer.from("sound"))).rejects.toEqual(unavailable);
      await expect(guest.link("video", PAGE)).rejects.toEqual(unavailable);
      await expect(guest.link("web", "https://media.example.test/scan.pdf")).rejects.toEqual(
        unavailable,
      );
      expect(await guest.upload("application/pdf", mixedPdf)).toBe("Page with text.");
      expect(guest.paid).toEqual({ ocr: 0, transcriptions: 0 });
    });

    it("still imports captions, and reads nothing once the allowance is used up", async () => {
      const guest = await account("guest");
      const captions = "https://media.example.test/captions.vtt";
      expect(await guest.link("video", captions)).toBe("Captions work.");
      await pool.query(
        "UPDATE guest_quota_ledgers SET requests_used = max_ai_requests WHERE guest_user_id = $1",
        [guest.userId],
      );
      await expect(guest.link("video", captions)).rejects.toMatchObject({
        code: "GuestQuotaExceeded",
      });
    });

    it("keeps both for owner accounts", async () => {
      const owner = await account("owner");
      expect(await owner.upload("application/pdf", scannedPdf)).toBe(SCAN);
      expect(await owner.upload("application/pdf", mixedPdf)).toBe(`Page with text. ${SCAN}`);
      expect(await owner.upload("audio/mpeg", Buffer.from("sound"))).toBe("Spoken");
      expect(await owner.link("video", PAGE)).toBe("Spoken");
      expect(await owner.link("web", "https://media.example.test/scan.pdf")).toBe(SCAN);
      expect(owner.paid).toEqual({ ocr: 3, transcriptions: 2 });
    });
  });
});
