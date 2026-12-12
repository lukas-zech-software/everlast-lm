/**
 * Markdown toolbar edits (FR-NM-01; [018-curation-text-studio] T062): headings and lists prefix every selected
 * line, emphasis and links wrap the selection. Pure, so the editor and tests share it.
 */

export type MarkdownAction = "h1" | "h2" | "bold" | "italic" | "bullets" | "numbers" | "link";

export const MARKDOWN_ACTIONS: ReadonlyArray<{ action: MarkdownAction; label: string }> = [
  { action: "h1", label: "H1" },
  { action: "h2", label: "H2" },
  { action: "bold", label: "Bold" },
  { action: "italic", label: "Italic" },
  { action: "bullets", label: "Bulleted list" },
  { action: "numbers", label: "Numbered list" },
  { action: "link", label: "Link" },
];

const WRAP: Partial<Record<MarkdownAction, [string, string]>> = {
  bold: ["**", "**"],
  italic: ["*", "*"],
  link: ["[", "](https://)"],
};

function prefixLines(selected: string, action: MarkdownAction): string {
  return selected
    .split("\n")
    .map((line, i) => {
      if (action === "h1") return `# ${line}`;
      if (action === "h2") return `## ${line}`;
      if (action === "bullets") return `- ${line}`;
      return `${i + 1}. ${line}`;
    })
    .join("\n");
}

export function applyMarkdown(
  text: string,
  start: number,
  end: number,
  action: MarkdownAction,
): { text: string; cursor: number } {
  const wrap = WRAP[action];
  if (wrap) {
    const [open, close] = wrap;
    const replaced = `${open}${text.slice(start, end)}${close}`;
    return {
      text: text.slice(0, start) + replaced + text.slice(end),
      cursor: start + replaced.length,
    };
  }
  const lineStart = text.lastIndexOf("\n", start - 1) + 1;
  const replaced = prefixLines(text.slice(lineStart, end), action);
  return {
    text: text.slice(0, lineStart) + replaced + text.slice(end),
    cursor: lineStart + replaced.length,
  };
}
