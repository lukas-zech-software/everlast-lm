import { useEffect, useState } from "react";

/**
 * Output-language change signal (FR-UI-02, FR-GC-04, FR-GC-05; [018-curation-text-studio] T092): the settings menu
 * and the notebook language select announce a saved change; generated views (overview, follow-up chips) include
 * the returned version in their request key, so they hide the old-language result and refetch at once.
 */

export const OUTPUT_LANGUAGE_EVENT = "everlast:output-language-changed";

export function notifyOutputLanguageChanged(): void {
  globalThis.dispatchEvent(new Event(OUTPUT_LANGUAGE_EVENT));
}

/** A counter that increases on every saved output-language change in this tab. */
export function useOutputLanguageVersion(): number {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const bump = () => {
      setVersion((v) => v + 1);
    };
    globalThis.addEventListener(OUTPUT_LANGUAGE_EVENT, bump);
    return () => {
      globalThis.removeEventListener(OUTPUT_LANGUAGE_EVENT, bump);
    };
  }, []);
  return version;
}
