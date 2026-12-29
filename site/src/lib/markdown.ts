function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function escapeAttr(value: string): string {
  return escapeHtml(value);
}

interface LinkContext {
  repoUrl: string;
  commitSha: string;
  baseDir: string;
}

function resolveMarkdownHref(rawHref: string, ctx: LinkContext): string {
  const href = rawHref.trim();
  if (/^https?:\/\//i.test(href) || href.startsWith("mailto:") || href.startsWith("#")) {
    return href;
  }
  const clean = href.replace(/^\.\//, "");
  const parts = `${ctx.baseDir}/${clean}`.split("/").filter(Boolean);
  const resolved: string[] = [];
  for (const part of parts) {
    if (part === "..") {
      resolved.pop();
    } else if (part !== ".") {
      resolved.push(part);
    }
  }
  return `${ctx.repoUrl}/blob/${ctx.commitSha}/${resolved.join("/")}`;
}

function renderInline(text: string, ctx: LinkContext): string {
  const tokens: string[] = [];
  const stash = (html: string): string => {
    const idx = tokens.push(html) - 1;
    return `@@MD_TOKEN_${idx}@@`;
  };

  let out = text.replace(/`([^`]+)`/g, (_, code: string) =>
    stash(`<code>${escapeHtml(code)}</code>`),
  );

  out = out.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label: string, rawHref: string) => {
    const href = resolveMarkdownHref(rawHref, ctx);
    const external = /^https?:\/\//i.test(href);
    const attrs = external ? ' target="_blank" rel="noopener noreferrer"' : "";
    return stash(`<a href="${escapeAttr(href)}"${attrs}>${escapeHtml(label)}</a>`);
  });

  out = escapeHtml(out);
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/\*([^*]+)\*/g, "<em>$1</em>");

  return out.replace(/@@MD_TOKEN_(\d+)@@/g, (_, idx: string) => tokens[Number(idx)] ?? "");
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  const cells = splitTableRow(line);
  return cells.length > 0 && cells.every((cell) => /^:?-{2,}:?$/.test(cell));
}

function parseAlignments(separatorLine: string): Array<"left" | "center" | "right" | null> {
  return splitTableRow(separatorLine).map((cell) => {
    const left = cell.startsWith(":");
    const right = cell.endsWith(":");
    if (left && right) return "center";
    if (right) return "right";
    if (left) return "left";
    return null;
  });
}

function alignAttr(align: "left" | "center" | "right" | null | undefined): string {
  return align ? ` style="text-align:${align}"` : "";
}

function consumeQuote(
  lines: string[],
  start: number,
  ctx: LinkContext,
): { html: string; next: number } {
  const quoteLines: string[] = [];
  let i = start;
  while (i < lines.length && (lines[i] ?? "").trim().startsWith(">")) {
    quoteLines.push((lines[i] ?? "").trim().replace(/^>\s?/, ""));
    i += 1;
  }
  return {
    html: `<blockquote><p>${renderInline(quoteLines.join(" "), ctx)}</p></blockquote>`,
    next: i,
  };
}

function consumeTable(
  lines: string[],
  start: number,
  ctx: LinkContext,
): { html: string; next: number } {
  const headers = splitTableRow(lines[start] ?? "");
  const alignments = parseAlignments(lines[start + 1] ?? "");
  let i = start + 2;
  const rows: string[][] = [];
  while (i < lines.length && (lines[i] ?? "").trim().includes("|")) {
    rows.push(splitTableRow(lines[i] ?? ""));
    i += 1;
  }
  const headHtml = headers
    .map((cell, idx) => `<th${alignAttr(alignments[idx])}>${renderInline(cell, ctx)}</th>`)
    .join("");
  const bodyHtml = rows
    .map((row) => {
      const cells = headers
        .map(
          (_, idx) => `<td${alignAttr(alignments[idx])}>${renderInline(row[idx] ?? "", ctx)}</td>`,
        )
        .join("");
      return `<tr>${cells}</tr>`;
    })
    .join("");
  return {
    html: `<div class="report-table-wrap"><table><thead><tr>${headHtml}</tr></thead><tbody>${bodyHtml}</tbody></table></div>`,
    next: i,
  };
}

function consumeList(
  lines: string[],
  start: number,
  tag: "ul" | "ol",
  pattern: RegExp,
  ctx: LinkContext,
): { html: string; next: number } {
  const items: string[] = [];
  let i = start;
  while (i < lines.length && pattern.test((lines[i] ?? "").trim())) {
    items.push((lines[i] ?? "").trim().replace(pattern, ""));
    i += 1;
  }
  const inner = items.map((item) => `<li>${renderInline(item, ctx)}</li>`).join("");
  return { html: `<${tag}>${inner}</${tag}>`, next: i };
}

function isHtmlCommentLine(trimmed: string): boolean {
  return trimmed.startsWith("<!--") && trimmed.endsWith("-->");
}

function consumeParagraph(
  lines: string[],
  start: number,
  ctx: LinkContext,
): { html: string; next: number } {
  const blockStart = /^(#{1,3}\s+|>\s?|[-*]\s+|\d+\.\s+|---+$)/;
  const parts: string[] = [];
  let i = start;
  while (i < lines.length) {
    const raw = lines[i] ?? "";
    const current = raw.trim();
    if (!current || blockStart.test(current) || isHtmlCommentLine(current)) break;
    const hardBreak = / {2,}$/.test(raw);
    parts.push(`${renderInline(current, ctx)}${hardBreak ? "<br />" : " "}`);
    i += 1;
  }
  return { html: `<p>${parts.join("").trim()}</p>`, next: i };
}

function consumeBlock(
  lines: string[],
  index: number,
  ctx: LinkContext,
): { html: string; next: number } {
  const trimmed = (lines[index] ?? "").trim();
  if (isHtmlCommentLine(trimmed)) return { html: "", next: index + 1 };
  if (/^---+$/.test(trimmed)) return { html: "<hr />", next: index + 1 };
  const heading = /^(#{1,3})\s+(.+)$/.exec(trimmed);
  if (heading) {
    const level = Math.min(heading[1].length + 2, 5);
    return { html: `<h${level}>${renderInline(heading[2], ctx)}</h${level}>`, next: index + 1 };
  }
  if (trimmed.startsWith(">")) return consumeQuote(lines, index, ctx);
  if (
    trimmed.includes("|") &&
    index + 1 < lines.length &&
    isTableSeparator(lines[index + 1] ?? "")
  ) {
    return consumeTable(lines, index, ctx);
  }
  if (/^[-*]\s+/.test(trimmed)) return consumeList(lines, index, "ul", /^[-*]\s+/, ctx);
  if (/^\d+\.\s+/.test(trimmed)) return consumeList(lines, index, "ol", /^\d+\.\s+/, ctx);
  return consumeParagraph(lines, index, ctx);
}

export function renderReportMarkdown(markdown: string, ctx: LinkContext): string {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const blocks: string[] = [];
  let i = 0;
  while (i < lines.length) {
    if (!(lines[i] ?? "").trim()) {
      i += 1;
      continue;
    }
    const block = consumeBlock(lines, i, ctx);
    if (block.html) blocks.push(block.html);
    i = block.next;
  }
  return blocks.join("\n");
}
