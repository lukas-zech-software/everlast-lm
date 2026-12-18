import { z } from "zod";
import { OutputLanguageSchema } from "./preferences.ts";
import { countCodePoints } from "./text-limits.ts";

/**
 * Source Guide contracts (FR-SI-02, FR-UI-02, C-02; [018-curation-text-studio] T018). Limits follow D24/DEV-07:
 * summary ≤ 350 words, 1–10 topics (≤ 3 below 50 source words), each ≤ 60 Unicode code points.
 */
const uuid = z.uuid();
const codePoints = (value: string) => countCodePoints(value.trim());
const trimmedText = (min: number, max: number, label: string) =>
  z
    .string()
    .transform((value) => value.trim())
    .refine(
      (value) => codePoints(value) >= min && codePoints(value) <= max,
      `${label} must contain ${min}–${max} Unicode code points after trimming`,
    );

export const SourceGuideStatusSchema = z.enum(["GuidePending", "GuideReady", "GuideFailed"]);
export type SourceGuideStatus = z.infer<typeof SourceGuideStatusSchema>;

/** Identity (notebook_id, source_id, revision, output_language): another language is a cache miss (FR-SI-02, FR-UI-02). */
export const SourceGuideSchema = z
  .object({
    notebook_id: uuid,
    source_id: uuid,
    revision: z.number().int().positive(),
    output_language: z.string().min(2).max(35),
    status: SourceGuideStatusSchema,
    source_word_count: z.number().int().nonnegative(),
    summary_md: z.string().trim().min(1).max(10000),
    key_topics: z.array(trimmedText(1, 60, "key topic")).max(10),
    supporting_chunk_ids: z.array(uuid),
    /** Observed `Ready` transition of the source revision; latency is measured from here (FR-018, Gate v2.0 #1). */
    ready_at: z.iso.datetime().optional(),
    generated_at: z.iso.datetime().optional(),
    error: z.string().optional(),
  })
  .strict()
  .superRefine((guide, ctx) => {
    if (guide.status === "GuideReady") {
      if (guide.supporting_chunk_ids.length === 0)
        ctx.addIssue({
          code: "custom",
          path: ["supporting_chunk_ids"],
          message: "ready guides require supporting chunks",
        });
      // Hard rules: 1..10 topics (1..3 under 50 words), each ≤ 60 code points. "5–10" is the prompt target only:
      // fewer topics are valid, padding is not (FR-SI-02 card; live Gate v2.0 #1, 2026-10-20; DEV-06 hobby calibration).
      if (guide.key_topics.length < 1) {
        ctx.addIssue({
          code: "custom",
          path: ["key_topics"],
          message: "ready guides require at least one key topic",
        });
      }
      if (guide.source_word_count < 50 && guide.key_topics.length > 3) {
        ctx.addIssue({
          code: "custom",
          path: ["key_topics"],
          message: "sources under 50 words support at most 3 topics",
        });
      }
      const words = guide.summary_md.split(/\s+/).filter(Boolean).length;
      if (words > 350)
        ctx.addIssue({
          code: "custom",
          path: ["summary_md"],
          message: "summary must not exceed 350 words",
        });
    }
  });
export type SourceGuide = z.infer<typeof SourceGuideSchema>;

/** Raw structured-model output for a Source Guide: shape only; limits are validated by the pipeline. */
export const SourceGuideGenerationSchema = z
  .object({
    summary_md: z.string().min(1),
    key_topics: z.array(z.string().min(1)).max(10),
    supporting_chunk_ids: z.array(uuid),
  })
  .strict();

// ---- HTTP contracts of package 4.5.3 (specs/018 contracts/http-api.md; FR-SI-02, FR-UI-02) ---------------------

/** `GET .../sources/:sourceId/guide?language=`: omitted → the effective output language. */
export const SourceGuideQuerySchema = z
  .object({ language: OutputLanguageSchema.optional() })
  .strict();
export type ParsedSourceGuideQuery = z.output<typeof SourceGuideQuerySchema>;

const guideIdentity = {
  language: OutputLanguageSchema,
  revision: z.number().int().positive(),
};

/** A ready guide as the API shows it: limits re-checked at the boundary (DEV-07 calibration). */
const ReadySourceGuideDtoSchema = z
  .object({
    status: z.literal("GuideReady"),
    ...guideIdentity,
    summary_md: z.string().trim().min(1),
    key_topics: z
      .array(trimmedText(1, 60, "key topic"))
      .min(1)
      .max(10),
    supporting_chunk_ids: z.array(uuid).min(1),
    source_word_count: z.number().int().nonnegative(),
  })
  .strict()
  .superRefine((guide, ctx) => {
    if (guide.summary_md.split(/\s+/).filter(Boolean).length > 350) {
      ctx.addIssue({
        code: "custom",
        path: ["summary_md"],
        message: "summary must not exceed 350 words",
      });
    }
    if (guide.source_word_count < 50 && guide.key_topics.length > 3) {
      ctx.addIssue({
        code: "custom",
        path: ["key_topics"],
        message: "sources under 50 words support at most 3 topics",
      });
    }
  });

export const SourceGuideDtoSchema = z.union([
  ReadySourceGuideDtoSchema,
  z.object({ status: z.literal("GuidePending"), ...guideIdentity }).strict(),
  z.object({ status: z.literal("GuideFailed"), ...guideIdentity }).strict(),
]);
export type SourceGuideDto = z.infer<typeof SourceGuideDtoSchema>;

export const SourceGuideResponseSchema = z.object({ guide: SourceGuideDtoSchema }).strict();
export type SourceGuideResponse = z.infer<typeof SourceGuideResponseSchema>;
