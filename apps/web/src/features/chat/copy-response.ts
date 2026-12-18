import type { HydratedCitationDto } from "@everlast-lm/contracts";

/**
 * Clipboard text for an answer (FR-GC-09; ported from `v4.0-legacy` `stripCitationBadges`): with citations the
 * `[n]` markers stay inline and a source list follows; without them the markers are removed.
 */

const MARKER = /\[\[(\d+)\]\]/g;
const MARKER_WITH_SPACE = /\s*\[\[\d+\]\]/g;

function locatorLabel(citation: HydratedCitationDto): string {
  const locator = citation.locator;
  if (locator === null) return "";
  if ("page_number" in locator) return ` · p. ${locator.page_number}`;
  if ("start_ms" in locator) {
    const seconds = Math.floor(locator.start_ms / 1000);
    return ` · ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  }
  return "";
}

export function copyText(
  content: string,
  citations: readonly HydratedCitationDto[],
  withCitations: boolean,
): string {
  if (!withCitations) return content.replace(MARKER_WITH_SPACE, "").trim();
  const text = content.replace(MARKER, "[$1]").trim();
  const seen = new Set<number>();
  const lines: string[] = [];
  for (const citation of citations) {
    if (seen.has(citation.badge_number) || citation.status !== "available") continue;
    seen.add(citation.badge_number);
    lines.push(
      `[${citation.badge_number}] ${citation.source_title ?? ""}${locatorLabel(citation)}`,
    );
  }
  return lines.length === 0 ? text : `${text}\n\nSources:\n${lines.join("\n")}`;
}
