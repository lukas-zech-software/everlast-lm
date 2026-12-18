import { countCodePoints, MAX_NOTEBOOK_TITLE_CODE_POINTS } from "@everlast-lm/contracts";

/** Notebook title rules (FR-035, FR-WM-01): trimmed, 1–100 Unicode code points; the server re-validates. */

export type TitleCheck = { ok: true; value: string } | { ok: false; message: string };

export function validateTitle(raw: string): TitleCheck {
  const value = raw.trim();
  const length = countCodePoints(value);
  if (length < 1) return { ok: false, message: "Title cannot be empty." };
  if (length > MAX_NOTEBOOK_TITLE_CODE_POINTS) {
    return { ok: false, message: "Title must be 100 characters or fewer." };
  }
  return { ok: true, value };
}
