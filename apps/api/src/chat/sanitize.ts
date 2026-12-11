/**
 * Model text neutralization (FR-GC-02, D13). Only the verifier may emit `[[n]]` citation badges and
 * the "(Computed)" label. Every step replaces characters instead of deleting them so adjacent tokens
 * cannot recombine into a badge across passes; fixed-point loop guarantees idempotency.
 */

function replaceControlChars(input: string): string {
  let result = "";
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    const isControl =
      (code >= 0x00 && code <= 0x08) || (code >= 0x0b && code <= 0x1f) || code === 0x7f;
    result += isControl ? " " : input.charAt(i);
  }
  return result;
}

function fixpoint(text: string, step: (s: string) => string): string {
  let out = text;
  for (let previous: string | null = null; previous !== out;) {
    previous = out;
    out = step(out);
  }
  return out;
}

export function neutralizeMarkers(text: string): string {
  return fixpoint(text, (out) =>
    replaceControlChars(out)
      .replace(/\[(?=\s*\[)/g, "［")
      .replace(/(?<=\]\s*)\]/g, "］")
      .replace(/\[(\s*\d{1,6}\s*)\]/g, "［$1］")
      .replace(/\(\s*computed\s*\)/gi, "computed")
      .replace(/[ \t]{2,}/g, " "),
  );
}

/** Neutralizes every bracket and angle bracket for short single-line labels. */
export function plainLabel(text: string, max: number): string {
  return fixpoint(text.replace(/\s+/g, " "), (out) =>
    replaceControlChars(out)
      .replace(/\[/g, "［")
      .replace(/\]/g, "］")
      .replace(/</g, "‹")
      .replace(/>/g, "›")
      .replace(/\(\s*computed\s*\)/gi, "computed")
      .replace(/[ \t]{2,}/g, " "),
  )
    .trim()
    .slice(0, max)
    .trim();
}
