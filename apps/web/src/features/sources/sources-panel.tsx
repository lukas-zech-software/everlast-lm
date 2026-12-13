"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { NotebookQuota, SourceDto } from "@everlast-lm/contracts";
import { ConfirmDialog } from "../../components/confirm-dialog.tsx";
import { isSyncEligible, KIND_ICONS, sourceKind, validRenameTitle } from "./source-helpers.ts";
import { SourceStatusBadge } from "./source-status-badge.tsx";
import styles from "./sources.module.css";

/**
 * Left Sources panel content (FR-SI-01, FR-SI-03, FR-SI-05, FR-WM-07): quota counter (`n / N_max`), `+ Add source`
 * button, `Select all sources` master checkbox, format icons, clickable titles, `⋮` action menu (rename, re-sync,
 * remove), and Failed-row dismissal.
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
  onRenameSource?: (sourceId: string, title: string) => Promise<void>;
  onRemoveSource?: (sourceId: string) => Promise<void>;
  onResyncSource?: (sourceId: string) => Promise<void>;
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
  onRenameSource,
  onRemoveSource,
  onResyncSource,
}: SourcesPanelProps): ReactNode {
  const selectAllRef = useRef<HTMLInputElement>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [removingSource, setRemovingSource] = useState<SourceDto | null>(null);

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

  const renameTrimmed = renameDraft.trim();
  const renameValid = validRenameTitle(renameDraft);
  const renameTooLong = renameTrimmed.length > 0 && !renameValid;

  const submitRename = (sourceId: string) => {
    if (!renameValid || !onRenameSource) return;
    const nextTitle = renameDraft;
    setRenamingId(null);
    void onRenameSource(sourceId, nextTitle);
  };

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
            const kind = sourceKind(source);
            const syncEligible = isReady && isSyncEligible(source.link_kind);
            const isSyncing = Boolean(source.sync) || source.progress === "Syncing";
            const hasMenu =
              onRenameSource !== undefined ||
              onRemoveSource !== undefined ||
              (syncEligible && onResyncSource !== undefined);

            return (
              <li
                key={source.id}
                className={styles.row}
                data-testid="source-row"
                data-source-id={source.id}
                data-status={source.status}
              >
                <div className={styles.rowMain}>
                  {renamingId === source.id ? (
                    <div className={styles.renameRow}>
                      <div className={styles.renameControls}>
                        <input
                          type="text"
                          className={styles.renameInput}
                          data-testid="rename-input"
                          aria-label={`Rename ${source.title}`}
                          value={renameDraft}
                          onChange={(e) => {
                            setRenameDraft(e.target.value);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") submitRename(source.id);
                            if (e.key === "Escape") setRenamingId(null);
                          }}
                        />
                        <button
                          type="button"
                          className={styles.secondaryBtn}
                          data-testid="rename-save"
                          disabled={!renameValid}
                          onClick={() => {
                            submitRename(source.id);
                          }}
                        >
                          Save
                        </button>
                      </div>
                      {renameTooLong && (
                        <span className={styles.errorText} data-testid="rename-error">
                          Title must be at most 200 characters
                        </span>
                      )}
                    </div>
                  ) : (
                    <div className={styles.rowTop}>
                      <span className={styles.rowTitleWrap}>
                        <span
                          className={styles.kindIcon}
                          data-testid="source-icon"
                          data-kind={kind}
                          aria-hidden="true"
                        >
                          {KIND_ICONS[kind]}
                        </span>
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
                      </span>
                      {hasMenu && (
                        <div className={styles.menuWrap}>
                          <button
                            type="button"
                            className={styles.menuBtn}
                            data-testid="source-menu"
                            aria-label={`Actions for ${source.title}`}
                            onClick={() => {
                              setOpenMenuId((cur) => (cur === source.id ? null : source.id));
                            }}
                          >
                            ⋮
                          </button>
                          {openMenuId === source.id && (
                            <div className={styles.menuList} role="menu">
                              {onRenameSource && (
                                <button
                                  type="button"
                                  className={styles.menuItem}
                                  data-testid="source-rename"
                                  role="menuitem"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    setRenamingId(source.id);
                                    setRenameDraft(source.title);
                                  }}
                                >
                                  Rename
                                </button>
                              )}
                              {syncEligible && onResyncSource && (
                                <button
                                  type="button"
                                  className={styles.menuItem}
                                  data-testid="source-resync"
                                  role="menuitem"
                                  disabled={isSyncing}
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    void onResyncSource(source.id);
                                  }}
                                >
                                  {isSyncing ? "Syncing…" : "Re-sync"}
                                </button>
                              )}
                              {onRemoveSource && (
                                <button
                                  type="button"
                                  className={styles.menuItem}
                                  data-testid="source-remove"
                                  role="menuitem"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    setRemovingSource(source);
                                  }}
                                >
                                  Remove source
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                  <SourceStatusBadge
                    status={source.status}
                    mediaType={source.media_type}
                    progress={source.progress}
                  />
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

      {removingSource && (
        <ConfirmDialog
          title="Remove source?"
          message={`"${removingSource.title}" will be permanently removed from this notebook.`}
          confirmLabel="Remove"
          onConfirm={() => {
            const target = removingSource;
            setRemovingSource(null);
            if (onRemoveSource) void onRemoveSource(target.id);
          }}
          onCancel={() => {
            setRemovingSource(null);
          }}
        />
      )}
    </div>
  );
}
