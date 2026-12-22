import type { GuestGateStorage, SqlInstanceController } from "@everlast-lm/cloud";

/**
 * Dependency injection tokens and port interfaces for Guest Invitation & Demo Access
 * (FR-GA-01..06, D31, CC-09).
 */

export const GUEST_QUOTA_GATE = Symbol("GUEST_QUOTA_GATE");
export const GUEST_GATE_STORAGE = Symbol("GUEST_GATE_STORAGE");
export const SQL_CONTROLLER = Symbol("SQL_CONTROLLER");
export const IDLE_TASK_SCHEDULER = Symbol("IDLE_TASK_SCHEDULER");
export const IDLE_OIDC_VERIFIER = Symbol("IDLE_OIDC_VERIFIER");
export const GUEST_RUNTIME_DEPS = Symbol("GUEST_RUNTIME_DEPS");

export interface IdleTaskScheduler {
  scheduleIdleCheck: (delaySeconds: number) => Promise<void>;
}

export interface IdleOidcVerifier {
  verifyToken: (input: {
    token: string;
    expectedAudience: string;
    expectedEmail: string;
  }) => Promise<boolean>;
}

export interface GuestRuntimeDeps {
  readonly gateStorage: GuestGateStorage;
  readonly sqlController: SqlInstanceController;
  readonly idleScheduler: IdleTaskScheduler;
  readonly now: () => Date;
}
