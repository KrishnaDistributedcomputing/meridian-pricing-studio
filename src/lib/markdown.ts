/**
 * A small Markdown renderer for the documentation in docs/: headings, paragraphs, lists, tables, code blocks,
 * links, bold, italics and inline code. The documents are part of the repository, but text is still escaped
 * before formatting, so nothing in a document becomes markup it did not ask for.
 */

export type DocHeading = { id: string; text: string; level: number };

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/`/g, "")
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .slice(0, 80);
}

/** Links to other documents (`roi-engine.md`) point at their page in the app; outside links open in a new tab. */
function href(target: string, base: string): { url: string; external: boolean } {
  if (/^https?:\/\//.test(target)) return { url: target, external: true };
  const doc = target.match(/^([A-Za-z0-9-]+)\.md(#[a-z0-9-]+)?$/);
  if (doc) return doc[1].toUpperCase() === "README" ? { url: `${base}${doc[2] ?? ""}`, external: false } : { url: `${base}/${doc[1].toLowerCase()}${doc[2] ?? ""}`, external: false };
  if (target === "README.md") return { url: base, external: false };
  if (target.startsWith("/") || target.startsWith("#")) return { url: target, external: false };
  return { url: `https://github.com/KrishnaDistributedcomputing/meridian-pricing-studio/blob/main/docs/${target}`, external: true };
}

export function inline(text: string, base = "/docs"): string {
  const codes: string[] = [];
  let out = escape(text).replace(/`([^`]+)`/g, (_, code: string) => {
    codes.push(`<code>${code}</code>`);
    return `\u0000${codes.length - 1}\u0000`;
  });
  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label: string, target: string) => {
    const link = href(target.replace(/&amp;/g, "&"), base);
    return `<a href="${escape(link.url)}"${link.external ? ' target="_blank" rel="noreferrer"' : ""}>${label}</a>`;
  });
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>");
  return out.replace(/\u0000(\d+)\u0000/g, (_, index: string) => codes[Number(index)]);
}

const cells = (row: string) => row.trim().replace(/^\||\|$/g, "").split("|").map((cell) => cell.trim());

export function renderMarkdown(source: string, base = "/docs"): { html: string; title: string; headings: DocHeading[]; summary: string } {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const html: string[] = [];
  const headings: DocHeading[] = [];
  let title = "";
  let summary = "";
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (!line.trim()) {
      index += 1;
      continue;
    }
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      html.push("<hr />");
      index += 1;
      continue;
    }
    const fence = line.match(/^```(\w*)/);
    if (fence) {
      const body: string[] = [];
      index += 1;
      while (index < lines.length && !lines[index].startsWith("```")) body.push(lines[index++]);
      index += 1;
      html.push(`<pre class="doc-code"${fence[1] ? ` data-lang="${escape(fence[1])}"` : ""}><code>${escape(body.join("\n"))}</code></pre>`);
      continue;
    }
    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    if (heading) {
      const level = heading[1].length;
      const text = heading[2].trim();
      if (level === 1 && !title) {
        title = text;
      } else {
        const id = slugify(text);
        headings.push({ id, text: text.replace(/`/g, ""), level });
        html.push(`<h${level} id="${id}"><a class="doc-anchor" href="#${id}" aria-hidden="true">#</a>${inline(text, base)}</h${level}>`);
      }
      index += 1;
      continue;
    }
    if (line.trim().startsWith("|") && lines[index + 1]?.match(/^\s*\|?\s*:?-{3,}/)) {
      const head = cells(line);
      index += 2;
      const rows: string[][] = [];
      while (index < lines.length && lines[index].trim().startsWith("|")) rows.push(cells(lines[index++]));
      html.push(
        `<div class="doc-table"><table><thead><tr>${head.map((cell) => `<th>${inline(cell, base)}</th>`).join("")}</tr></thead><tbody>${rows
          .map((row) => `<tr>${row.map((cell) => `<td>${inline(cell, base)}</td>`).join("")}</tr>`)
          .join("")}</tbody></table></div>`,
      );
      continue;
    }
    const listItem = /^\s*([-*]|\d+\.)\s+/;
    if (listItem.test(line)) {
      const items: { indent: number; ordered: boolean; text: string }[] = [];
      while (index < lines.length && (listItem.test(lines[index]) || (/^\s{2,}\S/.test(lines[index]) && items.length))) {
        const current = lines[index];
        if (listItem.test(current)) items.push({ indent: current.match(/^\s*/)![0].length, ordered: /^\s*\d+\./.test(current), text: current.replace(listItem, "") });
        else items[items.length - 1].text += ` ${current.trim()}`;
        index += 1;
      }
      html.push(renderList(items, 0, base).html);
      continue;
    }
    const paragraph: string[] = [];
    while (index < lines.length && lines[index].trim() && !/^(#{1,4}\s|```|\s*\||\s*([-*]|\d+\.)\s|\s*-{3,}\s*$)/.test(lines[index])) paragraph.push(lines[index++].trim());
    if (!paragraph.length) {
      paragraph.push(lines[index++].trim());
    }
    const text = paragraph.join(" ");
    if (!summary && title) summary = text.replace(/[`*]|\[([^\]]+)\]\([^)]+\)/g, "$1");
    html.push(`<p>${inline(text, base)}</p>`);
  }
  return { html: html.join("\n"), title, headings, summary };
}

/** Nested lists: an item indented further than the one before it starts a sub-list inside that item. */
function renderList(items: { indent: number; ordered: boolean; text: string }[], from: number, base: string): { html: string; next: number } {
  const indent = items[from].indent;
  const tag = items[from].ordered ? "ol" : "ul";
  const parts: string[] = [];
  let index = from;
  while (index < items.length && items[index].indent >= indent) {
    if (items[index].indent > indent) {
      const nested = renderList(items, index, base);
      parts[parts.length - 1] = parts[parts.length - 1].replace(/<\/li>$/, `${nested.html}</li>`);
      index = nested.next;
      continue;
    }
    parts.push(`<li>${inline(items[index].text, base)}</li>`);
    index += 1;
  }
  return { html: `<${tag}>${parts.join("")}</${tag}>`, next: index };
}
