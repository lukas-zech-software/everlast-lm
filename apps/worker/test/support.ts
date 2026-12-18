import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { createTestDatabase, createTestUser, type TestDatabase } from "@everlast-lm/db/testing";
import {
  acceptReceivedSource,
  createNotebook,
  getSourceById,
  reserveSources,
  type SourceRecord,
  createDatabase,
} from "@everlast-lm/db";
import { HashingTestEmbedder, LocalObjectStorage, type OcrEngine } from "@everlast-lm/cloud";
import {
  processIngestJob,
  type IngestionDeps,
  type IngestOutcome,
} from "../src/ingestion/pipeline.ts";

/**
 * TEST-ONLY harness: real PostgreSQL, versioned local storage, deterministic lexical embedder and an OCR
 * test double standing in for Document AI (the real processor is exercised only with cloud credentials).
 */
export class FixtureOcr implements OcrEngine {
  readonly name = "fixture-ocr";
  calls: number[][] = [];
  private readonly pages: Map<number, string>;

  constructor(pages: Record<number, string> = {}) {
    this.pages = new Map(Object.entries(pages).map(([k, v]) => [Number(k), v]));
  }

  recognize(_pdf: Buffer, pages: number[]): Promise<Map<number, string>> {
    this.calls.push(pages);
    const recognized = new Map<number, string>();
    for (const page of pages) {
      const text = this.pages.get(page);
      if (text !== undefined) recognized.set(page, text);
    }
    return Promise.resolve(recognized);
  }
}

export interface WorkerHarness {
  db: TestDatabase;
  storage: LocalObjectStorage;
  embedder: HashingTestEmbedder;
  ownerId: string;
  notebookId: string;
  newNotebook: () => Promise<string>;
  ingest: (input: {
    name: string;
    bytes: Buffer;
    mediaType: string;
    ocr?: OcrEngine;
    notebookId?: string;
    /** v3 adapters / screener (specs/009). */
    deps?: Partial<Pick<IngestionDeps, "adapters" | "screener" | "chunker">>;
  }) => Promise<{ outcome: IngestOutcome; source: SourceRecord }>;
  close: () => Promise<void>;
}

export async function createWorkerHarness(): Promise<WorkerHarness> {
  const db = await createTestDatabase();
  const dir = await mkdtemp(join(tmpdir(), "everlast-ingest-"));
  const storage = new LocalObjectStorage({ root: dir, publicBaseUrl: "http://localhost" });
  const embedder = new HashingTestEmbedder({ NODE_ENV: "test" });
  const ownerId = await createTestUser(db.pool);
  const newNotebook = async () =>
    (await createNotebook(createDatabase(db.pool), ownerId, {})).notebook.id;
  const notebookId = await newNotebook();
  return {
    db,
    storage,
    embedder,
    ownerId,
    notebookId,
    newNotebook,
    async ingest({ name, bytes, mediaType, ocr, notebookId: nb, deps }) {
      const target = nb ?? notebookId;
      const attemptId = randomUUID();
      const [admitted] = await reserveSources(
        db.pool,
        ownerId,
        target,
        [
          {
            attempt_id: attemptId,
            title: name,
            media_type: mediaType,
            declared_bytes: bytes.length,
          },
        ],
        { sourceLimit: 300 },
      );
      if (!admitted!.admitted)
        throw new Error(`admission failed: ${JSON.stringify(admitted!.error)}`);
      const source = admitted!.source!;
      const objectName = `notebooks/${target}/sources/${source.id}/raw`;
      const written = await storage.write(objectName, bytes, mediaType);
      const received = await acceptReceivedSource(db.pool, {
        sourceId: source.id,
        attemptId,
        actualBytes: written.size,
        objectName,
        objectGeneration: written.generation,
      });
      if (received.outcome !== "processing") {
        return {
          outcome: { status: "failed", code: received.outcome, message: "receipt" },
          source: (await getSourceById(db.pool, source.id))!,
        };
      }
      const outcome = await processIngestJob(
        { pool: db.pool, storage, embedder, ocr: ocr ?? new FixtureOcr(), ...deps },
        { source_id: source.id, attempt_id: attemptId },
      );
      return { outcome, source: (await getSourceById(db.pool, source.id))! };
    },
    async close() {
      await db.drop();
      await rm(dir, { recursive: true, force: true });
    },
  };
}

/** Deterministic prose generator for size/word fixtures (no real company content). */
export function prose(words: number, seed = "alpha"): string {
  const vocab = [
    "quarterly",
    "review",
    "pipeline",
    "budget",
    "forecast",
    "vendor",
    "policy",
    "audit",
    "roadmap",
    "metric",
    seed,
  ];
  const out: string[] = [];
  for (let i = 0; i < words; i++) {
    let word = vocab[(i * 7 + seed.length) % vocab.length] ?? seed;
    if (i % 17 === 16) word += ".";
    if (i % 120 === 119) word += "\n\n";
    out.push(word);
  }
  return out.join(" ");
}
