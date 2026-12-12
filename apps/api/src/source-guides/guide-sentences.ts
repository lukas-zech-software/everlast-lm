import { countCodePoints } from "@everlast-lm/contracts";

/**
 * Sentence count for the "exactly one sentence" rule of Source Guides for sources under 50 words (FR-SI-02),
 * ported unchanged from v4.0 (`apps/api/src/source-guides/package-v2-2.ts`). Deterministic and linear: whitespace
 * tokens only (line breaks and Markdown emphasis are not boundaries), `!`/`?` always end a sentence, `.`/`…` only
 * before an upper-case or numeric next token and not after an abbreviation or a German ordinal ("z. B.", "u. a.",
 * "Fr.", "e.g.", "10."). A line that starts a Markdown list item is a new sentence. `Intl.Segmenter` miscounted
 * both cases in the live Gate v2.0 #1 run (2026-10-20).
 */

/** Lower-cased abbreviations (without the final dot) that do not end a sentence (en/de). */
const ABBREVIATIONS = new Set([
  "e.g",
  "i.e",
  "etc",
  "vs",
  "approx",
  "no",
  "nr",
  "fr",
  "mo",
  "di",
  "mi",
  "do",
  "sa",
  "so",
  "mon",
  "tue",
  "wed",
  "thu",
  "fri",
  "sat",
  "sun",
  "dr",
  "mr",
  "mrs",
  "ms",
  "st",
  "ca",
  "bzw",
  "usw",
  "vgl",
  "ggf",
  "inkl",
  "evtl",
  "z.b",
  "u.a",
  "d.h",
  "s.o",
  "s.u",
  "u.u",
]);
const TRAILING_CLOSERS = new Set(['"', "'", ")", "]", "*", "_", "»", "«", "“", "”", "’"]);
const LEADING_OPENERS = new Set([
  '"',
  "'",
  "(",
  "[",
  "*",
  "_",
  "»",
  "«",
  "“",
  "„",
  "‘",
  "#",
  "-",
  "•",
]);

interface SentenceToken {
  value: string;
  lineStart: boolean;
}

function tokenize(text: string): SentenceToken[] {
  const tokens: SentenceToken[] = [];
  for (const line of text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)) {
    line
      .split(/\s+/u)
      .filter(Boolean)
      .forEach((value, index) => tokens.push({ value, lineStart: index === 0 }));
  }
  return tokens;
}

function isOrderedMarker(token: string): boolean {
  const body = token.endsWith(".") || token.endsWith(")") ? token.slice(0, -1) : "";
  return body.length > 0 && body.length <= 3 && /^\d+$/.test(body);
}

function isListStart(token: SentenceToken): boolean {
  return (
    token.lineStart &&
    (token.value === "-" ||
      token.value === "*" ||
      token.value === "•" ||
      isOrderedMarker(token.value))
  );
}

function stripTrailingClosers(value: string): string {
  let end = value.length;
  while (end > 0 && TRAILING_CLOSERS.has(value.charAt(end - 1))) end -= 1;
  return value.slice(0, end);
}

function firstCoreChar(value: string): string | undefined {
  let begin = 0;
  while (begin < value.length && LEADING_OPENERS.has(value.charAt(begin))) begin += 1;
  return value[begin];
}

function startsSentence(value: string): boolean {
  const first = firstCoreChar(value);
  if (!first) return false;
  return first !== first.toLowerCase() || (first >= "0" && first <= "9");
}

function isAbbreviation(word: string): boolean {
  let begin = 0;
  while (begin < word.length && LEADING_OPENERS.has(word.charAt(begin))) begin += 1;
  const bare = word.slice(begin).toLowerCase();
  if (countCodePoints(bare) === 1) return true;
  if (/^\d{1,2}$/.test(bare)) return true; // German ordinal "10."
  return ABBREVIATIONS.has(bare);
}

function endsSentence(current: SentenceToken, next: SentenceToken): boolean {
  if (isListStart(next)) return true;
  const core = stripTrailingClosers(current.value);
  const last = core.at(-1);
  if (last === "!" || last === "?") return true;
  if (last !== "." && last !== "…") return false;
  if (!startsSentence(next.value)) return false;
  return !(last === "." && isAbbreviation(core.slice(0, -1)));
}

export function countSentences(text: string): number {
  const tokens = tokenize(text);
  if (tokens.length === 0) return 0;
  let sentences = 1;
  for (let i = 0; i < tokens.length - 1; i += 1) {
    const current = tokens[i];
    const next = tokens[i + 1];
    if (current && next && endsSentence(current, next)) sentences += 1;
  }
  return sentences;
}
