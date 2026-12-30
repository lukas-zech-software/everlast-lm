"use client";

import { useEffect, useState, type ReactElement } from "react";
import type {
  HydratedCitationDto,
  SourceDto,
  StudioArtifactDto,
  StudioArtifactSummaryDto,
  StudioArtifactUnavailable,
  VisibleChatMessageDto,
} from "@everlast-lm/contracts";
import { useSignedInSession } from "../../lib/auth/use-signed-in.ts";
import { useToast } from "../../components/toast.tsx";
import { messageOf } from "../../lib/errors/messages.ts";
import { GuestQuotaBanner } from "../guest/guest-quota-banner.tsx";
import { ArtifactList } from "./artifact-list.tsx";
import { ReportViewer } from "./report-viewer.tsx";
import { CreateReportModal, REPORT_TEMPLATES, type ReportRequest } from "./create-report-modal.tsx";
import { CreateStudioModal, STUDIO_SETUPS, type ConfigurableKind } from "./create-studio-modal.tsx";
import { DataTableModal } from "./data-table-modal.tsx";
import { LearningArtifact } from "./learning-artifact.tsx";
import { StructuredArtifact, Unavailable } from "./structured-artifact.tsx";
import { useStudioArtifacts } from "./use-studio-artifacts.ts";
import { VisualArtifact } from "./visual-artifact.tsx";
import styles from "./studio.module.css";

/**
 * Studio section of the right panel (FR-ST-08/09/10/18, C-02, C-03; [018-curation-text-studio] T055,
 * [019-multimodal-analytics] T044/T054, [020-active-learning-cutover] T008): generator tiles over the explicit
 * current selection, a polled artifact list and the viewers. Every request goes through the typed API client.
 */

export interface StudioPanelProps {
  notebookId: string;
  activeSourceIds: readonly string[];
  sourceTitles: Readonly<Record<string, string>>;
  onSelectCitation: (citation: HydratedCitationDto) => void;
  onConverted: (source: SourceDto) => void;
  /** Messages of a mindmap drilldown or learning item Explain, to show in the chat (FR-ST-09, FR-ST-13/14). */
  onChatMessages?: ((messages: VisibleChatMessageDto[]) => void) | undefined;
  /** Raised by the notebook overview's Mind Map chip; each new value creates one mindmap. */
  mindmapRequest?: number | undefined;
  claimMindmapRequest?: ((request: number) => boolean) | undefined;
  /** Poll interval while a row is Queued/Running. */
  pollMs?: number;
}

interface Opened {
  artifact: StudioArtifactDto;
  unavailable?: StudioArtifactUnavailable | undefined;
}

function OpenArtifact({
  opened,
  panel,
  onClose,
  onDelete,
}: {
  opened: Opened;
  panel: StudioPanelProps;
  onClose: () => void;
  onDelete: () => void;
}): ReactElement {
  const { api } = useSignedInSession();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const { artifact, unavailable } = opened;
  const common = { artifact, onClose, onDelete };
  if (unavailable) return <Unavailable {...common} message={unavailable.message} />;

  async function convert() {
    if (busy) return;
    setBusy(true);
    try {
      const { source } = await api.call("convertArtifactToSource", {
        params: { notebookId: panel.notebookId, artifactId: artifact.id },
        body: { request_id: globalThis.crypto.randomUUID() },
      });
      panel.onConverted(source);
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

  switch (artifact.plugin_type) {
    case "mindmap":
    case "data_table": {
      return (
        <StructuredArtifact
          {...common}
          kind={artifact.plugin_type}
          notebookId={panel.notebookId}
          activeSourceIds={panel.activeSourceIds}
          sourceTitles={panel.sourceTitles}
          onSelectCitation={panel.onSelectCitation}
          onChatMessages={(messages) => panel.onChatMessages?.(messages)}
        />
      );
    }
    case "report": {
      return (
        <ReportViewer
          {...common}
          sourceTitles={panel.sourceTitles}
          busy={busy}
          onSelectCitation={panel.onSelectCitation}
          onCopy={copy}
          onConvert={() => void convert()}
        />
      );
    }
    case "flashcards":
    case "quiz":
    case "learning_overview": {
      return (
        <LearningArtifact
          {...common}
          kind={artifact.plugin_type}
          notebookId={panel.notebookId}
          activeSourceIds={panel.activeSourceIds}
          sourceTitles={panel.sourceTitles}
          onSelectCitation={panel.onSelectCitation}
          onChatMessages={(messages) => panel.onChatMessages?.(messages)}
        />
      );
    }
    case "slide_deck":
    case "infographic": {
      return (
        <VisualArtifact
          {...common}
          kind={artifact.plugin_type}
          notebookId={panel.notebookId}
          sourceTitles={panel.sourceTitles}
          onSelectCitation={panel.onSelectCitation}
        />
      );
    }
  }
}

function studioActionHint(guestExhausted: boolean, activeCount: number): string | undefined {
  if (guestExhausted) return "Demo AI usage limit reached";
  return activeCount > 0 ? undefined : "Select at least one source";
}

export function StudioPanel(props: StudioPanelProps): ReactElement {
  const { notebookId, activeSourceIds, mindmapRequest, claimMindmapRequest, pollMs = 2000 } = props;
  const { api, accountKind, guest } = useSignedInSession();
  const studio = useStudioArtifacts({ notebookId, activeSourceIds, pollMs });
  const [opened, setOpened] = useState<Opened | null>(null);
  const [modal, setModal] = useState<"report" | "data_table" | ConfigurableKind | null>(null);
  const guestExhausted = accountKind === "guest" && guest?.quota.exhausted === true;
  const hasScope = activeSourceIds.length > 0 && !guestExhausted;
  const hint = studioActionHint(guestExhausted, activeSourceIds.length);

  const { create } = studio;
  useEffect(() => {
    if (!mindmapRequest || !claimMindmapRequest?.(mindmapRequest)) return;
    void create({ plugin_type: "mindmap", subtype: "default" });
  }, [mindmapRequest, claimMindmapRequest, create]);

  const createReport = (request: ReportRequest) => create({ plugin_type: "report", ...request });

  const open = (row: StudioArtifactSummaryDto) =>
    void studio.attempt(async () => {
      setOpened(
        await api.call("getStudioArtifact", { params: { notebookId, artifactId: row.id } }),
      );
    });

  const remove = (artifactId: string) =>
    void studio.remove(artifactId).then((removed) => {
      if (removed) setOpened(null);
    });

  if (opened) {
    return (
      <section className={styles.panel} aria-label="Studio" data-testid="studio-panel">
        <OpenArtifact
          opened={opened}
          panel={props}
          onClose={() => setOpened(null)}
          onDelete={() => remove(opened.artifact.id)}
        />
      </section>
    );
  }

  return (
    <section className={styles.panel} aria-label="Studio" data-testid="studio-panel">
      {guestExhausted ? (
        <GuestQuotaBanner contactEmail={guest.contactEmail} limit={guest.quota.exhausted_limit} />
      ) : null}
      {hint ? <p className={styles.hint}>{hint}</p> : null}
      <div className={styles.tiles} role="group" aria-label="Reports">
        {REPORT_TEMPLATES.map((t) => (
          <button
            key={t.subtype}
            type="button"
            data-family="document"
            data-testid={`report-${t.subtype}`}
            disabled={!hasScope}
            title={hint}
            onClick={() => void createReport({ subtype: t.subtype })}
          >
            {t.label}
          </button>
        ))}
        <button
          type="button"
          data-family="document"
          data-testid="create-report"
          disabled={!hasScope}
          title={hint}
          onClick={() => setModal("report")}
        >
          Create report…
        </button>
        <button
          type="button"
          data-testid="studio-tile-mindmap"
          disabled={!hasScope}
          title={hint}
          onClick={() => void create({ plugin_type: "mindmap", subtype: "default" })}
        >
          Mind Map
        </button>
        <button
          type="button"
          data-testid="studio-tile-data_table"
          disabled={!hasScope}
          title={hint}
          onClick={() => setModal("data_table")}
        >
          Data Table…
        </button>
        {(Object.keys(STUDIO_SETUPS) as ConfigurableKind[]).map((kind) => (
          <button
            key={kind}
            type="button"
            data-family="learning"
            data-testid={`studio-tile-${kind}`}
            disabled={!hasScope}
            title={hint}
            onClick={() => setModal(kind)}
          >
            {STUDIO_SETUPS[kind].title}…
          </button>
        ))}
      </div>
      {studio.error ? (
        <div role="alert">
          {studio.error}
          <button type="button" onClick={() => void studio.load()}>
            Retry
          </button>
        </div>
      ) : null}
      <ArtifactList
        artifacts={studio.artifacts}
        canRetry={hasScope}
        onOpen={open}
        onRetry={studio.retry}
        onCancel={studio.cancel}
      />
      {modal === "report" && hasScope ? (
        <CreateReportModal
          notebookId={notebookId}
          activeSourceIds={activeSourceIds}
          pollMs={pollMs}
          onSubmit={createReport}
          onClose={() => setModal(null)}
        />
      ) : null}
      {modal === "data_table" && hasScope ? (
        <DataTableModal
          onSubmit={(request) => {
            setModal(null);
            void create({ plugin_type: "data_table", subtype: "default", ...request });
          }}
          onClose={() => setModal(null)}
        />
      ) : null}
      {modal && modal !== "report" && modal !== "data_table" && hasScope ? (
        <CreateStudioModal
          key={modal}
          kind={modal}
          onSubmit={(request) => {
            setModal(null);
            void create(request);
          }}
          onClose={() => setModal(null)}
        />
      ) : null}
    </section>
  );
}
