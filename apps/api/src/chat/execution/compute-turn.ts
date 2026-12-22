import { randomUUID } from "node:crypto";
import { AppError, type VisibleChatMessageDto } from "@everlast-lm/contracts";
import {
  projectVisibleChatMessages,
  publishTurn,
  type ChatThreadRecord,
  type Pool,
  type ScopeSnapshot,
} from "@everlast-lm/db";
import { runWithGuestAiContext, type GuestAiUsage, type ObjectStorage } from "@everlast-lm/cloud";
import type { UnifiedDocumentChunk } from "@everlast-lm/contracts";
import { runWithTelemetryContext } from "@everlast-lm/telemetry";
import type { CodeCorrectionInput, GroundedModel } from "../../cloud/tokens.ts";
import {
  composeComputedAnswer,
  computationFailureMessage,
  REFUSAL_INSUFFICIENT_VALUES,
  type VerificationResult,
} from "../verifier.ts";
import {
  CodeExecutionController,
  type CodeExecutionDeps,
  type ControllerResult,
  type ExecutionStatus,
} from "./controller.ts";
import { buildInputManifest, ManifestError, type InputManifest } from "./manifest.ts";

/**
 * The compute branch of a grounded chat turn (FR-GC-08, FR-GC-01/02, C-02; specs/010, specs/019 T034): manifest
 * from the verified snapshot chunks, the deterministic controller, then one atomic publication of the validated
 * result (or a transparent failure) together with the ordered trace.
 */

export type ComputeResult = Extract<VerificationResult, { kind: "compute" }>;

export type ComputeTurnEvent =
  ExecutionStatus | { type: "final"; messages: VisibleChatMessageDto[]; replayed: boolean };

/** The manifest, or the honest refusal when the dataset cannot be verified in the supplied chunks. */
export function tryBuildComputeManifest(
  snapshot: ScopeSnapshot,
  chunks: UnifiedDocumentChunk[],
  compute: ComputeResult,
): { manifest: InputManifest } | { refusal: VerificationResult } {
  try {
    return {
      manifest: buildInputManifest({
        snapshot: snapshot.sources,
        chunks,
        dataset: compute.computation.dataset.map((d) => ({
          label: d.label,
          value: d.value,
          unit: d.unit ?? null,
          chunk_id: d.chunk_id,
        })),
      }),
    };
  } catch (err) {
    if (!(err instanceof ManifestError)) throw err;
    return {
      refusal: {
        kind: "refusal",
        content: REFUSAL_INSUFFICIENT_VALUES,
        reason: "insufficient_evidence",
      },
    };
  }
}

function abandonReasonForError(
  err: unknown,
): "GenerationCancelled" | "AccessRevoked" | "ScopeChanged" {
  const code = (err as { code?: string }).code;
  if (code === "GenerationCancelled") return "GenerationCancelled";
  if (code === "InvalidScope" || code === "Forbidden") return "AccessRevoked";
  return "ScopeChanged";
}

/** The one code correction (FR-GC-08), attributed to `code_execution` for spans and tokens (FR-004, FR-014). */
function correctWithTelemetry(
  model: GroundedModel,
  thread: ChatThreadRecord,
  maxOutputTokens?: number,
  usageAcc?: GuestAiUsage,
): ((input: CodeCorrectionInput) => Promise<string>) | undefined {
  const correct = model.correctCode?.bind(model);
  if (!correct) return undefined;
  return async (input) => {
    const ran = await runWithGuestAiContext({ maxOutputTokens }, () =>
      runWithTelemetryContext(
        { feature: "code_execution", notebookId: thread.notebook_id, userId: thread.user_id },
        () => correct(input),
      ),
    );
    if (usageAcc) {
      usageAcc.inputTokens += ran.usage.inputTokens;
      usageAcc.outputTokens += ran.usage.outputTokens;
    }
    return ran.result;
  };
}

export interface ComputeTurnInput {
  execution: CodeExecutionDeps & { pool: Pool; storage: ObjectStorage };
  model: GroundedModel;
  thread: ChatThreadRecord;
  snapshot: ScopeSnapshot;
  requestId: string;
  question: string;
  compute: ComputeResult;
  manifest: InputManifest;
  chunks: UnifiedDocumentChunk[];
  signal: AbortSignal;
  maxOutputTokens?: number | undefined;
  usageAcc?: GuestAiUsage | undefined;
}

/** Streams truthful progress while the controller runs and resolves with its result. */
async function* runController(
  controller: CodeExecutionController,
  input: ComputeTurnInput,
  messageId: string,
): AsyncGenerator<ExecutionStatus, ControllerResult> {
  const queue: ExecutionStatus[] = [];
  const state: {
    wake: (() => void) | null;
    settled: { ok: true; value: ControllerResult } | { ok: false; error: unknown } | null;
  } = { wake: null, settled: null };
  void controller
    .run({
      thread: input.thread,
      requestId: input.requestId,
      snapshot: input.snapshot.sources,
      question: input.question,
      intent: input.compute.computation.intent,
      code: input.compute.computation.code,
      manifest: input.manifest,
      messageId,
      correct: correctWithTelemetry(
        input.model,
        input.thread,
        input.maxOutputTokens,
        input.usageAcc,
      ),
      signal: input.signal,
      onStatus: (status) => {
        queue.push(status);
        state.wake?.();
      },
    })
    .then(
      (value) => {
        state.settled = { ok: true, value };
      },
      (error: unknown) => {
        state.settled = { ok: false, error };
      },
    )
    .finally(() => state.wake?.());

  for (;;) {
    const next = queue.shift();
    if (next !== undefined) {
      yield next;
      continue;
    }
    if (state.settled !== null) break;
    await new Promise<void>((resolve) => {
      state.wake = resolve;
    });
    state.wake = null;
  }
  if (!state.settled.ok) throw state.settled.error;
  return state.settled.value;
}

/** Publishes exactly one result under the execution lease and the snapshot/epoch fence (C-02, D13). */
export async function* executeAndPublish(
  input: ComputeTurnInput,
): AsyncGenerator<ComputeTurnEvent> {
  const { pool } = input.execution;
  const controller = new CodeExecutionController(input.execution);
  const messageId = randomUUID();
  const run = yield* runController(controller, input, messageId);
  if (input.signal.aborted) {
    await controller.abandon(run, "GenerationCancelled");
    throw new AppError("GenerationCancelled", 409, "Generation was cancelled");
  }
  const answer =
    run.trace.state === "Succeeded"
      ? {
          id: messageId,
          ...composeComputedAnswer({
            preamble: input.compute.preamble,
            results: run.results,
            retrieved: input.chunks,
          }),
          trace: run.trace,
        }
      : {
          id: messageId,
          kind: "refusal" as const,
          content: computationFailureMessage(run.trace.failure_code ?? "ExecutionOutcomeUnknown"),
          citations: [],
          trace: run.trace,
        };
  let stored;
  try {
    stored = await publishTurn(pool, {
      thread: input.thread,
      snapshot: input.snapshot,
      requestId: input.requestId,
      question: input.question,
      answer,
      execution: {
        executionId: run.executionId,
        leaseToken: run.leaseToken,
        publishArtifactIds: run.publishArtifactIds,
      },
    });
  } catch (err) {
    await controller.abandon(run, abandonReasonForError(err));
    throw err;
  }
  yield {
    type: "final",
    messages: await projectVisibleChatMessages(pool, input.thread.notebook_id, stored),
    replayed: false,
  };
}
