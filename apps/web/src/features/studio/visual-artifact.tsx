"use client";

import type { ReactElement } from "react";
import {
  StudioInfographicPayloadSchema,
  StudioSlideDeckPayloadSchema,
  type HydratedCitationDto,
  type InfographicExportFormat,
  type SlideDeckExportFormat,
  type StudioArtifactDto,
  type StudioEvidenceRef,
} from "@everlast-lm/contracts";
import { useToast } from "../../components/toast.tsx";
import { useSignedInSession } from "../../lib/auth/use-signed-in.ts";
import { downloadBlob } from "../../lib/download.ts";
import { messageOf } from "../../lib/errors/messages.ts";
import { hydrateEvidence } from "./evidence.tsx";
import { InfographicViewer } from "./infographic-viewer.tsx";
import { downloadSvgScene } from "./mindmap-export.ts";
import { SlideDeckViewer } from "./slide-deck-viewer.tsx";
import { Unavailable } from "./structured-artifact.tsx";

/** A completed slide deck or infographic with its downloads (FR-ST-16, FR-ST-17). */

export function VisualArtifact({
  kind,
  notebookId,
  artifact,
  sourceTitles,
  onSelectCitation,
  onDelete,
  onClose,
}: {
  kind: "slide_deck" | "infographic";
  notebookId: string;
  artifact: StudioArtifactDto;
  sourceTitles: Readonly<Record<string, string>>;
  onSelectCitation: (citation: HydratedCitationDto) => void;
  onDelete: () => void;
  onClose: () => void;
}): ReactElement {
  const { api } = useSignedInSession();
  const toast = useToast();
  const chrome = { title: artifact.title, onDelete, onClose };
  const onCitation = (citation: StudioEvidenceRef) =>
    onSelectCitation(hydrateEvidence(citation, sourceTitles));
  const unavailable = (
    <Unavailable
      artifact={artifact}
      message="This output is not available."
      onDelete={onDelete}
      onClose={onClose}
    />
  );

  async function exportSlides(format: SlideDeckExportFormat) {
    try {
      const file = await api.fetchBlob(
        `/api/notebooks/${notebookId}/studio/artifacts/${artifact.id}/export-slides`,
        { format },
      );
      downloadBlob(file, `slide-deck-${artifact.id.slice(0, 8)}.${format}`);
    } catch (err) {
      toast(messageOf(err));
    }
  }

  async function exportInfographic(format: InfographicExportFormat) {
    try {
      await downloadSvgScene(
        await api.call("exportInfographic", {
          params: { notebookId, artifactId: artifact.id },
          body: { format },
        }),
      );
    } catch (err) {
      toast(messageOf(err));
    }
  }

  if (kind === "slide_deck") {
    const payload = StudioSlideDeckPayloadSchema.safeParse(artifact.payload_json);
    if (!payload.success) return unavailable;
    return (
      <SlideDeckViewer
        {...chrome}
        payload={payload.data}
        onCitation={onCitation}
        onExport={(format) => void exportSlides(format)}
      />
    );
  }
  const payload = StudioInfographicPayloadSchema.safeParse(artifact.payload_json);
  if (!payload.success) return unavailable;
  return (
    <InfographicViewer
      {...chrome}
      payload={payload.data}
      onCitation={onCitation}
      onExport={(format) => void exportInfographic(format)}
    />
  );
}
