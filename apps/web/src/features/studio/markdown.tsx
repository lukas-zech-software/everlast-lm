import type { ReactElement, ReactNode } from "react";

/**
 * The validated Markdown subset of model output (headings, bullet/numbered lists, quotes, paragraphs) as React
 * text nodes; model output never reaches the DOM as HTML (FR-ST-10, FR-ST-12, NFR-SEC-01).
 */

type Block =
  | { kind: "heading"; level: 1 | 2 | 3; text: string }
  | { kind: "list"; ordered: boolean; items: string[] }
  | { kind: "quote"; text: string }
  | { kind: "paragraph"; text: string };

const HEADING_RE = /^(#{1,3})\s+(.*)$/;
const BULLET_RE = /^\s*[-*]\s+(.*)$/;
const NUMBERED_RE = /^\s*\d+[.)]\s+(.*)$/;
const HEADING_TAGS = { 1: "h3", 2: "h4", 3: "h5" } as const;

function listItem(line: string): { ordered: boolean; text: string } | null {
  const bullet = BULLET_RE.exec(line);
  if (bullet) return { ordered: false, text: bullet[1] ?? "" };
  const numbered = NUMBERED_RE.exec(line);
  return numbered ? { ordered: true, text: numbered[1] ?? "" } : null;
}

/** Appends one non-empty line to the block list, merging list items, quotes and paragraphs. */
function addLine(blocks: Block[], line: string): void {
  const last = blocks.at(-1);
  const heading = HEADING_RE.exec(line);
  if (heading) {
    const level = (heading[1] ?? "#").length as 1 | 2 | 3;
    blocks.push({ kind: "heading", level, text: heading[2] ?? "" });
    return;
  }
  const item = listItem(line);
  if (item) {
    if (last?.kind === "list" && last.ordered === item.ordered) last.items.push(item.text);
    else blocks.push({ kind: "list", ordered: item.ordered, items: [item.text] });
    return;
  }
  if (line.startsWith(">")) {
    const text = line.replace(/^>\s?/, "");
    if (last?.kind === "quote") last.text += `\n${text}`;
    else blocks.push({ kind: "quote", text });
    return;
  }
  if (last?.kind === "paragraph") last.text += `\n${line}`;
  else blocks.push({ kind: "paragraph", text: line });
}

function parseBlocks(markdown: string): Block[] {
  const blocks: Block[] = [];
  for (const raw of markdown.split("\n")) {
    const line = raw.trimEnd();
    if (line.trim() !== "") addLine(blocks, line);
  }
  return blocks;
}

/** `inline` renders the text of one block or list item (citation markers). */
export function Markdown({
  content,
  inline,
}: {
  content: string;
  inline: (text: string) => ReactNode;
}): ReactElement {
  return (
    <>
      {parseBlocks(content).map((block, i) => {
        switch (block.kind) {
          case "heading": {
            const H = HEADING_TAGS[block.level];
            return <H key={i}>{block.text}</H>;
          }
          case "list": {
            const L = block.ordered ? "ol" : "ul";
            return (
              <L key={i}>
                {block.items.map((item, j) => (
                  <li key={j}>{inline(item)}</li>
                ))}
              </L>
            );
          }
          case "quote":
            return <blockquote key={i}>{inline(block.text)}</blockquote>;
          case "paragraph":
            return <p key={i}>{inline(block.text)}</p>;
        }
      })}
    </>
  );
}
