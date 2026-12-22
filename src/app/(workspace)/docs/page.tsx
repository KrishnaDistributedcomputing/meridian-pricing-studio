import type { Metadata } from "next";
import Link from "next/link";
import { pageMeta } from "@/lib/agent/site";
import { DOC_GROUPS, GROUP_NOTES, loadAllDocs } from "@/lib/docs";

export const dynamic = "force-static";

export const metadata: Metadata = pageMeta({
  path: "/docs",
  title: "Documentation — Meridian",
  description: "How Meridian is built and how it works out every figure: architecture, code map, API, database, operations and the cost engines.",
});

const PATH = [
  { step: "Understand it", slug: "overview", note: "A few minutes on how the pieces fit." },
  { step: "Review an estimate", slug: "cost-modeling", note: "Connect costs to an architecture and compare prices before saving." },
  { step: "Run it", slug: "operations", note: "Local setup, deploys and configuration." },
];

export default async function DocsHome() {
  const docs = await loadAllDocs();
  const bySlug = new Map<string, (typeof docs)[number]>(docs.map((doc) => [doc.slug, doc]));
  return (
    <article className="docs-home">
      <header className="docs-hero">
        <span className="kicker">Documentation</span>
        <h1>Everything about how Meridian works</h1>
        <p>Learn how Meridian calculates Azure costs, explore the code or <Link href="/docs/cost-modeling#refresh-azure-pricing">compare workbook versions and update eligible quotes</Link>.</p>
        <div className="docs-hero-stats">
          <span><b>{docs.length}</b> guides</span>
          <span><b>{docs.reduce((sum, doc) => sum + doc.minutes, 0)}</b> minutes to read them all</span>
          <span><b>{docs.reduce((sum, doc) => sum + doc.headings.filter((heading) => heading.level === 2).length, 0)}</b> sections</span>
        </div>
      </header>

      <section aria-labelledby="docs-start" className="docs-start">
        <h2 id="docs-start">New here? Start with these three</h2>
        <ol className="docs-path">
          {PATH.map((item, index) => {
            const doc = bySlug.get(item.slug);
            return (
              <li key={item.slug}>
                <Link href={`/docs/${item.slug}`}>
                  <span className="docs-path-num">{index + 1}</span>
                  <span className="docs-path-step">{item.step}</span>
                  <b>{doc?.title}</b>
                  <span className="muted small">{item.note}</span>
                </Link>
              </li>
            );
          })}
        </ol>
      </section>

      {DOC_GROUPS.map((group) => (
        <section key={group} aria-labelledby={`docs-${group.toLowerCase().replace(/\s+/g, "-")}`} className="docs-group">
          <h2 id={`docs-${group.toLowerCase().replace(/\s+/g, "-")}`}>{group}</h2>
          <p className="muted small docs-group-note">{GROUP_NOTES[group]}</p>
          <div className="docs-cards">
            {docs
              .filter((doc) => doc.group === group)
              .map((doc) => (
                <Link key={doc.slug} href={`/docs/${doc.slug}`} className="docs-card" style={{ ["--hue" as string]: doc.hue }}>
                  <span className="docs-card-icon" aria-hidden="true">{doc.icon}</span>
                  <b>{doc.title}</b>
                  <span>{doc.blurb}</span>
                  <span className="docs-card-meta">{doc.minutes} min read · {doc.headings.filter((heading) => heading.level === 2).length} sections</span>
                </Link>
              ))}
          </div>
        </section>
      ))}

      <p className="docs-source muted small">
        These pages are built from the <code>docs/</code> folder in the{" "}
        <a href="https://github.com/KrishnaDistributedcomputing/meridian-pricing-studio/tree/main/docs" target="_blank" rel="noreferrer">source repository</a>, so they change with the code.
      </p>
    </article>
  );
}
