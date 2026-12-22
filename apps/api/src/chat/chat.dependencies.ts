import { Inject, Injectable, Optional } from "@nestjs/common";
import type { Embedder, ObjectStorage } from "@everlast-lm/cloud";
import type { GuestQuotaGate } from "@everlast-lm/contracts";
import type { GroundedModel } from "../cloud/tokens.ts";
import type { TurnObserver } from "../cloud/tokens.ts";
import type { SandboxRuntimePort } from "../cloud/tokens.ts";
import type { CodeExecutionOptions } from "../cloud/tokens.ts";
import {
  CODE_EXECUTION_OPTIONS,
  CODE_EXECUTION_SANDBOX,
  EMBEDDER,
  GROUNDED_MODEL,
  OBJECT_STORAGE,
  TURN_OBSERVER,
} from "../cloud/tokens.ts";
import { GUEST_QUOTA_GATE } from "../guest/tokens.ts";

/** Constructor dependencies of the chat workflow, grouped by concern (composition only). */

@Injectable()
export class TurnModels {
  constructor(
    @Inject(EMBEDDER) readonly embedder: Embedder,
    @Inject(GROUNDED_MODEL) readonly model: GroundedModel,
    @Inject(TURN_OBSERVER) readonly observer: TurnObserver,
    @Optional() @Inject(GUEST_QUOTA_GATE) readonly guestQuota?: GuestQuotaGate,
  ) {}
}

/** Code execution (FR-GC-08): `sandbox` is null when no sandbox is configured. */
@Injectable()
export class ComputeRuntime {
  constructor(
    @Inject(CODE_EXECUTION_SANDBOX) readonly sandbox: SandboxRuntimePort | null,
    @Inject(CODE_EXECUTION_OPTIONS) readonly options: CodeExecutionOptions,
    @Inject(OBJECT_STORAGE) readonly storage: ObjectStorage,
  ) {}
}
