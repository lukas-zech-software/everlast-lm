"use client";
import type { ReactElement } from "react";
import type { HydratedCitationDto, NoteDto } from "@everlast-lm/contracts";
import { CitationBadges } from "../chat/citation-badges.tsx";
import styles from "./notes.module.css";
/** Immutable saved answer with live citation navigation (FR-NM-02, T035). */
export function SavedResponseNote({
  note,
  onSelectCitation,
  onEditable,
}: {
  note: NoteDto;
  onSelectCitation: (citation: HydratedCitationDto) => void;
  onEditable: () => void;
}): ReactElement {
  return (
    <article data-testid="saved-response-note">
      <h3>{note.title}</h3>
      <p>Saved response · Read-only</p>
      <div className={styles.content}>
        <CitationBadges
          content={note.content_md}
          citations={note.citations}
          onSelectCitation={onSelectCitation}
        />
      </div>
      <button type="button" data-testid="convert-to-editable" onClick={onEditable}>
        Convert to editable
      </button>
    </article>
  );
}
