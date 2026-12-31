import type { GuestQuotaGate } from "@everlast-lm/contracts";
import { createGuestQuotaGate, type Pool } from "@everlast-lm/db";

/** Worker side of the guest allowance (FR-GA-05, C-03, CC-09); the rules live in `@everlast-lm/db`. */
export function createWorkerGuestQuotaGate(pool: Pool): GuestQuotaGate {
  return createGuestQuotaGate(pool, { process: "worker" });
}
