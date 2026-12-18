import type { NotebookTheme } from "@everlast-lm/contracts";

/**
 * Theme (FR-UI-02; [018-curation-text-studio] T082): `<html data-theme>` is `light` or `dark`; `system` follows
 * `prefers-color-scheme`. The choice is kept in localStorage for the pre-paint script and on the server.
 */

export const THEME_STORAGE_KEY = "everlast.theme";

export function resolveTheme(theme: NotebookTheme, dark: boolean): "light" | "dark" {
  if (theme === "system") return dark ? "dark" : "light";
  return theme;
}

function prefersDark(): boolean {
  return typeof globalThis.matchMedia === "function"
    ? globalThis.matchMedia("(prefers-color-scheme: dark)").matches
    : false;
}

/** Applies the theme synchronously (no reload) and remembers it for the next first paint. */
export function applyTheme(theme: NotebookTheme): void {
  document.documentElement.dataset.theme = resolveTheme(theme, prefersDark());
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Storage can be unavailable (private mode); the theme still applies for this page.
  }
}

/**
 * Inline pre-paint script (nonce-carrying, strict CSP): sets `data-theme` from localStorage before the first paint
 * so a dark theme never flashes light.
 */
export const THEME_SCRIPT = `(function(){try{var t=localStorage.getItem("${THEME_STORAGE_KEY}");if(t!=="light"&&t!=="dark"){t=window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"}document.documentElement.dataset.theme=t}catch(e){}})();`;
