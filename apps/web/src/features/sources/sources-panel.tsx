"use client";

import { useEffect, useRef, type ReactNode } from "react";
import type { NotebookQuota, SourceDto } from "@everlast-lm/contracts";
import { SourceStatusBadge } from "./source-status-badge.tsx";
import styles from "./sources.module.css";

/**
 * Left Sources panel content (FR-SI-01, FR-SI-03, FR-WM-07): quota counter (`n / N_max`), `+ Add source`
 * button, `Select all sources` master checkbox, per-source checkboxes, clickable titles, and Failed-row dismissal.
 */

export interface SourcesPanelProps {
  sources: SourceDto[];
  quota: NotebookQuota;
  activeSourceIds: string[];
  onToggleSource: (sourceId: string) => void;
  onToggleAll: () => void;
  onOpenAddSources: () => void;
  onInspectSource: (sourceId: string) => void;
  onDismissError: (sourceId: string) => Promise<void>;
}

export function SourcesPanel({
  sources,
  quota,
  activeSourceIds,
  onToggleSource,
  onToggleAll,
  onOpenAddSources,
  onInspectSource,
  onDismissError,
}: SourcesPanelProps): ReactNode {
  const selectAllRef = useRef<HTMLInputElement>(null);
  const readySources = sources.filter((s) => s.status === "Ready");
  const activeSet = new Set(activeSourceIds);
  const selectedReadyCount = readySources.filter((s) => activeSet.has(s.id)).length;
  const allSelected = readySources.length > 0 && selectedReadyCount === readySources.length;
  const indeterminate = selectedReadyCount > 0 && selectedReadyCount < readySources.length;
  const atLimit = quota.sources_used >= quota.source_limit;

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = indeterminate;
    }
  }, [indeterminate]);

  return (
    <div className={styles.panelBody}>
      <div className={styles.toolbar}>
        <button
          type="button"
          className={styles.addBtn}
          data-testid="add-source"
          disabled={atLimit}
          onClick={onOpenAddSources}
        >
          + Add source
        </button>
        <span className={styles.quotaCounter} data-testid="source-quota">
          {quota.sources_used} / {quota.source_limit} sources
        </span>
      </div>

      {sources.length > 0 && (
        <label className={styles.selectAllRow}>
          <input
            ref={selectAllRef}
            type="checkbox"
            data-testid="select-all"
            checked={allSelected}
            disabled={readySources.length === 0}
            onChange={onToggleAll}
          />
          <span>Select all sources</span>
        </label>
      )}

      {sources.length === 0 ? (
        <p className={styles.empty}>Sources you add will appear here.</p>
      ) : (
        <ul className={styles.list} data-testid="source-list">
          {sources.map((source) => {
            const isReady = source.status === "Ready";
            const isFailed = source.status === "Failed";
            return (
              <li
                key={source.id}
                className={styles.row}
                data-testid="source-row"
                data-source-id={source.id}
                data-status={source.status}
              >
                <div className={styles.rowMain}>
                  <button
                    type="button"
                    className={styles.titleBtn}
                    data-testid="source-title"
                    disabled={!isReady}
                    onClick={() => {
                      if (isReady) onInspectSource(source.id);
                    }}
                  >
                    {source.title}
                  </button>
                  <SourceStatusBadge status={source.status} mediaType={source.media_type} />
                </div>

                {isFailed && source.error && (
                  <div className={styles.errorRow}>
                    <span className={styles.errorText} data-testid="source-error">
                      {source.error.message}
                    </span>
                    <button
                      type="button"
                      className={styles.dismissBtn}
                      data-testid="dismiss-source-error"
                      aria-label={`Dismiss error for ${source.title}`}
                      onClick={() => void onDismissError(source.id)}
                    >
                      Dismiss
                    </button>
                  </div>
                )}

                <input
                  type="checkbox"
                  data-testid="source-checkbox"
                  aria-label={`Select ${source.title}`}
                  checked={isReady && activeSet.has(source.id)}
                  disabled={!isReady}
                  onChange={() => {
                    onToggleSource(source.id);
                  }}
                />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
