import { createHash } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import type { ObjectStorage } from "@everlast-lm/cloud";
import { AppError } from "@everlast-lm/contracts";
import {
  chartProvenanceAvailable,
  findChartState,
  findPublishedChart,
  isUuid,
  type Pool,
  type PublishedChart,
} from "@everlast-lm/db";
import { OBJECT_STORAGE } from "../cloud/tokens.ts";
import { PG_POOL } from "../database/database.module.ts";

/**
 * Authorized private chart bytes (FR-GC-08, FR-PL-01, NFR-SEC-02, NFR-EVAL-04). Only a PUBLISHED artifact of a
 * message in the caller's own thread with available source provenance is served; the check runs again after the
 * storage read, so a deletion or "Clear chat" that commits meanwhile still blocks delivery.
 */

export interface ChartRequest {
  ownerId: string;
  notebookId: string;
  messageId: string;
  artifactId: string;
}

export interface ChartContent {
  bytes: Buffer;
  mimeType: string;
  filename: string;
}

const notFound = () => new AppError("ChartArtifactNotFound", 404, "Chart not found");
const gone = () => new AppError("ChartArtifactGone", 410, "This chart is no longer available");

@Injectable()
export class ChartsService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
  ) {}

  async read(request: ChartRequest): Promise<ChartContent> {
    const chart = await this.authorize(request);
    const bytes = await this.storage.read(chart.object_key, chart.object_generation).catch(() => {
      throw gone();
    });
    const rechecked = await this.authorize(request);
    // Integrity: the stored generation must still be exactly the validated, published bytes.
    const digest = createHash("sha256").update(bytes).digest("hex");
    if (rechecked.digest !== chart.digest || digest !== chart.digest) throw notFound();
    const extension = chart.mime_type === "image/png" ? "png" : "svg";
    const position = Math.max(1, Number(/chart_(\d)/.exec(chart.object_key)?.[1] ?? 1));
    return { bytes, mimeType: chart.mime_type, filename: `chart-${position}.${extension}` };
  }

  private async authorize(request: ChartRequest): Promise<PublishedChart> {
    if (!isUuid(request.messageId) || !isUuid(request.artifactId)) throw notFound();
    const chart = await findPublishedChart(this.pool, request);
    if (chart) {
      const available = await chartProvenanceAvailable(
        this.pool,
        request.notebookId,
        chart.source_snapshot,
      );
      if (!available) throw gone();
      return chart;
    }
    const state = await findChartState(this.pool, request);
    throw state === "invalidated" ? gone() : notFound();
  }
}
