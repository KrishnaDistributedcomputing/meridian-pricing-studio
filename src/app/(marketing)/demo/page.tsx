import { ProductDemo } from "@/components/product-demo";
import { pageMeta } from "@/lib/agent/site";

export const metadata = pageMeta({
  path: "/demo", title: "Interactive Azure cost planning demo | Meridian",
  description: "Build a support centre estimate with Azure retail prices or an Azure Pricing Calculator export. Explore the architecture, size VMs, price AI, Fabric and virtual desktops, test a zone outage and share the scenario.",
});

export default function DemoPage() {
  return <ProductDemo />;
}
