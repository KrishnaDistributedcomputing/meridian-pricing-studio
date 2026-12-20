import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { renderMarkdown, type DocHeading } from "./markdown";

/** The documents in docs/, in reading order, with how the documentation centre presents them. */
export const DOCS = [
  { slug: "architecture", file: "architecture.md", group: "Get started", blurb: "How the app fits together: layers, tenancy and how a price flows through it.", hue: "#0078d4", icon: "◇" },
  { slug: "code-map", file: "code-map.md", group: "Get started", blurb: "Every page, component and module, grouped by what it does.", hue: "#0078d4", icon: "▦" },
  { slug: "operations", file: "operations.md", group: "Get started", blurb: "Run it locally, deploy it, schedule its jobs and configure it.", hue: "#0078d4", icon: "▶" },
  { slug: "api", file: "api.md", group: "Reference", blurb: "Every API route, public and signed in, and the scheduled jobs.", hue: "#8764b8", icon: "⇄" },
  { slug: "database", file: "database.md", group: "Reference", blurb: "Postgres and PGlite, migrations and every table.", hue: "#8764b8", icon: "▤" },
  { slug: "cost-engines", file: "cost-engines.md", group: "Cost engines", blurb: "Each engine that produces a figure, and where its code lives.", hue: "#038387", icon: "∑" },
  { slug: "roi-engine", file: "roi-engine.md", group: "Cost engines", blurb: "The return-on-investment method, its defaults and formulas.", hue: "#038387", icon: "↗" },
  { slug: "ai-costs", file: "ai-costs.md", group: "Cost engines", blurb: "Token-based pricing for Azure OpenAI and the practices built in.", hue: "#038387", icon: "✦" },
] as const;

export type DocMeta = (typeof DOCS)[number];
export type Doc = DocMeta & { title: string; summary: string; html: string; headings: DocHeading[]; minutes: number };

export const DOC_GROUPS = ["Get started", "Reference", "Cost engines"] as const;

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
