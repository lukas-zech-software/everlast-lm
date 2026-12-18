import { recordUsage } from "@everlast-lm/telemetry";

/**
 * `note.saved` after the note write committed (FR-022, NFR-OBS-04; [021-observability-telemetry] T059). Shared by the
 * notes and Studio services, which own the writes; a replayed save adds nothing.
 */
export function recordNoteSaved(userId: string, notebookId: string): void {
  recordUsage({ action: "note.saved", notebookId, userId, outcome: "none" });
}
