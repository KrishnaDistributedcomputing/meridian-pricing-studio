import Link from "next/link";
import { MarketingShell } from "@/components/marketing-shell";
import { pageMeta, SITE_URL } from "@/lib/agent/site";
import { AgentSetup } from "./agent-setup";
import styles from "./agents.module.css";

export const metadata = pageMeta({
  path: "/agents",
  title: "Connect your agent to Meridian · Azure planning with MCP",
  description: "Copy Meridian’s public MCP server URL, test the connection and ask your agent to estimate Azure costs, explain a design and write a deployment plan.",
});

const tools = [
  ["architecture_search", "Find a reference architecture by workload or region."],
  ["architecture_get", "Read components, traffic flows and sizing assumptions."],
  ["engine_inputs", "Check the fields required by a pricing engine."],
  ["rates_lookup", "Look up public Azure meters by SKU, region and currency."],
  ["estimate_calculate", "Price an architecture, individual services, Fabric, AVD or AI."],
  ["plan_workload", "Combine an estimate, design, deployment steps and readiness checks."],
];

export default function AgentsPage() {
  return (
    <MarketingShell>
      <main className={styles.page}>
        <header className={styles.intro}>
          <div>
            <p className={styles.eyebrow}>Model Context Protocol</p>
            <h1>Connect your agent</h1>
            <p>Let your agent use Meridian to estimate Azure costs, explain an architecture and prepare a deployment plan.</p>
          </div>
          <Link href="/assistant" className={styles.link}>Ask Meridian in the portal <span aria-hidden="true">→</span></Link>
        </header>
        <AgentSetup endpoint={SITE_URL + "/mcp/public"} tools={tools.map(([name]) => name)} />
        <section className={styles.catalog} aria-labelledby="tools">
          <h2 id="tools">Public tools</h2>
          <dl>{tools.map(([name, detail]) => (
            <div key={name}>
              <dt><code>{name}</code></dt>
              <dd>{detail}</dd>
            </div>
          ))}</dl>
        </section>
        <section className={styles.next} aria-labelledby="baseline">
          <div>
            <h2 id="baseline">From a draft to a customer estimate</h2>
            <p>Check missing rates, licences and provider fees. Build the price sheet in the{" "}
              <a href="https://azure.microsoft.com/en-us/pricing/calculator/">Azure Pricing Calculator</a>,
              then upload its Excel export to keep a versioned baseline.</p>
          </div>
          <Link className={styles.link} href="/estimates">Calculator estimates <span aria-hidden="true">→</span></Link>
        </section>
        <details className={styles.private}>
          <summary>Administrator setup for private workspaces</summary>
          <p>The separate <code>{SITE_URL}/mcp</code> endpoint requires private planning storage,
            delegated OAuth and an approved workspace binding. A signed-in person reviews private saves in Meridian.
            Configuration is managed by your administrator.</p>
          <a href="https://github.com/KrishnaDistributedcomputing/meridian-pricing-studio/blob/main/docs/meridian-planning.md">Private setup guide on GitHub</a>
        </details>
      </main>
    </MarketingShell>
  );
}
