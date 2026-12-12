import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  TranscriptSegmentViewSchema,
  UnifiedDocumentChunkSchema,
  uuidv7,
  type TranscriptSegmentView,
} from "@everlast-lm/contracts";
import { HashingTestEmbedder, LocalObjectStorage } from "@everlast-lm/cloud";
import { getSourceById, publishReadySource } from "@everlast-lm/db";
import {
  INTERVIEW_CITED_MS,
  INTERVIEW_CITED_STATEMENT,
  shortWav,
} from "@everlast-lm/testkit/multimodal-fixtures";
import { readJson, startTestApi, type TestApi } from "./support.ts";

/**
 * [019-multimodal-analytics] T010 — Ported from v4.0-legacy `apps/api/test/media-content.test.ts` (FR-SI-01/04/05,
 * FR-GC-03, FR-PL-01, C-01/C-02, DEV-08). Verifies real-endpoint `FR-PL-01` media headers
 * (`Cache-Control: private, no-store`, `Cross-Origin-Resource-Policy: cross-origin`, `Vary: Origin`).
 */

interface UploadAdmissionItem {
  source: { id: string };
  upload: { url: string; headers: Record<string, string> };
}

interface MediaContentResponse {
  source: { id: string; viewer_kind: string; media_type: string };
  transcript: TranscriptSegmentView[];
  chunks: Array<{
    chunk_id: string;
    text: string;
    locator: { start_ms?: number; end_ms?: number };
  }>;
  player: { type: string; url: string; duration_ms: number };
  highlight: {
    chunk_id: string;
    page_number: number;
    start_ms: number;
    end_ms: number;
    display_time: string;
  } | null;
}

class LateBoundLocalStorage extends LocalObjectStorage {
  resolvedBaseUrl = "";

  override async createUploadUrl(
    name: string,
    options: { contentType: string; maxBytes: number; expiresAt: Date },
  ) {
    const cap = await super.createUploadUrl(name, options);
    return {
      ...cap,
      url: cap.url.replace("http://placeholder.local", this.resolvedBaseUrl),
    };
  }
}

let api: TestApi;
let dir: string;
let storage: LateBoundLocalStorage;
const embedder = new HashingTestEmbedder({ NODE_ENV: "test" });

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "everlast-media-"));
  storage = new LateBoundLocalStorage({ root: dir, publicBaseUrl: "http://placeholder.local" });
  api = await startTestApi({
    env: { CORS_ORIGIN: "https://app.example.test" },
    overrides: { embedder, storage },
  });
  storage.resolvedBaseUrl = api.baseUrl;
});

afterAll(async () => {
  await api.close();
  await rm(dir, { recursive: true, force: true });
});

async function audioSource(as: string) {
  const nb = (
    await readJson<{ notebook: { id: string } }>(
      await api.fetch("/api/notebooks", { method: "POST", as, json: {} }),
    )
  ).notebook.id;
  const bytes = shortWav(270_000);
  const attempt = randomUUID();
  const admitted = await api.fetch(`/api/notebooks/${nb}/sources/uploads`, {
    method: "POST",
    as,
    json: {
      files: [{ attempt_id: attempt, file_name: "Interview.wav", declared_bytes: bytes.length }],
    },
  });
  const item = (await readJson<{ items: UploadAdmissionItem[] }>(admitted)).items[0]!;
  const upload = await fetch(item.upload.url, {
    method: "PUT",
    headers: item.upload.headers,
    body: new Uint8Array(bytes),
  });
  expect(upload.ok).toBe(true);
  const receipt = await api.fetch(`/api/notebooks/${nb}/sources/${item.source.id}/complete`, {
    method: "POST",
    as,
    json: { attempt_id: attempt },
  });
  expect(receipt.ok).toBe(true);

  const sourceId = item.source.id;
  const received = await getSourceById(api.db.pool, sourceId);
  if (!received?.object_name || !received.object_generation) {
    throw new Error("Fixture audio upload was not received");
  }
  const pages = [
    {
      page_number: 1,
      text: "We discussed the depot rollout schedule.",
      start_ms: 0,
      end_ms: 3_000,
    },
    {
      page_number: 2,
      text: INTERVIEW_CITED_STATEMENT,
      start_ms: INTERVIEW_CITED_MS,
      end_ms: 264_000,
    },
  ];
  const embeddings = await embedder.embed(pages.map((page) => page.text));
  const chunks = pages.map((page, i) => ({
    chunk: {
      chunk_id: uuidv7(),
      source_id: sourceId,
      revision: 1,
      locator: { start_ms: page.start_ms, end_ms: page.end_ms },
      token_count: page.text.split(/\s+/).length,
      text: page.text,
    },
    embedding: embeddings[i]!,
    anchorPage: page.page_number,
  }));
  const publication = await publishReadySource(api.db.pool, {
    sourceId,
    attemptId: attempt,
    revision: 1,
    byteSize: bytes.length,
    wordCount: chunks.reduce((sum, entry) => sum + entry.chunk.token_count, 0),
    pageCount: pages.length,
    embeddingModel: embedder.model,
    pages,
    chunks,
    manifest: {
      viewerKind: "transcript",
      mediaDurationMs: 270_000,
      mediaObjectName: received.object_name,
      mediaObjectGeneration: received.object_generation,
      player: { type: "audio" },
    },
  });
  expect(publication).toEqual({ published: true, revision: 1 });
  return { nb, sourceId, bytes };
}

describe("transcript Inspector (FR-SI-04, Gate v3.0 #1)", () => {
  it("MEDIA-API-01: content returns time_span chunks, transcript segments with derived display_time and an audio player", async () => {
    const as = "media-1";
    const { nb, sourceId } = await audioSource(as);
    const content = await readJson<MediaContentResponse>(
      await api.fetch(`/api/notebooks/${nb}/sources/${sourceId}/content`, { as }),
    );
    expect(content.source).toMatchObject({
      id: sourceId,
      viewer_kind: "transcript",
      media_type: "audio/wav",
    });
    expect(content.transcript.length).toBeGreaterThan(0);
    for (const seg of content.transcript) TranscriptSegmentViewSchema.parse(seg);
    for (const chunk of content.chunks) {
      expect(UnifiedDocumentChunkSchema.parse(chunk).locator).not.toHaveProperty("display_time");
    }
    expect(content.player).toMatchObject({ type: "audio", duration_ms: 270_000 });
    expect(content.player.url).toMatch(/^\/media\/[A-Za-z0-9_.-]+$/);
  });

  it("MEDIA-API-02: opening via the 04:15 citation highlights the segment at 255000 ms with display_time 04:15", async () => {
    const as = "media-2";
    const { nb, sourceId } = await audioSource(as);
    const all = await readJson<MediaContentResponse>(
      await api.fetch(`/api/notebooks/${nb}/sources/${sourceId}/content`, { as }),
    );
    const cited = all.chunks.find((c) => c.text.includes(INTERVIEW_CITED_STATEMENT))!;
    const content = await readJson<MediaContentResponse>(
      await api.fetch(
        `/api/notebooks/${nb}/sources/${sourceId}/content?chunk_id=${cited.chunk_id}`,
        { as },
      ),
    );
    expect(content.highlight).toMatchObject({
      chunk_id: cited.chunk_id,
      start_ms: INTERVIEW_CITED_MS,
      end_ms: cited.locator.end_ms,
      display_time: "04:15",
    });
    expect(
      content.transcript.some(
        (s) =>
          s.page_number === content.highlight?.page_number && s.start_ms === INTERVIEW_CITED_MS,
      ),
    ).toBe(true);
  });
});

describe("authorized media proxy & FR-PL-01 headers (FR-SI-05, NFR-SEC-02, FR-PL-01)", () => {
  it("MEDIA-API-03: the player URL streams full and ranged bytes with FR-PL-01 headers; tampered tokens are refused", async () => {
    const as = "media-3";
    const { nb, sourceId, bytes } = await audioSource(as);
    const { player } = await readJson<MediaContentResponse>(
      await api.fetch(`/api/notebooks/${nb}/sources/${sourceId}/content`, { as }),
    );
    const full = await api.fetch(player.url, { headers: { origin: "https://app.example.test" } });
    expect(full.status).toBe(200);
    expect(full.headers.get("content-type")).toBe("audio/wav");
    expect(full.headers.get("accept-ranges")).toBe("bytes");
    expect(full.headers.get("cache-control")).toBe("private, no-store");
    expect(full.headers.get("cross-origin-resource-policy")).toBe("cross-origin");
    expect(full.headers.get("vary")).toMatch(/origin/i);
    expect(Buffer.from(await full.arrayBuffer()).length).toBe(bytes.length);

    const ranged = await api.fetch(player.url, { headers: { range: "bytes=10-19" } });
    expect(ranged.status).toBe(206);
    expect(ranged.headers.get("content-range")).toBe(`bytes 10-19/${bytes.length}`);
    expect(ranged.headers.get("cache-control")).toBe("private, no-store");
    expect(ranged.headers.get("cross-origin-resource-policy")).toBe("cross-origin");
    expect(Buffer.from(await ranged.arrayBuffer())).toEqual(bytes.subarray(10, 20));

    expect((await api.fetch(`${player.url}x`)).status).toBe(403);
    expect(
      (
        await api.fetch(`/api/notebooks/${nb}/sources/${sourceId}/media`, {
          as: "media-3-stranger",
        })
      ).status,
    ).toBe(403);
  });

  it("MEDIA-API-04: removing the source revokes an issued player URL on the very next (range) request", async () => {
    const as = "media-4";
    const { nb, sourceId } = await audioSource(as);
    const { url } = await readJson<{ url: string }>(
      await api.fetch(`/api/notebooks/${nb}/sources/${sourceId}/media`, { as }),
    );
    expect((await api.fetch(url, { headers: { range: "bytes=0-3" } })).status).toBe(206);
    expect(
      (await api.fetch(`/api/notebooks/${nb}/sources/${sourceId}`, { method: "DELETE", as }))
        .status,
    ).toBe(204);
    expect([403, 404, 410]).toContain(
      (await api.fetch(url, { headers: { range: "bytes=4-7" } })).status,
    );
  });

  it("MEDIA-API-05: a capability is bound to the revision it was issued for", async () => {
    const as = "media-5";
    const { nb, sourceId } = await audioSource(as);
    const { url } = await readJson<{ url: string }>(
      await api.fetch(`/api/notebooks/${nb}/sources/${sourceId}/media`, { as }),
    );
    await api.db.pool
      .query("UPDATE sources SET active_revision = active_revision + 1 WHERE id = $1", [sourceId])
      .catch(() => undefined);
    await api.db.pool.query("UPDATE sources SET status = 'Processing' WHERE id = $1", [sourceId]);
    expect([403, 404, 410]).toContain((await api.fetch(url)).status);
  });

  it.each([false, true])(
    "revokes buffered media after source deletion during storage read (range=%s)",
    async (ranged) => {
      const as = `media-race-${ranged}`;
      const { nb, sourceId } = await audioSource(as);
      const { url } = await readJson<{ url: string }>(
        await api.fetch(`/api/notebooks/${nb}/sources/${sourceId}/media`, { as }),
      );
      const originalRead = storage.read.bind(storage);
      const originalReadRange = storage.readRange?.bind(storage);
      if (ranged && originalReadRange) {
        storage.readRange = async (objectName, generation, start, end) => {
          const result = await originalReadRange(objectName, generation, start, end);
          await api.db.pool.query("DELETE FROM sources WHERE id = $1", [sourceId]);
          return result;
        };
      } else {
        storage.read = async (objectName, generation) => {
          const result = await originalRead(objectName, generation);
          await api.db.pool.query("DELETE FROM sources WHERE id = $1", [sourceId]);
          return result;
        };
      }
      try {
        const response = await api.fetch(url, ranged ? { headers: { range: "bytes=0-3" } } : {});
        expect([403, 404, 410]).toContain(response.status);
        expect(response.headers.get("content-type")).not.toBe("audio/wav");
      } finally {
        storage.read = originalRead;
        if (originalReadRange) storage.readRange = originalReadRange;
      }
    },
  );
});
