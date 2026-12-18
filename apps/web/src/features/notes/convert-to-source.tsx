"use client";
import type { ReactElement } from "react";
/** FR-NM-03 / FR-WM-07: explicit single/selected/all conversion with a shared quota hint. */
export function ConvertToSource({
  slots,
  hasContent,
  busy,
  onConvert,
  testId,
  label,
}: {
  slots: { used: number; limit: number };
  hasContent: boolean;
  busy: boolean;
  onConvert: () => void;
  testId: string;
  label: string;
}): ReactElement {
  const full = slots.used >= slots.limit;
  let hint: string | undefined;
  if (full) hint = "Source limit reached";
  else if (!hasContent) hint = "No note content to convert";
  return (
    <button
      type="button"
      data-testid={testId}
      disabled={busy || full || !hasContent}
      title={hint}
      onClick={onConvert}
    >
      {busy ? "Converting…" : label}
    </button>
  );
}
