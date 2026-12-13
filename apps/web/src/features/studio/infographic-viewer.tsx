"use client";

import { useState, type ReactElement } from "react";
import type {
  InfographicExportFormat,
  StudioEvidenceRef,
  StudioInfographicPayload,
} from "@everlast-lm/contracts";
import { EvidenceBadges } from "./evidence.tsx";
import { SafeSvg } from "./safe-svg.tsx";
import { ViewerFrame, type ViewerChrome } from "./viewer-frame.tsx";
import styles from "./learning.module.css";

/** The deterministic SVG infographic with zoom, citations and SVG/2x PNG download (FR-ST-17, D9). */

const ZOOM = { min: 40, max: 240, step: 20 };

export function InfographicViewer({
  payload,
  onCitation,
  onExport,
  ...chrome
}: ViewerChrome & {
  payload: StudioInfographicPayload;
  onCitation: (citation: StudioEvidenceRef) => void;
  onExport: (format: InfographicExportFormat) => void;
}): ReactElement {
  const [zoom, setZoom] = useState(100);
  return (
    <ViewerFrame
      {...chrome}
      testId="studio-infographic-viewer"
      actions={
        <>
          <span data-testid="infographic-ai-label">AI-generated · Illustration</span>
          <button
            type="button"
            data-testid="infographic-zoom-out"
            aria-label="Zoom out"
            disabled={zoom <= ZOOM.min}
            onClick={() => setZoom(zoom - ZOOM.step)}
          >
            −
          </button>
          <span data-testid="infographic-zoom-value">{zoom}%</span>
          <button
            type="button"
            data-testid="infographic-zoom-in"
            aria-label="Zoom in"
            disabled={zoom >= ZOOM.max}
            onClick={() => setZoom(zoom + ZOOM.step)}
          >
            +
          </button>
          <button type="button" data-testid="infographic-zoom-reset" onClick={() => setZoom(100)}>
            Reset
          </button>
          <button
            type="button"
            data-testid="infographic-export-svg"
            onClick={() => onExport("svg")}
          >
            Export SVG
          </button>
          <button
            type="button"
            data-testid="infographic-export-png"
            onClick={() => onExport("png")}
          >
            Export PNG
          </button>
        </>
      }
    >
      <div className={styles.canvas} data-testid="infographic-canvas">
        <div style={{ width: `${zoom}%` }}>
          <SafeSvg svg={payload.rendered_svg} />
        </div>
      </div>
      <div data-testid="infographic-citations">
        <EvidenceBadges
          citations={payload.citations}
          testId="infographic-citation"
          onSelect={onCitation}
        />
      </div>
    </ViewerFrame>
  );
}
