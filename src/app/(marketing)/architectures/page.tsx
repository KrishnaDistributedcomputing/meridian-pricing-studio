import Link from "next/link";
import { JsonLd } from "@/components/json-ld";
import { pageMeta, SITE_URL } from "@/lib/agent/site";
import { catalog, designBudget } from "@/lib/architecture/catalog";
import { costModels } from "@/lib/cost-models/catalog";
import { Library } from "./library";
import s from "./architectures.module.css";

const title = "Azure architecture library";
const description = `Explore ${catalog.length} Azure architectures with animated diagrams, Azure retail prices, service quantities and design checks based on Microsoft’s Well-Architected and Cloud Adoption frameworks.`;
export const metadata = pageMeta({ path: "/architectures", title: title + " and cost examples | Meridian", description });

export default function ArchitecturesPage() {
  const entries = catalog.map(({ id, category, design, name }) => {
    const { lines } = designBudget(id);
    return {
      id, category, title: design.title, purpose: design.purpose,
      icons: design.nodes.map(node => node[1]),
      monthly: lines.reduce((sum, line) => sum + line.monthly, 0),
      search: [id, name, design.title, design.purpose, ...lines.flatMap(line =>
        [line.role, line.component, line.region, line.service, line.basis])].join(" ").toLowerCase(),
    };
  });
  return <main className={s.page}>
    <JsonLd data={{
      "@context": "https://schema.org", "@type": "CollectionPage", url: SITE_URL + "/architectures",
      name: title, description, isPartOf: { "@id": SITE_URL + "/#website" },
      mainEntity: {
        "@type": "ItemList", numberOfItems: entries.length,
        itemListElement: entries.map((entry, i) => ({
          "@type": "ListItem", position: i + 1, name: entry.title, url: SITE_URL + "/architectures/" + entry.id,
        })),
      },
    }} />
    <nav className={s.crumbs} aria-label="Breadcrumb"><Link href="/">Meridian</Link><span>Architectures</span></nav>
    <header className={s.intro}>
      <h1>{title}</h1>
      <p>Explore {entries.length} designs. Follow the animated connections, see what each service contributes to the budget and review Microsoft’s guidance before you size your workload.</p>
    </header>
    <Library entries={entries} order={costModels.map(({ id }) => ({ id }))} />
  </main>;
}
