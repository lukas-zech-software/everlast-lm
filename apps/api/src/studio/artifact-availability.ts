import {
  InvalidScopeError,
  SourceSnapshotInvalidError,
  type SourceRevisionPair,
  type StudioArtifactUnavailable,
} from "@everlast-lm/contracts";

/**
 * [019-multimodal-analytics] T042 — mindmaps and data tables carry source-derived titles and payloads, so both are
 * hidden once a captured source is deleted, replaced or no longer accessible (FR-WM-04, C-02, NFR-EVAL-04;
 * v4.0-legacy PR #161 review). Reports retain only their title after invalidation (FR-ST-10).
 */

interface ArtifactKind {
  plugin_type: string;
  title: string;
  source_revisions_snapshot: SourceRevisionPair[];
}

const KIND_NAME: Record<string, string> = {
  report: "Report",
  mindmap: "Mindmap",
  data_table: "Data table",
  flashcards: "Flashcards",
  quiz: "Quiz",
  learning_overview: "Learning overview",
  slide_deck: "Slide deck",
  infographic: "Infographic",
};

export const genericTitle = (pluginType: string): string =>
  KIND_NAME[pluginType] ?? "Studio artifact";

export type VerifySnapshot = (snapshot: SourceRevisionPair[]) => Promise<void>;

/** `undefined` while the captured snapshot is still valid; other failures are not swallowed. */
export async function unavailableReason(
  row: ArtifactKind,
  verify: VerifySnapshot,
): Promise<StudioArtifactUnavailable | undefined> {
  try {
    await verify(row.source_revisions_snapshot);
    return undefined;
  } catch (err) {
    if (!(err instanceof SourceSnapshotInvalidError || err instanceof InvalidScopeError)) {
      throw err;
    }
    return {
      code: err instanceof InvalidScopeError ? "Unauthorized" : "SourceChanged",
      message: `The sources of this ${genericTitle(row.plugin_type).toLowerCase()} are no longer available.`,
    };
  }
}

/**
 * One check per distinct snapshot; any failed check fails closed for that row only, so the panel's polling list
 * never turns into a 500.
 */
export function redactUnavailableTitles<Row extends ArtifactKind>(
  rows: readonly Row[],
  verify: VerifySnapshot,
): Promise<Row[]> {
  const checks = new Map<string, Promise<boolean>>();
  const available = (snapshot: SourceRevisionPair[]) => {
    const key = JSON.stringify(snapshot);
    const check =
      checks.get(key) ??
      verify(snapshot).then(
        () => true,
        () => false,
      );
    checks.set(key, check);
    return check;
  };
  return Promise.all(
    rows.map(async (row) =>
      row.plugin_type === "report" || (await available(row.source_revisions_snapshot))
        ? row
        : { ...row, title: genericTitle(row.plugin_type) },
    ),
  );
}
