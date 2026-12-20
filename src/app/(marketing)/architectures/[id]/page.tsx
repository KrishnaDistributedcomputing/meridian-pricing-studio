import Link from "next/link";
import { notFound } from "next/navigation";
import { JsonLd } from "@/components/json-ld";
import { pageMeta, SITE_URL } from "@/lib/agent/site";
import { catalog, designBudget } from "@/lib/architecture/catalog";
import { componentCosts } from "@/lib/architecture/costs";
import { calculatorPath } from "@/lib/calculator-links";
import { formatMoney } from "@/lib/format";
import { Model, Share } from "./model";
import s from "../architectures.module.css";

type Props = { params: Promise<{ id: string }> };
export const dynamicParams = false;
export const generateStaticParams = () => catalog.map(({ id }) => ({ id }));

export async function generateMetadata({ params }: Props) {
  const { id } = await params;
  const entry = catalog.find(item => item.id === id);
  if (!entry) notFound();
  return pageMeta({
    path: "/architectures/" + id, title: entry.design.title + " | Azure architecture and cost example | Meridian",
    description: entry.design.purpose + " See an animated diagram, sample costs and design checks.",
  });
}

export default async function ArchitecturePage({ params }: Props) {
  const { id } = await params;
  if (!catalog.some(item => item.id === id)) notFound();
  const design = designBudget(id);
  const url = SITE_URL + "/architectures/" + id;
  const total = design.lines.reduce((sum, line) => sum + line.monthly, 0);
  const components = componentCosts(design, design.lines.map(line => ({ ...line, id: line.role, name: line.role, detail: line.basis })));
  const related = catalog.filter(entry => entry.category === design.category && entry.id !== id).slice(0, 3);
  const crumbs = [
    { name: "Meridian", path: "/" }, { name: "Architectures", path: "/architectures" },
    { name: design.title, path: "/architectures/" + id },
  ];
  return <main className={s.page}>
    <JsonLd data={{
      "@context": "https://schema.org", "@type": "WebPage", name: design.title, url,
      description: design.purpose, isPartOf: { "@id": SITE_URL + "/#website" }, citation: design.source,
      breadcrumb: {
        "@type": "BreadcrumbList",
        itemListElement: crumbs.map(({ name, path }, i) => ({ "@type": "ListItem", position: i + 1, name, item: SITE_URL + path })),
      },
    }} />
    <nav className={s.crumbs} aria-label="Breadcrumb">
      {crumbs.slice(0, -1).map(crumb => <Link key={crumb.path} href={crumb.path}>{crumb.name}</Link>)}
      <span aria-current="page">{design.title}</span>
    </nav>
    <header className={s.feature}>
      <div className={s.intro}>
        <h1>{design.title}</h1>
        <p>{design.purpose}</p>
        <div className={s.actions}>
          <Link className="btn primary" href={calculatorPath(id)} prefetch={false}>Open in calculator</Link>
          <Share key={id} url={url} />
        </div>
      </div>
      <aside className={s.budget}>
        <span>Illustrative budget · USD</span>
        <div><b>{formatMoney(total, "USD")}</b> per month</div>
        <div>{formatMoney(total * 12, "USD")} for 12 identical months</div>
      </aside>
    </header>
    <p className={s.explanation}>Select a component to see its charges. These amounts are examples. For current Azure rates, sign in to the calculator, open <b>Tags &amp; pricing</b> and select <b>Create priced sheet</b>.</p>
    <Model key={id} nodes={components} lines={design.lines} />
    <section className={s.review}>
      <h2>What should you check before deployment?</h2>
      <div>
        <div><h3>Well-Architected Framework (WAF)</h3><p>{design.waf}</p></div>
        <div><h3>Cloud Adoption Framework (CAF)</h3><p>{design.caf}</p></div>
        <div><h3>How to manage costs</h3><p>{design.lever}</p></div>
        <div><h3>Budget assumptions and exclusions</h3><p>{design.exclusions}</p></div>
      </div>
      <nav className={s.links} aria-label="Microsoft Learn sources">
        <a href={design.source}>Microsoft design guidance</a>
        <a href="https://learn.microsoft.com/en-us/azure/well-architected/cost-optimization/cost-model">WAF cost modelling</a>
        <a href="https://learn.microsoft.com/en-us/azure/cloud-adoption-framework/overview">CAF overview</a>
      </nav>
    </section>
    <section>
      <h2>Related architectures</h2>
      <nav className={s.links} aria-label="Related architectures">
        {related.map(item => <Link key={item.id} href={"/architectures/" + item.id}>{item.design.title}</Link>)}
        <Link href="/architectures">All {catalog.length} designs →</Link>
      </nav>
    </section>
  </main>;
}
