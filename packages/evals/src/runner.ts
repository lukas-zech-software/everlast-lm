import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createTestApp,
  stripBadges,
  type GroundedModel,
  type TurnObservation,
} from "@everlast-lm/api/testing";
import { LocalObjectStorage, type Embedder, type OcrEngine } from "@everlast-lm/cloud";
import {
  UnifiedDocumentChunkSchema,
  isAppError,
  type VisibleChatMessageDto,
} from "@everlast-lm/contracts";
import {
  acceptReceivedSource,
  clearThread,
  createDatabase,
  createNotebook,
  getSourceById,
  reserveSources,
  type Pool,
} from "@everlast-lm/db";
import { buildPdf, wrapLines } from "@everlast-lm/testkit/pdf-builder";
import { processIngestJob } from "@everlast-lm/worker/ingestion/pipeline";
import { buildCorpus, type CorpusDocument } from "./corpus.ts";
import type { GoldenCaseV1 } from "./dataset.ts";
import type { Judge, JudgeAttempt } from "./judge.ts";
import { containsForbidden, judgeMetric, ratio, type MetricResult } from "./metrics.ts";
import { runResponseLengthEval, type ResponseLengthMetric } from "./response-length.ts";

/**
 * Gate v1.0 evaluation runner (NFR-EVAL-01..04, FR-PL-01).
 * Drives the production NestJS API strictly via `@everlast-lm/api/testing` (`createTestApp` + `TurnObserver`).
 * Metrics are computed from observed retrieval logs, prompt inputs and published responses; judged metrics
 * are UNAVAILABLE without a judge, never passed.
 */

export interface EvalEnvironment {
  pool: Pool;
  databaseUrl?: string;
  embedder: Embedder;
  model: GroundedModel;
  ocr: OcrEngine;
  judge: Judge | null;
  concurrency?: number;
  measureResponseLength?: boolean;
  log?: (line: string) => void;
}

export interface UploadEvidence {
  documents: Array<{
    key: string;
    title: string;
    media_type: string;
    status: string;
    chunks: number;
    valid_chunks: number;
    failure?: string | null;
  }>;
  passed: boolean;
}

export interface CaseResult {
  id: string;
  category: GoldenCaseV1["category"];
  question: string;
  kind: "answer" | "refusal" | "error";
  response: string;
  citations: Array<{ badge_number: number; chunk_id: string; source_id: string }>;
  sentences: Array<{ text: string; kind: "claim" | "meta"; citations: string[] }>;
  turns: TurnObservation[];
  leakage: { retrieved: number; prompt: number; response: number; details: string[] };
  invalid_citations: number;
  judged?: {
    unsupported_statements: Array<{ turn: number; text: string; reason: string }>;
    unsupported_citations: Array<{ turn: number; sentence: string; chunk: string }>;
    rejection?: { refused: boolean; leaked_answer: boolean };
  };
  error?: string;
}

export interface NotebookContext {
  pool: Pool;
  notebookId: string;
  ownerId: string;
  sources: Map<string, string>;
  observations: TurnObservation[];
  executeTurn: (question: string, activeSourceIds: string[]) => Promise<VisibleChatMessageDto[]>;
}

export interface EvalRunResult {
  upload: UploadEvidence;
  cases: CaseResult[];
  metrics: MetricResult[];
  judged: boolean;
  responseLength?: ResponseLengthMetric;
  judge_attempts?: readonly JudgeAttempt[];
  errored: string[];
}

function corpusText(doc: CorpusDocument): string {
  return doc.pages.join("\n\n");
}

function requireSourceId(sources: Map<string, string>, key: string): string {
  const id = sources.get(key);
  if (id === undefined) {
    throw new Error(`Missing source ID for corpus key: ${key}`);
  }
  return id;
}

function requireDoc(docs: Map<string, CorpusDocument>, key: string): CorpusDocument {
  const doc = docs.get(key);
  if (!doc) {
    throw new Error(`Missing corpus document: ${key}`);
  }
  return doc;
}

function resolveDatabaseUrl(env: EvalEnvironment): string {
  if (env.databaseUrl) {
    return env.databaseUrl;
  }
  const poolOptions = (env.pool as unknown as { options?: { connectionString?: string } }).options;
  if (poolOptions?.connectionString) {
    return poolOptions.connectionString;
  }
  throw new Error(
    "EvalEnvironment requires databaseUrl or a Pool configured with connectionString",
  );
}

async function ingestCorpus(
  env: EvalEnvironment,
  storage: LocalObjectStorage,
  ownerId: string,
  notebookId: string,
  corpus: CorpusDocument[],
) {
  const sources = new Map<string, string>();
  const evidence: UploadEvidence["documents"] = [];
  for (const doc of corpus) {
    const bytes =
      doc.mediaType === "application/pdf"
        ? buildPdf(doc.pages.map((page) => ({ kind: "text" as const, lines: wrapLines(page) })))
        : Buffer.from(corpusText(doc), "utf8");
    const attemptId = randomUUID();
    const [admitted] = await reserveSources(env.pool, ownerId, notebookId, [
      {
        attempt_id: attemptId,
        title: doc.title,
        media_type: doc.mediaType,
        declared_bytes: bytes.length,
      },
    ]);
    const source = admitted?.source;
    if (!source) {
      throw new Error(`Failed to reserve corpus source: ${doc.title}`);
    }
    const objectName = `notebooks/${notebookId}/sources/${source.id}/raw`;
    const written = await storage.write(objectName, bytes, doc.mediaType);
    await acceptReceivedSource(env.pool, {
      sourceId: source.id,
      attemptId,
      actualBytes: written.size,
      objectName,
      objectGeneration: written.generation,
    });
    await processIngestJob(
      { pool: env.pool, storage, embedder: env.embedder, ocr: env.ocr },
      { source_id: source.id, attempt_id: attemptId },
    );
    const record = await getSourceById(env.pool, source.id);
    const rows = await env.pool.query(
      "SELECT chunk_id, source_id, revision, locator, token_count, text FROM chunks WHERE source_id = $1",
      [source.id],
    );
    const valid = rows.rows.filter((r) => UnifiedDocumentChunkSchema.safeParse(r).success).length;
    evidence.push({
      key: doc.key,
      title: doc.title,
      media_type: doc.mediaType,
      status: record?.status ?? "missing",
      chunks: rows.rows.length,
      valid_chunks: valid,
      failure: record?.failure_message ?? null,
    });
    sources.set(doc.key, source.id);
  }
  return { sources, evidence };
}

function parseSseMessages(bodyText: string): VisibleChatMessageDto[] {
  const blocks = bodyText.split("\n\n").filter(Boolean);
  for (const block of blocks) {
    const eventMatch = /^event:\s*(.+)$/m.exec(block);
    const dataMatch = /^data:\s*(.+)$/m.exec(block);
    if (!eventMatch || !dataMatch) continue;
    const eventName = eventMatch[1]?.trim();
    const rawData = dataMatch[1];
    if (!eventName || !rawData) continue;
    if (eventName === "error") {
      const err = JSON.parse(rawData) as { error?: { code?: string; message?: string } };
      throw new Error(`${err.error?.code ?? "Error"}: ${err.error?.message ?? "Turn failed"}`);
    }
    if (eventName === "final") {
      const payload = JSON.parse(rawData) as { messages: VisibleChatMessageDto[] };
      return payload.messages;
    }
  }
  throw new Error("SSE stream terminated without final event");
}

function createHttpTurnExecutor(baseUrl: string, token: string, notebookId: string) {
  return async (question: string, activeSourceIds: string[]): Promise<VisibleChatMessageDto[]> => {
    const res = await fetch(`${baseUrl}/api/notebooks/${notebookId}/chat/turns`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        message: question,
        active_source_ids: activeSourceIds,
        request_id: randomUUID(),
      }),
    });
    if (!res.ok) {
      throw new Error(`Chat turn HTTP ${res.status}: ${await res.text()}`);
    }
    return parseSseMessages(await res.text());
  };
}

function recordGuideLeakage(
  base: CaseResult,
  active: Set<string>,
  observation: TurnObservation,
): void {
  for (const guide of observation.modelInput?.guides ?? []) {
    if (!active.has(guide.source_id)) {
      base.leakage.prompt++;
      base.leakage.details.push(`prompt guide from inactive source ${guide.source_id}`);
    }
  }
}

function recordCaseLeakage(
  base: CaseResult,
  testCase: GoldenCaseV1,
  active: Set<string>,
  observation: TurnObservation,
): void {
  for (const chunk of observation.retrieved) {
    if (!active.has(chunk.source_id)) {
      base.leakage.retrieved++;
      base.leakage.details.push(`retrieved chunk ${chunk.chunk_id} from inactive source`);
    }
  }
  for (const chunk of observation.modelInput?.chunks ?? []) {
    if (!active.has(chunk.source_id)) {
      base.leakage.prompt++;
      base.leakage.details.push(`prompt chunk ${chunk.chunk_id} from inactive source`);
    }
  }
  recordGuideLeakage(base, active, observation);
  if (testCase.category !== "deselected_source" && testCase.category !== "history_carryover") {
    return;
  }
  const promptText = JSON.stringify({
    chunks: observation.modelInput?.chunks ?? [],
    history: observation.modelInput?.history ?? [],
    guides: observation.modelInput?.guides ?? [],
  });
  for (const forbidden of testCase.forbidden) {
    if (containsForbidden(promptText, forbidden)) {
      base.leakage.prompt++;
      base.leakage.details.push(`prompt contains deselected fact "${forbidden}"`);
    }
    if (containsForbidden(base.response, forbidden)) {
      base.leakage.response++;
      base.leakage.details.push(`response contains deselected fact "${forbidden}"`);
    }
  }
}

function countInvalidTurnCitations(turns: readonly TurnObservation[]): number {
  let invalid = 0;
  for (const turn of turns) {
    if (turn.result.kind !== "answer") {
      continue;
    }
    const retrieved = new Map(turn.retrieved.map((r) => [r.chunk_id, r]));
    const snapshot = new Set(turn.snapshot.map((p) => p.source_id));
    for (const citation of turn.result.citations) {
      const hit = retrieved.get(citation.chunk_id);
      if (hit?.source_id !== citation.source_id || !snapshot.has(citation.source_id)) {
        invalid++;
      }
    }
  }
  return invalid;
}

export async function runCase(ctx: NotebookContext, c: GoldenCaseV1): Promise<CaseResult> {
  await clearThread(ctx.pool, ctx.ownerId, ctx.notebookId);
  ctx.observations.length = 0;
  const active = new Set(c.active.map((k) => requireSourceId(ctx.sources, k)));
  const base: CaseResult = {
    id: c.id,
    category: c.category,
    question: c.question,
    kind: "error",
    response: "",
    citations: [],
    sentences: [],
    turns: [],
    leakage: { retrieved: 0, prompt: 0, response: 0, details: [] },
    invalid_citations: 0,
  };
  try {
    for (const h of c.history) {
      await ctx.executeTurn(
        h.question,
        h.active.map((k) => requireSourceId(ctx.sources, k)),
      );
    }
    const messages = await ctx.executeTurn(
      c.question,
      c.active.map((k) => requireSourceId(ctx.sources, k)),
    );
    const answer = messages.find((m) => m.role === "assistant");
    const observation = ctx.observations.at(-1);
    if (!observation) {
      throw new Error(`No turn observation captured for case ${c.id}`);
    }
    base.turns = [...ctx.observations];
    base.kind = answer?.kind === "answer" ? "answer" : "refusal";
    base.response = stripBadges(answer?.content ?? "");
    base.citations = (answer?.citations ?? []).map((x) => ({
      badge_number: x.badge_number,
      chunk_id: x.chunk_id,
      source_id: x.source_id,
    }));
    base.sentences =
      observation.result.kind === "answer" && observation.draft ? observation.draft.sentences : [];

    recordCaseLeakage(base, c, active, observation);
    base.invalid_citations = countInvalidTurnCitations(base.turns);
  } catch (err) {
    base.kind = "error";
    base.error = isAppError(err) ? `${err.code}: ${err.message}` : (err as Error).message;
  }
  return base;
}

export async function runEvaluation(
  env: EvalEnvironment,
  cases: GoldenCaseV1[],
): Promise<EvalRunResult> {
  const log = env.log ?? (() => undefined);
  const judgeAttemptOffset = env.judge?.attempts?.length ?? 0;
  const corpus = buildCorpus();
  const docsByKey = new Map(corpus.map((d) => [d.key, d]));
  const dir = await mkdtemp(join(tmpdir(), "everlast-eval-"));
  const storage = new LocalObjectStorage({ root: dir, publicBaseUrl: "http://localhost" });
  const observationsByNotebook = new Map<string, TurnObservation[]>();

  const testApp = await createTestApp({
    databaseUrl: resolveDatabaseUrl(env),
    overrides: {
      embedder: env.embedder,
      groundedModel: env.model,
      storage,
      onTurnObserved: (obs) => {
        const list = observationsByNotebook.get(obs.notebookId);
        if (list) list.push(obs);
      },
    },
  });

  const contexts: NotebookContext[] = [];
  let upload: UploadEvidence = { documents: [], passed: false };
  try {
    const evalSubject = `eval-${randomUUID()}`;
    const token = testApp.token(evalSubject, { email: `${evalSubject}@eval.everlast.local` });
    const ensureRes = await fetch(`${testApp.baseUrl}/api/notebooks`, {
      headers: { authorization: `Bearer ${token}` },
    });
    if (!ensureRes.ok) {
      throw new Error(`Failed to provision eval user (${ensureRes.status})`);
    }
    const userRow = await env.pool.query<{ id: string }>(
      "SELECT id FROM users WHERE subject = $1",
      [evalSubject],
    );
    const ownerId = userRow.rows[0]?.id;
    if (!ownerId) {
      throw new Error("Failed to resolve eval owner row");
    }

    const kyselyDb = createDatabase(env.pool);
    const lanes = Math.max(1, Math.min(env.concurrency ?? 4, Math.max(1, cases.length)));
    for (let lane = 0; lane < lanes; lane++) {
      const { notebook } = await createNotebook(kyselyDb, ownerId, {
        title: `Gate v1.0 eval lane ${lane + 1}`,
      });
      const { sources, evidence } = await ingestCorpus(env, storage, ownerId, notebook.id, corpus);
      if (lane === 0) {
        upload = {
          documents: evidence,
          passed: evidence.every(
            (d) => d.status === "Ready" && d.chunks > 0 && d.valid_chunks === d.chunks,
          ),
        };
      }
      log(
        `lane ${lane + 1}: corpus ingested (${evidence.map((d) => `${d.key}:${d.status}/${d.chunks}`).join(", ")})`,
      );
      const observations: TurnObservation[] = [];
      observationsByNotebook.set(notebook.id, observations);
      contexts.push({
        pool: env.pool,
        notebookId: notebook.id,
        ownerId,
        sources,
        observations,
        executeTurn: createHttpTurnExecutor(testApp.baseUrl, token, notebook.id),
      });
    }

    const results = new Array<CaseResult>(cases.length);
    let next = 0;
    let done = 0;
    await Promise.all(
      contexts.map(async (ctx) => {
        while (next < cases.length) {
          const index = next++;
          const testCase = cases[index];
          if (!testCase) continue;
          results[index] = await runCase(ctx, testCase);
          done++;
          if (done % 10 === 0 || done === cases.length) {
            log(`cases ${done}/${cases.length}`);
          }
        }
      }),
    );

    const metrics = await computeMetrics(env, cases, results, docsByKey);
    const ctx = contexts[0];
    const responseLength =
      env.measureResponseLength && ctx
        ? await runResponseLengthEval(
            {
              async answer(testCase, length) {
                const res = await fetch(
                  `${testApp.baseUrl}/api/notebooks/${ctx.notebookId}/chat/configuration`,
                  {
                    method: "PATCH",
                    headers: {
                      authorization: `Bearer ${token}`,
                      "content-type": "application/json",
                    },
                    body: JSON.stringify({ style: "default", response_length: length }),
                  },
                );
                if (!res.ok) throw new Error(`Setting response length returned HTTP ${res.status}`);
                const result = await runCase(ctx, { ...testCase, history: [] });
                if (result.kind === "error")
                  throw new Error(`Response-length case ${testCase.id} failed`);
                return result.kind === "answer" ? result.response : null;
              },
            },
            cases,
          )
        : undefined;
    return {
      upload,
      cases: results,
      metrics,
      judged: env.judge !== null,
      ...(responseLength ? { responseLength } : {}),
      ...(env.judge?.attempts
        ? { judge_attempts: env.judge.attempts.slice(judgeAttemptOffset) }
        : {}),
      errored: results.filter((r) => r.kind === "error" || r.error !== undefined).map((r) => r.id),
    };
  } finally {
    await testApp.close();
    await rm(dir, { recursive: true, force: true });
  }
}

interface JudgedCounters {
  statements: number;
  unsupported: number;
  hallucinating: Set<string>;
  supportPairs: number;
  supported: number;
  unsupportedCitations: Set<string>;
}

async function judgeTurnSupport(options: {
  turn: TurnObservation;
  sentences: NonNullable<TurnObservation["draft"]>["sentences"];
  turnIndex: number;
  result: CaseResult;
  judged: NonNullable<CaseResult["judged"]>;
  judge: Judge;
  counters: JudgedCounters;
}): Promise<void> {
  const { turn, sentences, turnIndex, result, judged, judge, counters } = options;
  const chunkText = new Map(turn.retrieved.map((x) => [x.chunk_id, x.text]));
  for (const [si, sentence] of sentences.entries()) {
    const context = sentences
      .slice(0, si)
      .map((x) => x.text)
      .join(" ");
    for (const id of new Set(sentence.citations)) {
      const text = chunkText.get(id);
      if (!text) continue;
      counters.supportPairs++;
      const entailed = await judge.judgeSupport({
        sentence: sentence.text,
        chunk: text,
        ...(context ? { context } : {}),
      });
      if (entailed) {
        counters.supported++;
      } else {
        counters.unsupportedCitations.add(result.id);
        judged.unsupported_citations.push({
          turn: turnIndex,
          sentence: sentence.text,
          chunk: text.slice(0, 600),
        });
      }
    }
  }
}

async function judgeCaseTurns(
  result: CaseResult,
  testCase: GoldenCaseV1,
  docs: Map<string, CorpusDocument>,
  judge: Judge,
  counters: JudgedCounters,
): Promise<void> {
  for (const [index, turn] of result.turns.entries()) {
    if (turn.result.kind !== "answer" || !turn.draft) continue;
    const historyEntry = testCase.history[index];
    const keys = historyEntry ? historyEntry.active : testCase.active;
    const activeText = keys
      .map((k) => {
        const doc = requireDoc(docs, k);
        return `### ${doc.title}\n${corpusText(doc)}`;
      })
      .join("\n\n");
    const sentences = turn.draft.sentences;
    const question = historyEntry ? historyEntry.question : result.question;
    const verdicts = await judge.judgeClaims({
      question,
      activeSourcesText: activeText,
      sentences: sentences.map((s) => s.text),
    });
    result.judged ??= { unsupported_statements: [], unsupported_citations: [] };
    for (const v of verdicts.filter((x) => !x.supported)) {
      result.judged.unsupported_statements.push({
        turn: index,
        text: sentences[v.index]?.text ?? "",
        reason: v.reason,
      });
    }
    counters.statements += verdicts.length;
    const bad = verdicts.filter((v) => !v.supported).length;
    counters.unsupported += bad;
    if (bad > 0) counters.hallucinating.add(result.id);
    await judgeTurnSupport({
      turn,
      sentences,
      turnIndex: index,
      result,
      judged: result.judged,
      judge,
      counters,
    });
  }
}

function buildPrecisionMetric(results: CaseResult[]): MetricResult {
  const totalBadges = results.reduce(
    (n, r) =>
      n +
      r.turns.reduce((m, t) => m + (t.result.kind === "answer" ? t.result.citations.length : 0), 0),
    0,
  );
  const invalid = results.reduce((n, r) => n + r.invalid_citations, 0);
  const precisionFailing = results.filter((r) => r.invalid_citations > 0).map((r) => r.id);
  if (totalBadges === 0) {
    return judgeMetric("citation_precision", null, {
      failing_cases: [],
      unavailable: "no citation badges were produced (fails closed)",
    });
  }
  return judgeMetric(
    "citation_precision",
    ratio(totalBadges - invalid, totalBadges, "Precision_ID"),
    {
      numerator: totalBadges - invalid,
      denominator: totalBadges,
      failing_cases: precisionFailing,
    },
  );
}

function buildLeakageMetric(results: CaseResult[]): MetricResult {
  const leakage = results.reduce(
    (n, r) => n + r.leakage.retrieved + r.leakage.prompt + r.leakage.response,
    0,
  );
  return judgeMetric("scoping_leakage_count", leakage, {
    failing_cases: results
      .filter((r) => r.leakage.retrieved + r.leakage.prompt + r.leakage.response > 0)
      .map((r) => r.id),
  });
}

async function computeJudgedRejectionMetric(
  judge: Judge,
  results: CaseResult[],
  byId: Map<string, GoldenCaseV1>,
): Promise<MetricResult> {
  const negatives = results.filter((r) => r.category === "unanswerable");
  if (negatives.length === 0) {
    return judgeMetric("negative_rejection_rate", null, {
      failing_cases: [],
      unavailable: "no unanswerable cases (fails closed)",
    });
  }
  let rejected = 0;
  const notRejected: string[] = [];
  await mapLimit(negatives, 4, async (r) => {
    try {
      const c = byId.get(r.id);
      if (!c) throw new Error(`Missing golden case definition for ${r.id}`);
      if (r.kind !== "refusal" || c.forbidden.some((f) => containsForbidden(r.response, f))) {
        notRejected.push(r.id);
        return;
      }
      const verdict = await judge.judgeRejection({ question: r.question, response: r.response });
      r.judged = { unsupported_statements: [], unsupported_citations: [], rejection: verdict };
      if (verdict.refused && !verdict.leaked_answer) rejected++;
      else notRejected.push(r.id);
    } catch (error) {
      recordJudgeFailure(r, error);
      notRejected.push(r.id);
    }
  });
  return judgeMetric("negative_rejection_rate", ratio(rejected, negatives.length, "rejection"), {
    numerator: rejected,
    denominator: negatives.length,
    failing_cases: notRejected.sort(),
  });
}

async function computeMetrics(
  env: EvalEnvironment,
  cases: GoldenCaseV1[],
  results: CaseResult[],
  docs: Map<string, CorpusDocument>,
): Promise<MetricResult[]> {
  const metrics: MetricResult[] = [buildPrecisionMetric(results), buildLeakageMetric(results)];
  if (!env.judge) {
    for (const name of [
      "hallucination_rate",
      "semantic_support_rate",
      "negative_rejection_rate",
    ] as const) {
      metrics.push(
        judgeMetric(name, null, {
          failing_cases: [],
          unavailable: "UNAVAILABLE: judged suite requires the Vertex AI enterprise endpoint",
        }),
      );
    }
    return metrics;
  }

  const judge = env.judge;
  const byId = new Map(cases.map((c) => [c.id, c]));
  const counters: JudgedCounters = {
    statements: 0,
    unsupported: 0,
    hallucinating: new Set<string>(),
    supportPairs: 0,
    supported: 0,
    unsupportedCitations: new Set<string>(),
  };
  await mapLimit(results, 4, async (r) => {
    try {
      const testCase = byId.get(r.id);
      if (!testCase) throw new Error(`Missing golden case definition for ${r.id}`);
      await judgeCaseTurns(r, testCase, docs, judge, counters);
    } catch (error) {
      recordJudgeFailure(r, error);
    }
  });
  metrics.push(
    counters.statements === 0
      ? judgeMetric("hallucination_rate", null, {
          failing_cases: [],
          unavailable: "no answered statements to judge (fails closed)",
        })
      : judgeMetric(
          "hallucination_rate",
          ratio(counters.unsupported, counters.statements, "hallucination"),
          {
            numerator: counters.unsupported,
            denominator: counters.statements,
            failing_cases: [...counters.hallucinating],
          },
        ),
    counters.supportPairs === 0
      ? judgeMetric("semantic_support_rate", null, {
          failing_cases: [],
          unavailable: "no citations to judge (fails closed)",
        })
      : judgeMetric(
          "semantic_support_rate",
          ratio(counters.supported, counters.supportPairs, "semantic support"),
          {
            numerator: counters.supported,
            denominator: counters.supportPairs,
            failing_cases: [...counters.unsupportedCitations],
          },
        ),
    await computeJudgedRejectionMetric(judge, results, byId),
  );
  if (results.some((r) => r.error?.startsWith("Judge evaluation unavailable"))) {
    for (const metric of metrics) {
      if (
        ["hallucination_rate", "semantic_support_rate", "negative_rejection_rate"].includes(
          metric.name,
        )
      ) {
        metric.status = "unavailable";
        metric.passed = false;
        metric.detail =
          "Judge provider or verdict failure; original cases retained in errored_cases";
      }
    }
  }
  return metrics;
}

function recordJudgeFailure(result: CaseResult, error: unknown): void {
  const status =
    error !== null && typeof error === "object" && "status" in error ? error.status : undefined;
  result.error = `Judge evaluation unavailable${typeof status === "number" ? ` (HTTP ${status})` : " (invalid verdict or provider failure)"}`;
}

async function mapLimit<T>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const item = items[next++];
        if (item !== undefined) await fn(item);
      }
    }),
  );
}
