/**
 * Workspace layout state (FR-048, FR-UI-01): below 1024 px tabs with Chat selected; 1024–1279 px three columns
 * with Studio collapsed; from 1280 px both side panels open. A stored preference overrides the column defaults.
 */

export const LAYOUT_STORAGE_KEY = "everlast.layout";

export type LayoutMode = "tabs" | "columns";
export type PanelTab = "sources" | "chat" | "studio";

export interface LayoutPreference {
  leftCollapsed: boolean;
  rightCollapsed: boolean;
}

export interface LayoutState extends LayoutPreference {
  mode: LayoutMode;
  tab: PanelTab;
}

export function layoutModeFor(width: number): LayoutMode {
  return width < 1024 ? "tabs" : "columns";
}

function defaultsFor(width: number): LayoutPreference {
  return { leftCollapsed: false, rightCollapsed: width < 1280 };
}

export function loadLayoutPreference(): LayoutPreference | null {
  try {
    const raw = globalThis.localStorage.getItem(LAYOUT_STORAGE_KEY);
    if (raw === null) return null;
    const value = JSON.parse(raw) as { left_collapsed?: unknown; right_collapsed?: unknown } | null;
    if (typeof value?.left_collapsed !== "boolean" || typeof value.right_collapsed !== "boolean") {
      return null;
    }
    return { leftCollapsed: value.left_collapsed, rightCollapsed: value.right_collapsed };
  } catch {
    return null;
  }
}

export function saveLayoutPreference(preference: LayoutPreference): void {
  try {
    globalThis.localStorage.setItem(
      LAYOUT_STORAGE_KEY,
      JSON.stringify({
        left_collapsed: preference.leftCollapsed,
        right_collapsed: preference.rightCollapsed,
      }),
    );
  } catch {
    // The preference is a convenience only.
  }
}

export function initialLayout(width: number): LayoutState {
  const preference = loadLayoutPreference() ?? defaultsFor(width);
  return { mode: layoutModeFor(width), tab: "chat", ...preference };
}
