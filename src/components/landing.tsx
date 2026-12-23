import { Money } from "./ui";
import Link from "next/link";
import { designBudget } from "@/lib/architecture/catalog";
import { startingModel } from "@/lib/cost-models/types";
import { costModels } from "@/lib/cost-models/catalog";
import { LANDING_FAQ } from "@/lib/landing-faq";
import { AvdPreview } from "./avd-diagram";
import { FabricPreview } from "./fabric-diagram";
import { LandingCostModels } from "./landing-cost-models";
import { LandingDiagram } from "./landing-diagram";
import s from "./landing.module.css";

const tools = [
  {
    href: "/pricing-by-service", title: "Azure Pricing by Service",
    body: "Find a service, choose a region and check the available retail rates.",
    icon: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM17.5 14v7M14 17.5h7",
  },
  {
    href: "/compare", title: "Compare virtual machines",
    body: "Check VM specs, pay-as-you-go prices, reservations and savings plans side by side.",
    icon: "M3 20V10h6v10zM15 20V4h6v16zM2 20h20",
  },
  {
    href: "/ai", title: "Estimate AI costs",
    body: "Compare Azure OpenAI token costs, then save a quote with caching and Batch assumptions.",
    icon: "M10 3c0 5-3 9-8 9 5 0 8 4 8 9 0-5 3-9 8-9-5 0-8-4-8-9ZM19 2v6M16 5h6M19 17v5M16.5 19.5h5",
  },
];

const workflows = [
  { href: "/calculator", title: "Compare design options", body: "Model a workload, change regions or apply Azure Hybrid Benefit. Compare monthly, upfront and three-year costs." },
  { href: "/capacity", title: "Plan capacity and budget", body: "Track capacity requests and compare commitment options. Forecast spending as each migration wave comes online." },
  { href: "/teams", title: "Review costs together", body: "Assign owners and cost centres, control team access and review the audit trail. Share a read-only quote or export the line items." },
];

function Arrow() {
  return <svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 10h14m-6-6 6 6-6 6" />
  </svg>;
}

function EstimateExample() {
  return (
    <figure className={s.comparison}>
      <figcaption><strong>Pricing review</strong><span>Example · USD</span></figcaption>
      <table>
        <thead><tr><th scope="col">Cost</th><th scope="col">Saved export</th><th scope="col">New export</th></tr></thead>
        <tbody>
          <tr><th scope="row">Monthly</th><td><Money value={1250} currency="USD" /></td><td><Money value={1195} currency="USD" /></td></tr>
          <tr><th scope="row">Annual</th><td><Money value={15000} currency="USD" /></td><td><Money value={14340} currency="USD" /></td></tr>
          <tr><th scope="row">Upfront</th><td><Money value={0} currency="USD" /></td><td><Money value={0} currency="USD" /></td></tr>
        </tbody>
      </table>
      <div><span>Annual change</span><strong>−<Money value={660} currency="USD" /> &nbsp; (−4.4%)</strong></div>
    </figure>
  );
}

export function Landing() {
  const sample = designBudget("serverless-api");
  return (
    <main className={s.home}>
      <div className={s.wash}>
        <section className={s.hero} aria-labelledby="home-title">
          <div className={s.intro}>
            <span className={s.eyebrow}>Azure pricing &amp; FinOps studio</span>
            <h1 id="home-title">What will your <em>Azure</em> design cost?</h1>
            <p>Describe your workload. Meridian drafts an itemized estimate, an Azure design and a deployment plan. Explore <a href="#cost-models">{costModels.length} cost models</a> and <Link href="/architectures">{costModels.length} animated architectures</Link>.</p>
            <div className={s.actions}>
              <Link className={s.primary} href="/assistant">Ask Meridian <Arrow /></Link>
              <Link className={s.secondary} href="/calculator">Open calculator</Link>
            </div>
            <p className={s.credit}><Link href="/agents">Connect an agent via MCP</Link> · <Link href="/agents#examples">Run examples</Link> · <Link href="/agents#visual-studio">Visual Studio</Link> · <Link href="/demo">Try the demo</Link></p>
            <p className={s.credit}>List prices from <a href="https://learn.microsoft.com/en-us/rest/api/cost-management/retail-prices/azure-retail-prices">Microsoft’s Azure Retail Prices API</a></p>
          </div>
          <LandingDiagram order={costModels.map(startingModel)} title={sample.title} nodes={sample.nodes} />
        </section>
      </div>

      <section className={s.special} id="costing-engines" aria-labelledby="engines-heading">
        <h2 id="engines-heading">Explore architecture and costs</h2>
        <div>
          <Link href="/avd" id="avd-costing">
            <AvdPreview />
            <div className={s.description}>
              <span className={s.eyebrow}>Regional Azure rates · CAD</span>
              <h3>Azure Virtual Desktop costing</h3>
              <p>Walk through a 3D deployment for 100 employees and 100 customers. Adjust concurrency, session hosts, profiles and access costs for each group.</p>
              <strong>Calculate AVD costs <Arrow /></strong>
            </div>
          </Link>
          <Link href="/fabric" id="fabric-costing">
            <FabricPreview />
            <div className={s.description}>
              <span className={s.eyebrow}>Regional Azure rates · USD</span>
              <h3>Microsoft Fabric costing</h3>
              <p>Trace data from ingestion to Power BI. Compare F capacity, reservations, OneLake storage and licenses for three example workloads.</p>
              <strong>Calculate Fabric costs <Arrow /></strong>
            </div>
          </Link>
        </div>
      </section>

      <LandingCostModels />

      <nav className={s.tools} aria-label="Public pricing tools">
        {tools.map(tool => (
          <Link key={tool.href} href={tool.href}>
            <svg aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <path d={tool.icon} />
            </svg>
            <strong>{tool.title} <Arrow /></strong>
            <span>{tool.body}</span>
          </Link>
        ))}
      </nav>

      <section className={s.review} aria-labelledby="estimate-title">
        <div className={s.reviewInner}>
          <div>
            <span className={s.eyebrow}>Saved estimates</span>
            <h2 id="estimate-title">See what changed before you save.</h2>
            <p>An Excel export is a snapshot. For current prices, update your estimate in Azure Pricing Calculator and export a new workbook.</p>
            <p>Choose <strong>Upload new version</strong> in Calculator estimates to compare costs before saving. You can revisit both files under <strong>Versions</strong>.</p>
            <Link className={s.textLink} href="/estimates">Open saved estimates <Arrow /></Link>
          </div>
          <EstimateExample />
        </div>
      </section>

      <section className={s.workflow} aria-labelledby="workflow-title">
        <div>
          <span className={s.eyebrow}>Architecture &amp; governance</span>
          <h2 id="workflow-title">From design review to budget approval.</h2>
          <p>Trace a component to its cost and see how it relates to the Azure Well-Architected Framework (WAF) and Cloud Adoption Framework (CAF).</p>
          <Link className={s.textLink} href="/about#how-it-works">See how Meridian works <Arrow /></Link>
          <br />
          <Link className={s.textLink} href="/calculator/demo">Try the network design demo <Arrow /></Link>
        </div>
        <div className={s.steps}>
          {workflows.map(item => (
            <Link href={item.href} key={item.href}><strong>{item.title}<Arrow /></strong><span>{item.body}</span></Link>
          ))}
        </div>
      </section>

      <section className={s.faq} aria-labelledby="faq-title" id="faq">
        <div>
          <h2 id="faq-title">Pricing questions</h2>
          <p>Check the assumptions behind your estimate.</p>
          <Link className={s.textLink} href="/guide">Read the pricing guide <Arrow /></Link>
        </div>
        <div>
          {LANDING_FAQ.map(({question, answer}, i) => (
            <details key={question} open={i === 0}>
              <summary>{question}</summary>
              <p>{answer}</p>
            </details>
          ))}
        </div>
      </section>
      <div className={s.end}>
        <div>
          <h2>Build your Azure estimate</h2>
          <div className={s.actions}>
            <Link className={s.primary} href="/studio">Open Pricing Studio <Arrow /></Link>
            <Link className={s.secondary} href="/engines">How costs are calculated</Link>
          </div>
        </div>
      </div>
    </main>
  );
}
