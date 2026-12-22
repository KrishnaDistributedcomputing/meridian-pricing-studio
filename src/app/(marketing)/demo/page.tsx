import { ProductDemo } from "@/components/product-demo";
import { pageMeta } from "@/lib/agent/site";

export const metadata = pageMeta({
  path: "/demo", title: "Interactive Azure cost planning demo | Meridian",
  description: "Review an Azure Pricing Calculator Excel export and compare monthly and upfront charges privately. Explore a separate retail example for VMs, AI, Fabric and virtual desktops.",
});

export default function DemoPage() {
  return <ProductDemo />;
}
