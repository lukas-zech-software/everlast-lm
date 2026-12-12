import type { NotebookDto, NotebookSortOrder, NotebookViewMode } from "@everlast-lm/contracts";

/**
 * Home ordering (FR-WM-03; [018-curation-text-studio] T082, T091): pinned first, then `recent` (per-user
 * `last_opened_at`, falling back to `created_at`; modifications do not count), `title_asc` (case-insensitive, ties
 * by newest created) or `created_desc`. View and sort stay in the browser's localStorage.
 */

export const VIEW_KEY = "everlast.home.view";
export const SORT_KEY = "everlast.home.sort";

const time = (iso: string | null) => (iso === null ? 0 : Date.parse(iso));
const recent = (n: NotebookDto) => time(n.last_opened_at ?? n.created_at);
const created = (a: NotebookDto, b: NotebookDto) => time(b.created_at) - time(a.created_at);

const COMPARE: Record<NotebookSortOrder, (a: NotebookDto, b: NotebookDto) => number> = {
  recent: (a, b) => recent(b) - recent(a) || created(a, b),
  title_asc: (a, b) =>
    a.title.localeCompare(b.title, undefined, { sensitivity: "base" }) || created(a, b),
  created_desc: (a, b) => created(a, b) || a.id.localeCompare(b.id),
};

export function sortNotebooks(
  notebooks: readonly NotebookDto[],
  order: NotebookSortOrder,
): NotebookDto[] {
  return [...notebooks].sort(
    (a, b) => Number(b.is_pinned) - Number(a.is_pinned) || COMPARE[order](a, b),
  );
}

function read<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const value = localStorage.getItem(key);
    return allowed.find((a) => a === value) ?? fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage unavailable: the choice applies to this page only.
  }
}

export const readView = (): NotebookViewMode => read(VIEW_KEY, ["grid", "list"], "grid");
export const readSort = (): NotebookSortOrder =>
  read(SORT_KEY, ["recent", "title_asc", "created_desc"], "recent");
export const saveView = (view: NotebookViewMode): void => write(VIEW_KEY, view);
export const saveSort = (sort: NotebookSortOrder): void => write(SORT_KEY, sort);
