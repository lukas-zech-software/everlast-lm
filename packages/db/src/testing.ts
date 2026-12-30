import { createHash, randomBytes, randomUUID } from "node:crypto";
import pg from "pg";
import type { Pool } from "pg";
import { runMigrations } from "./migrate.ts";
import { createDatabase } from "./kysely.ts";
import type { ScopeSnapshot } from "./scope-guard.ts";
import type { RetrievalOptions, RetrievedChunk } from "./scoped-context.ts";
import { ensureUser } from "./workspace/user-repository.ts";
import {
  provisionGuestInvitation,
  type ProvisionGuestInvitationInput,
} from "./guest/invitation-repository.ts";

/**
 * TEST-ONLY helpers (not exported from the package index). Each call creates an isolated, freshly migrated
 * PostgreSQL database so suites never share state. Without TEST_DATABASE_URL the suite fails loudly with
 * UNAVAILABLE instead of passing on zero assertions (Constitution II).
 */

export interface TestDatabase {
  pool: Pool;
  url: string;
  drop: () => Promise<void>;
}

export function testDatabaseUrl(): string {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    throw new Error(
      "UNAVAILABLE: TEST_DATABASE_URL is not set. Start PostgreSQL+pgvector with `pnpm db:test:up` and export " +
        "TEST_DATABASE_URL=postgres://everlast:everlast@127.0.0.1:54329/everlast",
    );
  }
  return url;
}

export async function createTestDatabase(): Promise<TestDatabase> {
  const adminUrl = testDatabaseUrl();
  const name = `everlast_t_${randomUUID().replace(/-/g, "").slice(0, 20)}`;
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  try {
    await admin.query(`CREATE DATABASE ${name}`);
  } finally {
    await admin.end();
  }
  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  const pool = new pg.Pool({ connectionString: url.toString(), max: 20 });
  pool.on("error", () => undefined);
  await runMigrations(pool);

  return {
    pool,
    url: url.toString(),
    async drop() {
      await pool.end();
      const cleanup = new pg.Client({ connectionString: adminUrl });
      await cleanup.connect();
      try {
        await cleanup.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      } finally {
        await cleanup.end();
      }
    },
  };
}

export async function createTestUser(
  pool: Pool,
  subject = `subject-${randomUUID()}`,
): Promise<string> {
  const user = await ensureUser(createDatabase(pool), {
    issuer: "https://test.everlast.local",
    subject,
  });
  return user.id;
}

/**
 * TEST-ONLY: creates a Ready source whose chunks are the blank-line separated paragraphs of each page, with
 * embeddings from the supplied function. Goes through the real admission → receipt → publication path.
 */
export async function seedReadySource(
  pool: Pool,
  ownerId: string,
  notebookId: string,
  input: {
    title?: string;
    pages: string[];
    embed: (texts: string[]) => Promise<number[][]>;
    mediaType?:
      "application/pdf" | "text/plain" | "text/markdown" | "copied_text" | "note_markdown";
  },
): Promise<{ sourceId: string; revision: number; chunkIds: string[] }> {
  const { reserveSources, acceptReceivedSource } = await import("./quota.ts");
  const { publishReadySource } = await import("./ingestion.ts");
  const { uuidv7 } = await import("@everlast-lm/contracts");
  const attemptId = randomUUID();
  const mediaType = input.mediaType ?? "application/pdf";
  const bytes = Buffer.byteLength(input.pages.join("\n"));
  const [admitted] = await reserveSources(
    pool,
    ownerId,
    notebookId,
    [
      {
        attempt_id: attemptId,
        title: input.title ?? "Fixture.pdf",
        media_type: mediaType,
        declared_bytes: bytes,
      },
    ],
    { sourceLimit: 300 },
  );
  const sourceId = admitted?.source?.id;
  if (!sourceId) {
    throw new Error("seedReadySource failed to reserve source");
  }
  await acceptReceivedSource(pool, {
    sourceId,
    attemptId,
    actualBytes: bytes,
    objectName: `fixtures/${sourceId}`,
    objectGeneration: "1",
  });
  const chunks: Array<{ text: string; page: number; start: number; end: number }> = [];
  input.pages.forEach((page, p) => {
    let offset = 0;
    for (const para of page.split("\n\n")) {
      let len = 0;
      for (const _cp of para) {
        len += 1;
      }
      if (para.trim()) chunks.push({ text: para, page: p + 1, start: offset, end: offset + len });
      offset += len + 2;
    }
  });
  const vectors = await input.embed(chunks.map((c) => c.text));
  const isPdf = mediaType === "application/pdf";
  const built = chunks.map((c, i) => {
    const embedding = vectors[i];
    if (!embedding) {
      throw new Error(`seedReadySource missing embedding for chunk ${i}`);
    }
    return {
      chunk: {
        chunk_id: uuidv7(),
        source_id: sourceId,
        revision: 1,
        locator: {
          page_number: c.page,
          ...(isPdf ? { physical_page: c.page } : {}),
          start_offset: c.start,
          end_offset: c.end,
        },
        token_count: c.text.split(/\s+/).filter(Boolean).length,
        text: c.text,
      },
      embedding,
    };
  });
  const result = await publishReadySource(pool, {
    sourceId,
    attemptId,
    revision: 1,
    byteSize: bytes,
    wordCount: input.pages.join(" ").split(/\s+/).filter(Boolean).length,
    pageCount: input.pages.length,
    embeddingModel: "test-hashing-embedder-v1",
    pages: input.pages.map((text, i) => ({
      page_number: i + 1,
      ...(isPdf ? { physical_page: i + 1 } : {}),
      text,
    })),
    chunks: built,
  });
  if (!result.published) throw new Error(`seedReadySource failed: ${result.reason}`);
  return { sourceId, revision: 1, chunkIds: built.map((b) => b.chunk.chunk_id) };
}

/** TEST-ONLY in-memory repository doubles ([018-curation-text-studio] T084: not exported by the production index). */
export { InMemoryStudioArtifactRepository } from "./studio-artifacts.ts";
export { InMemoryLearningProgressRepository } from "./learning-progress.ts";

/** TEST-ONLY: provisions a guest account + one-time invitation and returns the raw activation code. */
export async function seedTestGuestInvitation(
  pool: Pool,
  options: Omit<ProvisionGuestInvitationInput, "codeHash"> & { code?: string | undefined } = {},
): Promise<{
  code: string;
  codeHash: string;
  guestUserId: string;
  invitationId: string;
  inviteExpiresAt: Date;
}> {
  const code = options.code ?? randomBytes(32).toString("base64url");
  const codeHash = createHash("sha256").update(code, "utf8").digest("hex");
  const provisioned = await provisionGuestInvitation(pool, { ...options, codeHash });
  return {
    code,
    codeHash,
    guestUserId: provisioned.guestUserId,
    invitationId: provisioned.invitationId,
    inviteExpiresAt: provisioned.inviteExpiresAt,
  };
}

/** One node of `EXPLAIN (FORMAT JSON)`; only the fields that tests read. */
export interface PlanNode {
  "Node Type": string;
  "Index Name"?: string;
  "Sort Key"?: string[];
  "Actual Rows"?: number;
  Plans?: PlanNode[];
}

/**
 * TEST-ONLY: runs `retrieveScopedChunks` and explains the very statement it sends, with the same parameters and in the
 * same transaction. A query typed again for a test can have a different plan than the one in production.
 * `settings` lists every `SET` statement of that transaction.
 */
export async function explainScopedRetrieval(
  pool: Pool,
  snapshot: ScopeSnapshot,
  options: RetrievalOptions,
): Promise<{ chunks: RetrievedChunk[]; plan: PlanNode; settings: string[] }> {
  const { retrieveScopedChunks } = await import("./scoped-context.ts");
  const plans: PlanNode[] = [];
  const settings: string[] = [];
  const client = await pool.connect();
  try {
    const observed = {
      query: async (text: string, values?: unknown[]) => {
        if (/^\s*SET\s/i.test(text)) settings.push(text);
        if (text.includes("<=>")) {
          const explained = await client.query<{ "QUERY PLAN": Array<{ Plan: PlanNode }> }>(
            `EXPLAIN (ANALYZE, FORMAT JSON) ${text}`,
            values,
          );
          const root = explained.rows[0]?.["QUERY PLAN"][0]?.Plan;
          if (root) plans.push(root);
        }
        return client.query(text, values);
      },
      release: () => undefined,
    };
    const chunks = await retrieveScopedChunks(
      { connect: () => Promise.resolve(observed) } as unknown as Pool,
      snapshot,
      options,
    );
    const [plan] = plans;
    if (!plan || plans.length > 1)
      throw new Error(`Expected one vector search statement, found ${plans.length}`);
    return { chunks, plan, settings };
  } finally {
    client.release();
  }
}
