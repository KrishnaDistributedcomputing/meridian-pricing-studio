import Link from "next/link";
import { notFound } from "next/navigation";
import { JsonLd } from "@/components/json-ld";
import { pageMeta, SITE_URL } from "@/lib/agent/site";
import { catalog } from "@/lib/architecture/catalog";
import { publicDesign } from "@/lib/architecture/public-design";
import { networkPlans } from "@/lib/architecture/network";
import { flowProfiles } from "@/lib/architecture/flow-profile";
import { runbook } from "@/lib/architecture/runbooks";
import { OperatingGuide } from "@/components/operating-guide";
import { componentCosts } from "@/lib/architecture/costs";
import { costModels } from "@/lib/cost-models/catalog";
import { workloadReview } from "@/lib/cost-models/review";
import { BATCH_SIZE } from "@/lib/cost-models/types";
import { ServerlessGuide } from "@/components/serverless-guide";
import { Model } from "./model";
import s from "../architectures.module.css";

type Props = { params: Promise<{ id: string }> };
export const dynamicParams = false;
export const generateStaticParams = () => costModels.map(({ id }) => ({ id }));

export async function generateMetadata({ params }: Props) {
  const { id } = await params;
  const entry = costModels.find(item => item.id === id);
  if (!entry) notFound();
  return pageMeta({
    path: "/architectures/" + id, title: entry.title + " | Azure architecture and cost example | Meridian",
    description: entry.purpose + " Explore live prices, security boundaries, audit queries, governance and recovery exercises.",
  });
}

export default async function ArchitecturePage({ params }: Props) {
  const { id } = await params;
  const model = costModels.find(item=>item.id===id);
  if (!model) notFound();
  const {design,route}=publicDesign(model);
  const book=runbook(id);
  const url = SITE_URL + "/architectures/" + id;
  const index = costModels.findIndex(model => model.id === id);
  const review = workloadReview(id);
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
    {id === "avd" && <Link className="btn primary" style={{ marginBottom: 18 }} href="/avd">Explore 3D AVD costing for two host pools →</Link>}
    <Model key={id} profileData={flowProfiles[id]} network={networkPlans[id]} nodes={components} lines={design.lines} model={model} route={route} book={book} batch={Math.floor(index / BATCH_SIZE)} url={url} />
    <OperatingGuide review={review} book={book} owner={design.owner} center={design.costCenter} environment={design.environment} />
    {id === "serverless-api" && <ServerlessGuide />}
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
        <Link href="/architectures">All {costModels.length} designs →</Link>
      </nav>
    </section>
  </main>;
}
