import {
  InputLanguageSchema,
  resolveOutputLanguage,
  type Notebook,
  type NotebookSortOrder,
  type OwnerNotebookPreferences,
  type OwnerWorkspacePreferences,
} from "@everlast-lm/contracts";
import {
  buildNotebookOverview,
  getNotebookMetadata,
  getNotebookRecord,
  getOwnerNotebookPreferences,
  getOwnerWorkspacePreferences,
  getReadySourceCount,
  patchOwnerNotebookPreferences,
  patchOwnerWorkspacePreferences,
  recordNotebookOpened,
  setNotebookIcon,
  setNotebookPinned,
  sortNotebookOverview,
  type NotebookOverviewItem,
} from "@everlast-lm/db";

/**
 * Package 2.1 workspace comfort service (FR-WM-02, FR-WM-03, FR-UI-02). Preferences, icons and pins are stored in
 * PostgreSQL (specs/013, DEV-04 closed); the API has already authorized the caller from the v1 notebook row.
 */
export class WorkspacePreferencesService {
  /** The notebook from PostgreSQL (FR-007); null when it does not exist. */
  getNotebook(notebookId: string): Promise<Notebook | null> {
    return getNotebookRecord(notebookId);
  }

  /**
   * Adds icon, Ready count and the caller's pin/last-opened state to PostgreSQL notebook rows, then sorts.
   * Sort order has no server copy (it lives in the browser's localStorage, FR-WM-03): default `recent`.
   */
  async overview(
    ownerId: string,
    notebooks: Notebook[],
    requestedSort: NotebookSortOrder = "recent",
  ): Promise<NotebookOverviewItem[]> {
    const items = await buildNotebookOverview(ownerId, notebooks);
    return sortNotebookOverview(items, requestedSort);
  }

  async decorate(ownerId: string, notebook: Notebook): Promise<NotebookOverviewItem> {
    const [metadata, preference, readyCount] = await Promise.all([
      getNotebookMetadata(notebook.id),
      getOwnerNotebookPreferences(ownerId, notebook.id),
      getReadySourceCount(notebook.id),
    ]);
    return {
      ...notebook,
      icon_emoji: metadata.icon_emoji,
      icon_source: metadata.icon_source,
      ready_source_count: readyCount,
      is_pinned: preference.is_pinned,
      last_opened_at: preference.last_opened_at,
      owner_role: "Owner",
    };
  }

  updateNotebookIcon(ownerId: string, notebookId: string, icon: string): Promise<boolean> {
    return setNotebookIcon(ownerId, notebookId, icon);
  }

  markNotebookOpened(ownerId: string, notebookId: string): Promise<OwnerNotebookPreferences> {
    return recordNotebookOpened(ownerId, notebookId);
  }

  pinNotebook(
    ownerId: string,
    notebookId: string,
    isPinned: boolean,
  ): Promise<OwnerNotebookPreferences> {
    return setNotebookPinned(ownerId, notebookId, isPinned);
  }

  getOwnerPreferences(ownerId: string): Promise<OwnerWorkspacePreferences> {
    return getOwnerWorkspacePreferences(ownerId);
  }

  patchOwnerPreferences(
    ownerId: string,
    patch: Partial<Omit<OwnerWorkspacePreferences, "owner_id">>,
  ): Promise<OwnerWorkspacePreferences> {
    return patchOwnerWorkspacePreferences(ownerId, patch);
  }

  getNotebookPreferences(ownerId: string, notebookId: string): Promise<OwnerNotebookPreferences> {
    return getOwnerNotebookPreferences(ownerId, notebookId);
  }

  patchNotebookPreferences(
    ownerId: string,
    notebookId: string,
    patch: Partial<Omit<OwnerNotebookPreferences, "owner_id" | "notebook_id" | "last_opened_at">>,
  ): Promise<OwnerNotebookPreferences> {
    return patchOwnerNotebookPreferences(ownerId, notebookId, patch);
  }

  /**
   * Input/output language precedence (FR-UI-02): job → personal override (from v6.0; unused in v1–v5) →
   * notebook language set by the Owner → user default → supported browser locale → `en-US` (input: `auto`).
   */
  async resolveLanguagePreferences(
    ownerId: string,
    notebookId: string,
    browserLocale?: string,
    jobInputLanguage?: string,
    jobOutputLanguage?: string,
  ): Promise<{ input_language: string; output_language: string }> {
    const [user, notebook] = await Promise.all([
      getOwnerWorkspacePreferences(ownerId),
      getOwnerNotebookPreferences(ownerId, notebookId),
    ]);
    const inputCandidates = [
      jobInputLanguage,
      notebook.notebook_input_language,
      user.input_language,
      "auto",
    ];
    const inputLanguage =
      inputCandidates.find((c) => c && InputLanguageSchema.safeParse(c).success) ?? "auto";
    return {
      input_language: inputLanguage,
      output_language: resolveOutputLanguage({
        jobLanguage: jobOutputLanguage ?? null,
        personalOverride: null,
        notebookDefault: notebook.notebook_output_language,
        userDefault: user.output_language,
        browserLocale: browserLocale ?? null,
      }),
    };
  }
}
