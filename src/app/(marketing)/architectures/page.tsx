import { JsonLd } from "@/components/json-ld";
import { pageMeta, SITE_URL } from "@/lib/agent/site";
import { updates } from "@/lib/architecture/reference";
import { publicDesign } from "@/lib/architecture/public-design";
import { startingModel } from "@/lib/cost-models/types";
import { costModels } from "@/lib/cost-models/catalog";
import { Library } from "./library";
import s from "./architectures.module.css";

const title = "Azure architecture library";
const description = `Explore ${costModels.length} Azure architectures with animated diagrams, Azure retail prices, service quantities and design checks based on Microsoft’s Well-Architected and Cloud Adoption frameworks.`;
export const metadata = pageMeta({ path: "/architectures", title: title + " and cost examples | Meridian", description });

export default function ArchitecturesPage() {
  const entries = costModels.map(model => {
    const { design }=publicDesign(model);
    const { id,category,lines }=design;
    const name=model.title;
    return {
      id, category, title: design.title, purpose: design.purpose, pattern: updates[id].title,
      icons: design.nodes.map(node => node[1]),
      monthly: lines.reduce((sum, line) => sum + line.monthly, 0),
      search: [id, name, updates[id].title, updates[id].change, design.title, design.purpose, ...lines.flatMap(line =>
        [line.role, line.component, line.region, line.service, line.basis])].join(" ").toLowerCase(),
    };
  }).sort((a,b)=>a.title.localeCompare(b.title,"en"));
  return <main className={s.libraryPage}>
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
    <Library entries={entries} order={costModels.map(startingModel)} />
  </main>;
}
