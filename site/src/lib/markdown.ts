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
    return `\u0000${idx}\u0000`;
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

  return out.replace(/\u0000(\d+)\u0000/g, (_, idx: string) => tokens[Number(idx)] ?? "");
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

export function renderReportMarkdown(markdown: string, ctx: LinkContext): string {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const blocks: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i] ?? "";
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    const heading = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    if (heading) {
      const level = Math.min(heading[1].length + 2, 5);
      blocks.push(`<h${level}>${renderInline(heading[2], ctx)}</h${level}>`);
      i += 1;
      continue;
    }

    if (trimmed.startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && (lines[i] ?? "").trim().startsWith(">")) {
        quoteLines.push((lines[i] ?? "").trim().replace(/^>\s?/, ""));
        i += 1;
      }
      blocks.push(`<blockquote><p>${renderInline(quoteLines.join(" "), ctx)}</p></blockquote>`);
      continue;
    }

    if (trimmed.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1] ?? "")) {
      const headers = splitTableRow(trimmed);
      const alignments = parseAlignments(lines[i + 1] ?? "");
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && (lines[i] ?? "").trim().includes("|")) {
        rows.push(splitTableRow(lines[i] ?? ""));
        i += 1;
      }
      const headHtml = headers
        .map((cell, idx) => {
          const align = alignments[idx];
          const cls = align ? ` style="text-align:${align}"` : "";
          return `<th${cls}>${renderInline(cell, ctx)}</th>`;
        })
        .join("");
      const bodyHtml = rows
        .map(
          (row) =>
            `<tr>${headers
              .map((_, idx) => {
                const align = alignments[idx];
                const cls = align ? ` style="text-align:${align}"` : "";
                return `<td${cls}>${renderInline(row[idx] ?? "", ctx)}</td>`;
              })
              .join("")}</tr>`,
        )
        .join("");
      blocks.push(
        `<div class="report-table-wrap"><table><thead><tr>${headHtml}</tr></thead><tbody>${bodyHtml}</tbody></table></div>`,
      );
      continue;
    }

    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test((lines[i] ?? "").trim())) {
        items.push((lines[i] ?? "").trim().replace(/^[-*]\s+/, ""));
        i += 1;
      }
      blocks.push(
        `<ul>${items.map((item) => `<li>${renderInline(item, ctx)}</li>`).join("")}</ul>`,
      );
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test((lines[i] ?? "").trim())) {
        items.push((lines[i] ?? "").trim().replace(/^\d+\.\s+/, ""));
        i += 1;
      }
      blocks.push(
        `<ol>${items.map((item) => `<li>${renderInline(item, ctx)}</li>`).join("")}</ol>`,
      );
      continue;
    }

    const paragraphLines: string[] = [];
    while (
      i < lines.length &&
      (lines[i] ?? "").trim() !== "" &&
      !/^(#{1,3}\s+|>\s?|[-*]\s+|\d+\.\s+)/.test((lines[i] ?? "").trim())
    ) {
      paragraphLines.push((lines[i] ?? "").trim());
      i += 1;
    }
    blocks.push(`<p>${renderInline(paragraphLines.join(" "), ctx)}</p>`);
  }

  return blocks.join("\n");
}
