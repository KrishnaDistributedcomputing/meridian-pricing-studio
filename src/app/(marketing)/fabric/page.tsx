import Link from "next/link";
import { FabricCalculator } from "@/components/fabric-calculator";
import { FabricGuide } from "@/components/fabric-guide";
import s from "@/components/fabric.module.css";
import { pageMeta } from "@/lib/agent/site";

export const metadata = pageMeta({
  path: "/fabric", title: "Microsoft Fabric architecture and cost calculator | Meridian",
  description: "Trace data from ingestion to Power BI. Compare Fabric F capacity, reservations, OneLake tiers, disaster recovery, Spark autoscale and Power BI licenses using regional Azure prices.",
});

export default function FabricPage() {
  return <main className={s.page}>
    <nav aria-label="Breadcrumb" className={s.crumbs}><Link href="/">Meridian</Link><Link href="/architectures">Architectures</Link>Microsoft Fabric</nav>
    <h1>Microsoft Fabric costing</h1>
    <p className={s.intro}>Follow a sales order from ingestion to a Power BI report. Choose a starting workload, then adjust capacity, storage and access to see what drives the monthly bill.</p>
    <nav className={s.actions} aria-label="Fabric architecture sections">
      <a href="#budget">Cost breakdown</a>
      <a href="#fabric-practices">Networking and monitoring</a>
      <a href="#fabric-recovery">HA and DR</a>
      <a href="#fabric-operations">Security paths</a>
      <a href="#fabric-audit">Auditing</a>
      <a href="#fabric-governance">Governance</a>
      <a href="#fabric-guide">Deployment guide</a>
    </nav>
    <FabricCalculator />
    <FabricGuide />
    <nav className={s.actions} aria-label="Fabric resources">
      <a href="https://learn.microsoft.com/en-us/fabric/enterprise/azure-billing">Azure billing meters</a>
      <a href="https://learn.microsoft.com/en-us/azure/cost-management-billing/reservations/fabric-capacity">Reservation terms</a>
      <a href="https://learn.microsoft.com/en-us/fabric/admin/region-availability">Region availability</a>
      <Link href="/feedback?product=fabric">Give feedback on Fabric →</Link>
    </nav>
  </main>;
}
