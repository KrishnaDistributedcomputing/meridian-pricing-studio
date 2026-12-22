import { runbook } from "@/lib/architecture/runbooks";
import { costModels } from "@/lib/cost-models/catalog";
import { ProductDemo } from "@/components/product-demo";
import { pageMeta } from "@/lib/agent/site";

export const metadata = pageMeta({
  path: "/demo", title: "Interactive Azure cost planning demo | Meridian",
  description: "Review an Azure Pricing Calculator Excel export and compare monthly and upfront charges privately. Walk through a regional quote for any architecture, compare costs and review the bill.",
});

export default function DemoPage() {
  return <ProductDemo models={costModels.map(model=>({...model,scenario:runbook(model.id).scenario}))}/>;
}
