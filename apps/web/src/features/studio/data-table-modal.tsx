"use client";

import { useState, type ReactElement } from "react";
import {
  countCodePoints,
  DATA_TABLE_FOCUS_PROMPT_MAX,
  DataTableSchemaIdSchema,
  type DataTableSchemaId,
} from "@everlast-lm/contracts";
import styles from "./studio.module.css";

/** Data Table configuration: optional focus prompt and suggested schema (FR-ST-18; T054). */

const SCHEMA_TEXT: Record<DataTableSchemaId, string> = {
  auto: "Auto-detect attributes",
  vendor_comparison: "Vendor Comparison",
  feature_matrix: "Feature Matrix",
  timeline_events: "Timeline Events",
  findings_methodology: "Findings & Methodology",
  key_metrics: "Key Metrics",
};

export const DATA_TABLE_SCHEMA_OPTIONS = DataTableSchemaIdSchema.options.map((value) => ({
  value,
  text: SCHEMA_TEXT[value],
}));

export interface DataTableRequest {
  focus_prompt?: string;
  schema_id: DataTableSchemaId;
}

export function DataTableModal({
  onSubmit,
  onClose,
}: {
  onSubmit: (request: DataTableRequest) => void;
  onClose: () => void;
}): ReactElement {
  const [prompt, setPrompt] = useState("");
  const [schema, setSchema] = useState<DataTableSchemaId>("auto");
  const length = countCodePoints(prompt.trim());
  const tooLong = length > DATA_TABLE_FOCUS_PROMPT_MAX;

  return (
    <div
      className={styles.viewer}
      role="dialog"
      aria-label="Data table"
      data-testid="data-table-modal"
    >
      <label>
        Focus (optional)
        <textarea
          rows={3}
          data-testid="data-table-prompt"
          placeholder="Compare all vendors by pricing, SLA, and certifications"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
        />
      </label>
      {tooLong ? (
        <p role="alert">
          {length} of at most {DATA_TABLE_FOCUS_PROMPT_MAX} characters.
        </p>
      ) : null}
      <label>
        Table type
        <select
          data-testid="data-table-schema-select"
          value={schema}
          onChange={(e) => setSchema(DataTableSchemaIdSchema.parse(e.target.value))}
        >
          {DATA_TABLE_SCHEMA_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.text}
            </option>
          ))}
        </select>
      </label>
      <div className={styles.viewerActions}>
        <button
          type="button"
          data-testid="data-table-generate"
          disabled={tooLong}
          onClick={() => {
            const focus = prompt.trim();
            onSubmit({ schema_id: schema, ...(focus ? { focus_prompt: focus } : {}) });
          }}
        >
          Generate
        </button>
        <button type="button" onClick={onClose}>
          Cancel
        </button>
      </div>
    </div>
  );
}
