import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { pageMeta } from "@/lib/agent/site";
import { DOCS, loadDoc } from "@/lib/docs";

export const dynamic = "force-static";
export const dynamicParams = false;

export function generateStaticParams() {
  return DOCS.map((doc) => ({ slug: doc.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const doc = await loadDoc((await params).slug);
  return doc ? pageMeta({ path: `/docs/${doc.slug}`, title: `${doc.title} — Meridian docs`, description: doc.summary || doc.blurb }) : {};
}

export default async function DocPage({ params }: { params: Promise<{ slug: string }> }) {
  const doc = await loadDoc((await params).slug);
  if (!doc) notFound();
  const at = DOCS.findIndex((item) => item.slug === doc.slug);
  const previous = at > 0 ? await loadDoc(DOCS[at - 1].slug) : null;
  const next = at < DOCS.length - 1 ? await loadDoc(DOCS[at + 1].slug) : null;
  const sections = doc.headings.filter((heading) => heading.level <= 3);
  return (
    <div className="doc-layout">
      <article className="doc-article" style={{ ["--hue" as string]: doc.hue }}>
        <nav className="doc-crumbs" aria-label="Breadcrumb">
          <Link href="/docs">Documentation</Link> <span aria-hidden="true">/</span> <span>{doc.group}</span>
        </nav>
        <header className="doc-head">
          <span className="docs-card-icon" aria-hidden="true">{doc.icon}</span>
          <div>
            <h1>{doc.title}</h1>
            <p className="doc-meta">
              {doc.minutes} min read · {sections.filter((heading) => heading.level === 2).length} sections ·{" "}
              <a href={`https://github.com/KrishnaDistributedcomputing/meridian-pricing-studio/blob/main/docs/${doc.file}`} target="_blank" rel="noreferrer">View source</a>
            </p>
          </div>
        </header>
        <div className="doc-body" dangerouslySetInnerHTML={{ __html: doc.html }} />
        <nav className="doc-pager" aria-label="Previous and next">
          {previous ? (
            <Link href={`/docs/${previous.slug}`} className="doc-pager-link">
              <span className="muted small">← Previous</span>
              <b>{previous.title}</b>
            </Link>
          ) : <span />}
          {next ? (
            <Link href={`/docs/${next.slug}`} className="doc-pager-link doc-pager-next">
              <span className="muted small">Next →</span>
              <b>{next.title}</b>
            </Link>
          ) : <span />}
        </nav>
      </article>
      {sections.length > 1 ? (
        <aside className="doc-toc" aria-label="On this page">
          <span className="docs-nav-label">On this page</span>
          {sections.map((heading) => (
            <a key={heading.id} href={`#${heading.id}`} className={heading.level === 3 ? "sub" : undefined}>{heading.text}</a>
          ))}
        </aside>
      ) : null}
    </div>
  );
}
