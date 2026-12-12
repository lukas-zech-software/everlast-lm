"use client";

import { useCallback, useEffect, useRef, useState, type ReactElement } from "react";
import type {
  HydratedCitationDto,
  SourceDto,
  StudioArtifactDto,
  StudioArtifactSummaryDto,
} from "@everlast-lm/contracts";
import { useSignedInSession } from "../../lib/auth/use-signed-in.ts";
import { useToast } from "../../components/toast.tsx";
import { messageOf } from "../../lib/errors/messages.ts";
import { ArtifactList, isPending } from "./artifact-list.tsx";
import { ReportViewer } from "./report-viewer.tsx";
import { CreateReportModal, REPORT_TEMPLATES, type ReportRequest } from "./create-report-modal.tsx";
import styles from "./studio.module.css";

/**
 * Studio section of the right panel (FR-ST-10, C-02, C-03; [018-curation-text-studio] T055): report tiles for the
 * four templates over the explicit current selection, a polled artifact list (Queued/Running rows refresh until
 * they settle) and the report viewer. Every request goes through the typed API client.
 */

export interface StudioPanelProps {
  notebookId: string;
  activeSourceIds: readonly string[];
  sourceTitles: Readonly<Record<string, string>>;
  onSelectCitation: (citation: HydratedCitationDto) => void;
  onConverted: (source: SourceDto) => void;
  /** Poll interval while a row is Queued/Running. */
  pollMs?: number;
}

export function StudioPanel({
  notebookId,
  activeSourceIds,
  sourceTitles,
  onSelectCitation,
  onConverted,
  pollMs = 2000,
}: StudioPanelProps): ReactElement {
  const { api } = useSignedInSession();
  const toast = useToast();
  const [artifacts, setArtifacts] = useState<StudioArtifactSummaryDto[]>([]);
  const [opened, setOpened] = useState<StudioArtifactDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loads, setLoads] = useState(0);
  const [modal, setModal] = useState(false);
  const generation = useRef(0);
  const hasScope = activeSourceIds.length > 0;

  const load = useCallback(async () => {
    const seq = ++generation.current;
    try {
      const { artifacts: rows } = await api.call("listStudioArtifacts", {
        params: { notebookId },
      });
      if (seq !== generation.current) return;
      setArtifacts(rows);
      setError(null);
    } catch (err) {
      if (seq === generation.current) setError(messageOf(err));
    } finally {
      if (seq === generation.current) setLoads((n) => n + 1);
    }
  }, [api, notebookId]);

  useEffect(() => {
    void load();
    return () => {
      generation.current++;
    };
  }, [load]);

  const pending = artifacts.some(isPending);
  useEffect(() => {
    if (!pending) return undefined;
    const timer = setTimeout(() => void load(), pollMs);
    return () => clearTimeout(timer);
  }, [pending, loads, load, pollMs]);

  const upsert = (artifact: StudioArtifactDto) =>
    setArtifacts((rows) => [artifact, ...rows.filter((r) => r.id !== artifact.id)]);

  async function create(request: ReportRequest): Promise<boolean> {
    if (!hasScope) return false;
    try {
      const { artifact } = await api.call("createStudioArtifact", {
        params: { notebookId },
        body: {
          plugin_type: "report",
          ...request,
          active_source_ids: [...activeSourceIds],
          request_id: globalThis.crypto.randomUUID(),
        },
      });
      upsert(artifact);
      return true;
    } catch (err) {
      toast(messageOf(err));
      return false;
    }
  }

  async function retry(row: StudioArtifactSummaryDto) {
    if (!hasScope) return;
    try {
      const { artifact } = await api.call("retryStudioArtifact", {
        params: { notebookId, artifactId: row.id },
        body: {
          active_source_ids: [...activeSourceIds],
          request_id: globalThis.crypto.randomUUID(),
        },
      });
      upsert(artifact);
    } catch (err) {
      toast(messageOf(err));
    }
  }

  async function open(row: StudioArtifactSummaryDto) {
    try {
      const { artifact } = await api.call("getStudioArtifact", {
        params: { notebookId, artifactId: row.id },
      });
      setOpened(artifact);
    } catch (err) {
      toast(messageOf(err));
    }
  }

  async function remove(artifact: StudioArtifactDto) {
    try {
      await api.call("deleteStudioArtifact", {
        params: { notebookId, artifactId: artifact.id },
      });
      setOpened(null);
      setArtifacts((rows) => rows.filter((r) => r.id !== artifact.id));
    } catch (err) {
      toast(messageOf(err));
    }
  }

  async function convert(artifact: StudioArtifactDto) {
    if (busy) return;
    setBusy(true);
    try {
      const { source } = await api.call("convertArtifactToSource", {
        params: { notebookId, artifactId: artifact.id },
        body: { request_id: globalThis.crypto.randomUUID() },
      });
      onConverted(source);
      toast("Added to sources");
    } catch (err) {
      toast(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  function copy(markdown: string) {
    void globalThis.navigator.clipboard
      .writeText(markdown)
      .then(() => toast("Copied to clipboard"))
      .catch(() => toast("Copy failed"));
  }

  return (
    <section className={styles.panel} aria-label="Studio" data-testid="studio-panel">
      {opened ? (
        <ReportViewer
          artifact={opened}
          sourceTitles={sourceTitles}
          busy={busy}
          onSelectCitation={onSelectCitation}
          onCopy={copy}
          onDelete={() => void remove(opened)}
          onConvert={() => void convert(opened)}
          onClose={() => setOpened(null)}
        />
      ) : (
        <>
          <div className={styles.tiles} role="group" aria-label="Reports">
            {REPORT_TEMPLATES.map((t) => (
              <button
                key={t.subtype}
                type="button"
                data-testid={`report-${t.subtype}`}
                disabled={!hasScope}
                title={hasScope ? undefined : "Select at least one source"}
                onClick={() => void create({ subtype: t.subtype })}
              >
                {t.label}
              </button>
            ))}
            <button
              type="button"
              data-testid="create-report"
              disabled={!hasScope}
              title={hasScope ? undefined : "Select at least one source"}
              onClick={() => setModal(true)}
            >
              Create report…
            </button>
          </div>
          {error ? (
            <div role="alert">
              {error}
              <button type="button" onClick={() => void load()}>
                Retry
              </button>
            </div>
          ) : null}
          <ArtifactList
            artifacts={artifacts}
            canRetry={hasScope}
            onOpen={(row) => void open(row)}
            onRetry={(row) => void retry(row)}
          />
          {modal && hasScope ? (
            <CreateReportModal
              notebookId={notebookId}
              activeSourceIds={activeSourceIds}
              pollMs={pollMs}
              onSubmit={create}
              onClose={() => setModal(false)}
            />
          ) : null}
        </>
      )}
    </section>
  );
}
