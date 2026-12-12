import {
  StudioParamsError,
  STUDIO_REPORT_PLUGIN_TYPE,
  ReportSubtypeSchema,
  validateCustomReportPrompt,
  type StudioGenerationContext,
  type StudioGenerationOutcome,
  type StudioGeneratorPlugin,
  type StudioJobPlan,
  type StudioJobRequest,
} from "@everlast-lm/contracts";
import type { BatchLimits } from "./batching.ts";
import type { ReportModelClient } from "./model.ts";
import { generateReport } from "./pipeline.ts";
import { TEMPLATES } from "./templates.ts";

export class ReportGeneratorPlugin implements StudioGeneratorPlugin {
  readonly manifest = {
    plugin_type: STUDIO_REPORT_PLUGIN_TYPE,
    display_name: "Reports",
    subtypes: ReportSubtypeSchema.options as readonly string[] as string[],
  };

  private readonly model: ReportModelClient;
  private readonly limits?: BatchLimits | undefined;
  constructor(model: ReportModelClient, limits?: BatchLimits) {
    this.model = model;
    this.limits = limits;
  }

  triggerJob(request: StudioJobRequest): StudioJobPlan {
    const parsed = ReportSubtypeSchema.safeParse(request.subtype);
    if (!parsed.success) throw new StudioParamsError(`Unknown report subtype ${request.subtype}`);
    const subtype = parsed.data;
    if (subtype === "dynamic" || subtype === "custom") {
      const check = validateCustomReportPrompt(request.params.custom_prompt ?? "");
      if (!check.valid || check.normalized === undefined) {
        throw new StudioParamsError(check.error ?? "Invalid report prompt");
      }
      return { title: TEMPLATES[subtype].title, params_json: { custom_prompt: check.normalized } };
    }
    return { title: TEMPLATES[subtype].title, params_json: {} };
  }

  generate(ctx: StudioGenerationContext): Promise<StudioGenerationOutcome> {
    const subtype = ReportSubtypeSchema.parse(ctx.subtype);
    return generateReport({
      subtype,
      chunks: ctx.chunks,
      snapshot:ctx.snapshot,
      original_chunks:ctx.original_chunks,
      cached_context:ctx.cached_context,
      before_model_call:ctx.before_model_call,
      load_cited_chunks:ctx.load_cited_chunks,
      model: this.model,
      custom_prompt: ctx.params_json.custom_prompt,
      output_language: ctx.output_language,
      ...(this.limits ? { limits: this.limits } : {}),
      signal: ctx.signal,
      reportProgress: ctx.reportProgress,
    });
  }
}
