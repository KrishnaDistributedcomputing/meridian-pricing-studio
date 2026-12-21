import { ProductDemo } from "@/components/product-demo";
import { pageMeta } from "@/lib/agent/site";

export const metadata = pageMeta({
  path: "/demo", title: "Interactive Azure cost planning demo | Meridian",
  description: "Try a support centre estimate with sample rates. Explore the architecture, size VMs, price AI, Fabric and virtual desktops, test a zone outage and share a practice budget.",
});

export default function DemoPage() {
  return <ProductDemo />;
}
