import Link from "next/link";
import { MarketingShell } from "@/components/marketing-shell";
import { pageMeta, SITE_URL } from "@/lib/agent/site";
import { AgentSetup } from "./agent-setup";
import release from "./release.module.css";
import styles from "./agents.module.css";

const downloads = "https://github.com/KrishnaDistributedcomputing/meridian-pricing-studio/releases";
const installer = downloads + "/download/visual-studio-v1.1.0/Meridian-VisualStudio-1.1.0.zip";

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
        <nav aria-label="Agent shortcuts" className={release.nav}>
          <a href="#examples">Run an example</a>
          <a href="#visual-studio">Visual Studio extension</a>
          <a href="#tools">Public tools</a>
        </nav>
        <AgentSetup endpoint={SITE_URL + "/mcp/public"} tools={tools.map(([name]) => name)} />
        <section className={release.panel} id="visual-studio" aria-labelledby="vs-title">
          <div>
            <p className={release.platform}>Windows x64 · Visual Studio 2022 (17.14) and 2026</p>
            <h2 id="vs-title">Meridian Azure Planner for Visual Studio</h2>
            <p>Explore a design, check each cost and copy the deployment plan into your review. The extension sends only public planning inputs. It leaves your solution and Azure resources unchanged.</p>
            <ol>
              <li>Verify the ZIP checksum, extract the files and close Visual Studio.</li>
              <li>Open <code>Meridian.vsix</code> and select your Visual Studio installation.</li>
              <li>Restart Visual Studio. Under <strong>Tools → Meridian Azure Planner</strong>, load an example and select <strong>Generate plan</strong>.</li>
            </ol>
          </div>
          <div className={release.download}>
            <a href={installer} className={release.cta}>Download ZIP ↓</a>
            <span>v1.1.0 · Unsigned preview</span>
            <a href={installer + ".sha256"}>SHA-256 checksum</a>
            <a href={downloads + "/tag/visual-studio-v1.1.0"}>Release notes</a>
            <a href="#examples">Try in your browser</a>
          </div>
        </section>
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
