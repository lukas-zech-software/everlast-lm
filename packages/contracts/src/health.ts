import { z } from "zod";

/** Liveness and readiness probes of the backend (FR-PL-01, D16). */
export const HealthResponseSchema = z.object({ status: z.literal("ok") }).strict();

export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const ReadinessResponseSchema = z.object({ status: z.literal("ready") }).strict();

export type ReadinessResponse = z.infer<typeof ReadinessResponseSchema>;
