import Link from "next/link";
import { AvdCosting } from "@/components/avd-costing";
import { pageMeta } from "@/lib/agent/site";

export const metadata = pageMeta({
  path: "/avd", title: "Azure Virtual Desktop costing and 3D architecture | Meridian",
  description: "Price Azure Virtual Desktop for employees and external customers in Canada Central. Compare pooled host capacity, profiles, user licensing, purchasing terms and operating costs.",
});

export default function AvdPage() {
  return <main>
    <nav className="costing-links" aria-label="Breadcrumb"><Link href="/">Meridian</Link> / <Link href="/architectures/avd">AVD architecture</Link> / Costing</nav>
    <AvdCosting />
    <nav className="costing-links" aria-label="AVD resources"><Link href="/feedback?product=avd">Give feedback on AVD costing →</Link></nav>
  </main>;
}
