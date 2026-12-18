/**
 * In-memory "open Add sources" flag (FR-033): set by the create action, consumed once by the workspace, so the
 * dialog opens only right after creation and never on a direct load or a reopened card.
 */
const pending = new Set<string>();

export function markPendingAddSources(notebookId: string): void {
  pending.add(notebookId);
}

export function hasPendingAddSources(notebookId: string): boolean {
  return pending.has(notebookId);
}

export function consumePendingAddSources(notebookId: string): boolean {
  return pending.delete(notebookId);
}
