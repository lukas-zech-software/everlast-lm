"use client";

import { useState, type ReactElement } from "react";
import type {
  SlideDeckExportFormat,
  SlideItem,
  StudioEvidenceRef,
  StudioSlideDeckPayload,
} from "@everlast-lm/contracts";
import { EvidenceBadges } from "./evidence.tsx";
import { ViewerFrame, type ViewerChrome } from "./viewer-frame.tsx";
import styles from "./learning.module.css";

/** 16:9 slides with thumbnails, speaker notes, citations and downloads (FR-ST-16, D8/DEV-02). */

function VisualSpec({ spec }: { spec: SlideItem["visual_spec"] }): ReactElement | null {
  if (spec.layout === "key_metric_callout" && spec.callout) {
    return (
      <div data-testid="slide-visual-callout">
        <p className={styles.metric}>{spec.callout.value}</p>
        <p>{spec.callout.label}</p>
        {spec.callout.context ? <p>{spec.callout.context}</p> : null}
      </div>
    );
  }
  if (spec.layout === "two_column" && spec.columns) {
    const { left_heading, left_points, right_heading, right_points } = spec.columns;
    return (
      <div className={styles.columns} data-testid="slide-visual-two-col">
        {[[left_heading, left_points] as const, [right_heading, right_points] as const].map(
          ([heading, points]) => (
            <div key={heading}>
              <h5>{heading}</h5>
              <ul>
                {points.map((point) => (
                  <li key={point}>{point}</li>
                ))}
              </ul>
            </div>
          ),
        )}
      </div>
    );
  }
  if (spec.layout === "comparison_table" && spec.table) {
    return (
      <table data-testid="slide-visual-table">
        <thead>
          <tr>
            {spec.table.headers.map((header) => (
              <th key={header}>{header}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {spec.table.rows.map((row, i) => (
            <tr key={i}>
              {row.map((cell, j) => (
                <td key={j}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    );
  }
  if (spec.layout === "diagram_chart" && spec.diagram_steps?.length) {
    return (
      <ol data-testid="slide-visual-diagram">
        {spec.diagram_steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
    );
  }
  return spec.subtitle ? <p>{spec.subtitle}</p> : null;
}

export function SlideDeckViewer({
  payload,
  onCitation,
  onExport,
  ...chrome
}: ViewerChrome & {
  payload: StudioSlideDeckPayload;
  onCitation: (citation: StudioEvidenceRef) => void;
  onExport: (format: SlideDeckExportFormat) => void;
}): ReactElement {
  const [index, setIndex] = useState(0);
  const [notes, setNotes] = useState(false);
  const { slides } = payload;
  // The schema requires at least one slide and the controls keep `index` in range.
  const slide = slides[index] ?? slides[0];
  if (!slide) return <></>;
  return (
    <ViewerFrame
      {...chrome}
      testId="studio-slide-deck-viewer"
      actions={
        <>
          <button type="button" data-testid="slide-export-pptx" onClick={() => onExport("pptx")}>
            Export PPTX
          </button>
          <button type="button" data-testid="slide-export-pdf" onClick={() => onExport("pdf")}>
            Export PDF
          </button>
        </>
      }
    >
      {payload.insufficient_evidence_note ? (
        <p data-testid="slide-deck-insufficient-note">{payload.insufficient_evidence_note}</p>
      ) : null}
      <div className={styles.slide} data-testid="slide-stage">
        <h4 data-testid="slide-stage-title">{slide.title}</h4>
        <VisualSpec spec={slide.visual_spec} />
        <ul>
          {slide.bullets.map((bullet) => (
            <li key={bullet}>{bullet}</li>
          ))}
        </ul>
        <EvidenceBadges citations={slide.citations} testId="slide-citation" onSelect={onCitation} />
      </div>
      <div className={styles.toolbar}>
        <button
          type="button"
          data-testid="slide-prev"
          disabled={index === 0}
          onClick={() => setIndex(index - 1)}
        >
          Prev
        </button>
        <span data-testid="slide-deck-counter">
          Slide {index + 1} of {slides.length}
        </span>
        <button
          type="button"
          data-testid="slide-next"
          disabled={index >= slides.length - 1}
          onClick={() => setIndex(index + 1)}
        >
          Next
        </button>
        <button
          type="button"
          data-testid="slide-notes-toggle"
          aria-expanded={notes}
          onClick={() => setNotes(!notes)}
        >
          Speaker Notes
        </button>
      </div>
      <section data-testid="slide-speaker-notes" aria-label="Speaker notes" hidden={!notes}>
        <strong>Slide {slide.slide_number} Speaker Notes</strong>
        <p>{slide.speaker_notes}</p>
      </section>
      <div className={styles.thumbnails} data-testid="slide-thumbnails">
        {slides.map((s, i) => (
          <button
            key={s.slide_number}
            type="button"
            data-testid={`slide-thumb-${s.slide_number}`}
            aria-pressed={i === index}
            onClick={() => setIndex(i)}
          >
            {s.slide_number}. {s.title}
          </button>
        ))}
      </div>
    </ViewerFrame>
  );
}
