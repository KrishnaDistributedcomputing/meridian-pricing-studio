import { AvdArchitecture } from "@/components/avd-architecture";
import Link from "next/link";
import { AvdCosting } from "@/components/avd-costing";
import { pageMeta } from "@/lib/agent/site";

export const metadata = pageMeta({
  path: "/avd", title: "Azure Virtual Desktop costing and 3D architecture | Meridian",
  description: "Price Azure Virtual Desktop for employees and external customers by Azure region, in CAD. Trace identity, networking and FSLogix. Review security, audit logs, governance and failover costs.",
});

export default async function AvdPage({ searchParams }: { searchParams: Promise<{ region?: string | string[] }> }) {
  const { region } = await searchParams;
  return <main>
    <nav className="costing-links" aria-label="Breadcrumb"><Link href="/">Meridian</Link> / <Link href="/architectures/avd">AVD architecture</Link> / Costing</nav>
    <AvdCosting initialRegion={Array.isArray(region) ? "" : region}><AvdArchitecture /></AvdCosting>
    <nav className="costing-links" aria-label="AVD resources"><Link href="/feedback?product=avd">Give feedback on AVD costing →</Link></nav>
  </main>;
}
