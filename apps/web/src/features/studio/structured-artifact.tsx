"use client";

import { useState, type ReactElement } from "react";
import {
  assertNever,
  StudioDataTablePayloadSchema,
  StudioMindmapPayloadSchema,
  type DataTableExportFormat,
  type HydratedCitationDto,
  type MindmapExportFormat,
  type StudioArtifactDto,
  type StudioEvidenceRef,
  type VisibleChatMessageDto,
} from "@everlast-lm/contracts";
import { ConfirmDialog } from "../../components/confirm-dialog.tsx";
import { useToast } from "../../components/toast.tsx";
import { useSignedInSession } from "../../lib/auth/use-signed-in.ts";
import { downloadBlob } from "../../lib/download.ts";
import { ApiError } from "../../lib/api/errors.ts";
import { messageOf } from "../../lib/errors/messages.ts";
import { downloadSvgScene } from "./mindmap-export.ts";
import { MindmapViewer } from "./mindmap-viewer.tsx";
import { TableViewer } from "./table-viewer.tsx";
import styles from "./studio.module.css";

/** A completed mindmap or data table with its server actions (FR-ST-08/09/18). */

interface StructuredProps {
  notebookId: string;
  artifact: StudioArtifactDto;
  activeSourceIds: readonly string[];
  sourceTitles: Readonly<Record<string, string>>;
  onSelectCitation: (citation: HydratedCitationDto) => void;
  onChatMessages: (messages: VisibleChatMessageDto[]) => void;
  onDelete: () => void;
  onClose: () => void;
}

export function DeleteAction({
  title,
  onDelete,
}: {
  title: string;
  onDelete: () => void;
}): ReactElement {
  const [confirming, setConfirming] = useState(false);
  return (
    <div className={styles.viewerActions}>
      <button type="button" data-testid="studio-delete" onClick={() => setConfirming(true)}>
        Delete
      </button>
      {confirming ? (
        <ConfirmDialog
          title="Delete"
          message={`Delete “${title}”? This cannot be undone.`}
          confirmLabel="Delete"
          onCancel={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false);
            onDelete();
          }}
        />
      ) : null}
    </div>
  );
}

function MindmapArtifact(props: StructuredProps): ReactElement {
  const { notebookId, artifact, activeSourceIds, onChatMessages, onClose } = props;
  const { api } = useSignedInSession();
  const toast = useToast();
  const [prompt, setPrompt] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const payload = StudioMindmapPayloadSchema.safeParse(artifact.payload_json);
  if (!payload.success) return <Unavailable {...props} message="This mindmap is not available." />;
  const params = { notebookId, artifactId: artifact.id };

  const drilldown = async (nodeId: string) => {
    if (busy) return;
    if (activeSourceIds.length === 0) {
      setPrompt("Select the supporting sources of this node first.");
      return;
    }
    setBusy(true);
    setPrompt(null);
    try {
      const result = await api.call("mindmapDrilldown", {
        params,
        body: {
          node_id: nodeId,
          active_source_ids: [...activeSourceIds],
          request_id: globalThis.crypto.randomUUID(),
        },
      });
      onChatMessages(result.messages);
    } catch (err) {
      if (err instanceof ApiError && err.code === "StudioDrilldownUnsupported") {
        setPrompt(err.message);
      } else {
        toast(messageOf(err));
      }
    } finally {
      setBusy(false);
    }
  };

  const download = async (format: MindmapExportFormat, expandedNodeIds: string[]) => {
    try {
      const scene = await api.call("exportMindmap", {
        params,
        body: { format, expanded_node_ids: expandedNodeIds },
      });
      await downloadSvgScene(scene);
    } catch (err) {
      toast(messageOf(err));
    }
  };

  return (
    <MindmapViewer
      title={artifact.title}
      payload={payload.data}
      onDrilldown={(nodeId) => void drilldown(nodeId)}
      onExport={(format, ids) => void download(format, ids)}
      onClose={onClose}
    >
      {busy ? <p role="status">Asking in chat…</p> : null}
      {prompt ? (
        <p role="alert" data-testid="select-sources-prompt">
          {prompt}
        </p>
      ) : null}
      <DeleteAction title={artifact.title} onDelete={props.onDelete} />
    </MindmapViewer>
  );
}

function TableArtifact(props: StructuredProps): ReactElement {
  const { notebookId, artifact, sourceTitles, onSelectCitation, onClose } = props;
  const { api } = useSignedInSession();
  const toast = useToast();
  const payload = StudioDataTablePayloadSchema.safeParse(artifact.payload_json);
  if (!payload.success) return <Unavailable {...props} message="This table is not available." />;

  const select = (citation: StudioEvidenceRef) =>
    onSelectCitation({
      badge_number: citation.badge_number,
      source_id: citation.source_id,
      chunk_id: citation.chunk_id,
      status: citation.source_id in sourceTitles ? "available" : "deleted",
      source_title: sourceTitles[citation.source_id] ?? null,
      source_media_type: null,
      snippet: citation.snippet,
      locator: null,
    });

  const download = async (format: DataTableExportFormat, orderedRowIds: string[]) => {
    try {
      const file = await api.fetchBlob(
        `/api/notebooks/${notebookId}/studio/artifacts/${artifact.id}/export-table`,
        { format, ordered_row_ids: orderedRowIds },
      );
      downloadBlob(file, `data-table-${artifact.id.slice(0, 8)}.${format}`);
    } catch (err) {
      toast(messageOf(err));
    }
  };

  return (
    <TableViewer
      title={artifact.title}
      payload={payload.data}
      onSelectCitation={select}
      onExport={(format, ids) => void download(format, ids)}
      onClose={onClose}
    >
      <DeleteAction title={artifact.title} onDelete={props.onDelete} />
    </TableViewer>
  );
}

export function Unavailable({
  artifact,
  message,
  onDelete,
  onClose,
}: Pick<StructuredProps, "artifact" | "onDelete" | "onClose"> & {
  message: string;
}): ReactElement {
  return (
    <div className={styles.viewer}>
      <button type="button" data-testid="studio-viewer-close" onClick={onClose}>
        Back
      </button>
      <p role="alert" data-testid="studio-artifact-unavailable">
        {message}
      </p>
      <DeleteAction title={artifact.title} onDelete={onDelete} />
    </div>
  );
}

export function StructuredArtifact(
  props: StructuredProps & { kind: "mindmap" | "data_table" },
): ReactElement {
  const { kind } = props;
  switch (kind) {
    case "mindmap": {
      return <MindmapArtifact {...props} />;
    }
    case "data_table": {
      return <TableArtifact {...props} />;
    }
    default: {
      return assertNever(kind);
    }
  }
}
