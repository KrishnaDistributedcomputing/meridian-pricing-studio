import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { renderMarkdown, type DocHeading } from "./markdown";
import { DOCS } from "./docs-index";

export { DOCS };
export type DocMeta = (typeof DOCS)[number];
export type Doc = DocMeta & { title: string; summary: string; html: string; headings: DocHeading[]; minutes: number };

export const DOC_GROUPS = ["Get started", "Reference", "Cost engines", "Developer guides"] as const;

/** What each group is, shown on the documentation home. */
export const GROUP_NOTES: Record<(typeof DOC_GROUPS)[number], string> = {
  "Get started": "Read these first.",
  Reference: "Quick tables to look things up.",
  "Cost engines": "How every figure is worked out.",
  "Developer guides": "In-depth guides drafted by Google Gemini from the source code and spot-checked against it. If the code and a guide disagree, the code is right.",
};

export async function loadDoc(slug: string): Promise<Doc | null> {
  const meta = DOCS.find((doc) => doc.slug === slug);
  if (!meta) return null;
  const source = await readFile(path.join(process.cwd(), "docs", meta.file), "utf8");
  const rendered = renderMarkdown(source);
  const words = source.split(/\s+/).length;
  return { ...meta, ...rendered, title: rendered.title || meta.slug, minutes: Math.max(1, Math.round(words / 200)) };
}

export async function loadAllDocs(): Promise<Doc[]> {
  return (await Promise.all(DOCS.map((doc) => loadDoc(doc.slug)))).filter((doc): doc is Doc => doc != null);
}
