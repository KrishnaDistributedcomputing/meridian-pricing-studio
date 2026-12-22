import type { Metadata } from "next";
import Link from "next/link";
import { JsonLd } from "@/components/json-ld";
import { GUIDE_FAQS, faqGraph, pageMeta } from "@/lib/agent/site";
import { Money } from "@/components/ui";
import { LEARN, LEARNING_PATH, type LearnLink } from "@/lib/learn-links";
import { costLine, costSheet } from "@/lib/pricing/engine";
import { blankDocument, type BomLine, type PricingModel } from "@/lib/pricing/types";
import { SimpleTable } from "@/components/data-table";
import type { ReactNode } from "react";
import styles from "./guide.module.css";
import "./guide-shell.css";

export const metadata: Metadata = pageMeta({
  path: "/guide",
  title: "Pricing guide — Meridian",
  description: "How an Azure price is built, step by step: the Retail Prices API meter, reservations, savings plans, Spot, Hybrid Benefit, the 730-hour month, agreement discounts and support, with links to Microsoft Learn.",
});

/** One published snapshot, so every figure on this page can be checked by hand. */
const SNAPSHOT = {
  label: "Standard_D4s_v5 · Linux · Canada Central · USD",
  captured: "December 2026",
  payg: 0.214,
  spot: 0.069486,
  low: 0.0428,
  sp1: 0.1456484,
  sp3: 0.0976054,
  ri1: 1157,
  ri3: 2221,
  windows: 0.398,
};
const NO_TERMS = { eaDiscountPct: 0, devTest: false, hybridBenefit: false };

const MODELS: { model: PricingModel; label: string; flexible: string; pick: string; learn: LearnLink }[] = [
  { model: "payg", label: "Pay as you go", flexible: "Change or stop any time", pick: "Short-lived work, or anything not yet sized.", learn: LEARN.retailApi },
  { model: "sp-1", label: "1-year savings plan", flexible: "Moves across sizes and regions", pick: "Steady spend that may change shape.", learn: LEARN.savingsPlan },
  { model: "ri-1", label: "1-year reservation", flexible: "One size family, one region", pick: "A known size running all year.", learn: LEARN.reservations },
  { model: "sp-3", label: "3-year savings plan", flexible: "Moves across sizes and regions", pick: "Long-term compute spend, shape unknown.", learn: LEARN.savingsPlan },
  { model: "ri-3", label: "3-year reservation", flexible: "One size family, one region", pick: "A steady production size for years.", learn: LEARN.reservations },
  { model: "low", label: "Low priority", flexible: "Can be evicted", pick: "Batch work, where Microsoft still sells it.", learn: LEARN.spot },
  { model: "spot", label: "Spot", flexible: "Can be evicted at short notice", pick: "Interruptible work: batch, CI, rendering.", learn: LEARN.spot },
];

function sample(model: PricingModel, quantity = 1): BomLine {
  return {
    id: model,
    kind: "vm",
    serviceName: "Virtual Machines",
    serviceFamily: "Compute",
    role: "Application servers",
    group: "",
    notes: "",
    region: "canadacentral",
    quantity,
    hoursPerMonth: 730,
    model,
    riBilling: "monthly",
    hybridBenefit: false,
    spec: "Standard_D4s_v5, Linux",
    sku: "Standard_D4s_v5",
    prices: {
      standard: { unit: "hour", payg: SNAPSHOT.payg, spot: SNAPSHOT.spot, low: SNAPSHOT.low, sp1: SNAPSHOT.sp1, sp3: SNAPSHOT.sp3, ri1: SNAPSHOT.ri1, ri3: SNAPSHOT.ri3 },
    },
    components: [],
    pricedCurrency: "USD",
    priceSource: "snapshot",
    pricedAt: "2026-12-17",
    draft: {},
  };
}

const usd = (value: number, digits?: number) => <Money value={value} currency="USD" digits={digits} />;
const pct = (value: number) => `${Math.round(value * 100)}%`;

function LearnChip({ link }: { link: LearnLink }) {
  return (
    <a className="learn-chip" href={link.href} target="_blank" rel="noopener noreferrer">
      <span aria-hidden="true">↗</span> {link.source === "Microsoft Learn" ? "Learn" : "Azure"}: {link.title}
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

const TOPICS = [
  { title: "Pricing basics", items: [
    { id: "flow", label: "How a price is built" },
    { id: "commit", label: "Pick how to pay" },
    { id: "hours", label: "The 730-hour month" },
  ] },
  { title: "Cost decisions", items: [
    { id: "commitments", label: "Reservations and plans" },
    { id: "licence", label: "Licences" },
    { id: "agreement", label: "Discounts and support" },
    { id: "around", label: "Costs around a VM" },
  ] },
  { title: "Your estimates", items: [
    { id: "models", label: "Customize a quote" },
    { id: "primary", label: "Calculator exports" },
    { id: "refresh", label: "Refresh Azure pricing" },
  ] },
  { title: "Reference", items: [
    { id: "source", label: "Price sources" },
    { id: "learn", label: "Microsoft Learn" },
    { id: "questions", label: "Questions" },
  ] },
] as const;

type TopicId = typeof TOPICS[number]["items"][number]["id"];
const sections: { id: TopicId; label: string }[] = TOPICS.flatMap(({ items }) => [...items]);

function Topic({ id, title, children }: { id: TopicId; title: string; children: ReactNode }) {
  const index = sections.findIndex(section => section.id === id);
  const previous = sections[index - 1];
  const next = sections[index + 1];
  return (
    <section id={id} aria-labelledby={`${id}-title`} tabIndex={-1}>
      <div className={styles.sectionLine}>
        <span>Topic {index + 1} of {sections.length}</span>
        <a href="#topics"><span aria-hidden="true">↑ </span>Back to topics</a>
      </div>
      <h2 id={`${id}-title`}>{title}</h2>
      {children}
      <div className={styles.adjacent}>
        {previous && <a href={`#${previous.id}`}><small>← Previous</small>{previous.label}</a>}
        {next ? <a href={`#${next.id}`}><small>Next →</small>{next.label}</a> : <a href="#topics">Back to topics ↑</a>}
      </div>
    </section>
  );
}

export default function GuidePage() {
  // Purchase models for one VM, cheapest last.
  const rows = MODELS.map((item) => ({ ...item, monthly: costLine(sample(item.model), NO_TERMS).monthly }));
  const payg = rows.find((row) => row.model === "payg")?.monthly ?? 0;
  const widest = Math.max(...rows.map((row) => row.monthly));

  // Two VMs on a 3-year reservation, then a 15% agreement discount and Standard support.
  const list = costLine(sample("ri-3", 2), NO_TERMS).monthly;
  const support = 100;
  const withTerms = costSheet(blankDocument({ currency: "USD", eaDiscountPct: 15, supportPlan: "standard", items: [sample("ri-3", 2)] }));
  const discounted = withTerms.monthly - support;
  const discount = list - discounted;

  // Hours a month one VM must run before a commitment costs less than paying by the hour.
  const vmLabel = SNAPSHOT.label.split(" · ")[0].replace("Standard_", "");
  const breakEven = [
    { label: "3-year reservation", monthly: SNAPSHOT.ri3 / 36 },
    { label: "3-year savings plan", monthly: SNAPSHOT.sp3 * 730 },
    { label: "1-year reservation", monthly: SNAPSHOT.ri1 / 12 },
    { label: "1-year savings plan", monthly: SNAPSHOT.sp1 * 730 },
  ].map((row) => ({ ...row, hours: row.monthly / SNAPSHOT.payg }));
  const linuxMonth = SNAPSHOT.payg * 730;
  const windowsMonth = SNAPSHOT.windows * 730;
  const licence = windowsMonth - linuxMonth;

  const flow = [
    { n: 1, title: "Meter", body: "Microsoft publishes a price per meter, per region, per currency.", href: "#source", learn: LEARN.retailApi },
    { n: 2, title: "How you pay", body: "Pay as you go, a reservation, a savings plan or Spot picks the rate.", href: "#commit", learn: LEARN.decide },
    { n: 3, title: "Licence", body: "Hybrid Benefit or Dev/Test removes the Windows or SQL licence.", href: "#licence", learn: LEARN.hybridBenefit },
    { n: 4, title: "Hours × quantity", body: "Hourly rates run for 730 hours a month unless you set a schedule.", href: "#hours", learn: LEARN.reservations },
    { n: 5, title: "Agreement discount", body: "Your EA or MCA discount comes off Azure usage.", href: "#agreement", learn: LEARN.mca },
    { n: 6, title: "Support", body: "The support plan is added last, undiscounted.", href: "#agreement", learn: LEARN.supportPlans },
  ];

  const around: { title: string; body: string; learn: LearnLink }[] = [
    { title: "Managed disks", body: "Sized monthly SKUs. Premium SSD v2 and Ultra add IOPS and throughput meters.", learn: LEARN.disks },
    { title: "Internet egress", body: "Tiered per GB. Transfer between regions is a separate meter.", learn: LEARN.bandwidth },
    { title: "VNet peering", body: "Per GB in each direction; cross-region costs more.", learn: LEARN.peering },
    { title: "NAT Gateway", body: "Hourly resource charge plus data processed.", learn: LEARN.nat },
    { title: "Load balancing", body: "Load Balancer rules and data; Application Gateway hours and capacity units.", learn: LEARN.appGateway },
    { title: "Private endpoints", body: "Hourly per endpoint, plus data processed.", learn: LEARN.privateEndpoint },
  ];

  return (
    <main className={`page guide guide-visual ${styles.reader}`}>
      <JsonLd data={faqGraph(GUIDE_FAQS)} />
      <header className={styles.intro}>
        <div>
          <div className={styles.eyebrow}>Azure pricing guide</div>
          <h1>How an Azure price is built</h1>
          <p>Follow one virtual machine from its hourly rate to a monthly estimate. See how usage, licences and commitments change the total.</p>
          <div className={styles.quickLinks}>
            <Link href="/calculator/demo">Try the guided demo <span aria-hidden="true">→</span></Link>
            <a href="#refresh">Compare saved and current prices</a>
          </div>
        </div>
        <div className={styles.example}>
          <span>Pay-as-you-go example</span>
          <strong>{usd(payg)} <small>/ month</small></strong>
          <span>{usd(SNAPSHOT.payg, 3)} × 730 hours</span>
          <small>{vmLabel} · Linux · Canada Central</small>
          <small>Prices captured in {SNAPSHOT.captured}</small>
        </div>
      </header>
      <nav id="topics" className={styles.topics} aria-label="Guide topics" tabIndex={-1}>
        {TOPICS.map(group => (
          <div key={group.title}>
            <h2>{group.title}</h2>
            <ul>
              {group.items.map(item => <li key={item.id}><a href={`#${item.id}`}>{item.label}</a></li>)}
            </ul>
          </div>
        ))}
      </nav>
      <div className="guide-body">
        <Topic id="flow" title="How a price is built">
          <p>These six steps turn a meter rate into a monthly estimate. Select a step for details or follow its Microsoft documentation.</p>
          <ol className="guide-flow">
            {flow.map((step) => (
              <li key={step.n}>
                <span className="guide-step-n" aria-hidden="true">{step.n}</span>
                <h3><a href={step.href}>{step.title}</a></h3>
                <p>{step.body}</p>
                <a className="guide-flow-learn" href={step.learn.href} target="_blank" rel="noopener noreferrer">Learn more ↗<span className="sr-only"> about {step.learn.title} (opens in a new tab)</span></a>
              </li>
            ))}
          </ol>
        </Topic>

        <Topic id="commit" title="Pick how to pay">
          <p>The same VM costs very different amounts depending on how you commit. Here is one {SNAPSHOT.label.split(" · ")[0].replace("Standard_", "")} for a 730-hour month.</p>
          <figure className="guide-chart">
            <figcaption>Monthly cost of one VM, by purchase model</figcaption>
            <ul className="guide-bars">
              {rows.map((row) => (
                <li key={row.model}>
                  <span className="guide-bar-label">{row.label}</span>
                  <span className="guide-bar-track"><span className={`guide-bar${row.model === "payg" ? " base" : ""}`} style={{ width: `${Math.max(2, (row.monthly / widest) * 100)}%` }} /></span>
                  <span className="guide-bar-value">{usd(row.monthly)}<small>{row.model === "payg" ? "baseline" : `${pct((payg - row.monthly) / payg)} less`}</small></span>
                </li>
              ))}
            </ul>
            <details className="guide-table-view">
              <summary>Show as a table</summary>
              <div className={styles.scrollTable} role="region" aria-label="Monthly cost by purchase model" tabIndex={0}>
                <SimpleTable
                  label="options"
                  columns={[{ label: "Model" }, { label: "Monthly", numeric: true }, { label: "Versus pay as you go", numeric: true }, { label: "Flexibility" }, { label: "When to pick it" }]}
                  rows={rows.map((row) => ({
                    key: row.model,
                    cells: [row.label, usd(row.monthly), row.model === "payg" ? "Baseline" : pct((payg - row.monthly) / payg), row.flexible, row.pick],
                    values: [row.label, row.monthly, row.model === "payg" ? 0 : (payg - row.monthly) / payg, row.flexible, row.pick],
                  }))}
                />
              </div>
            </details>
          </figure>

          <h3>Which one fits?</h3>
          <ol className="guide-decide">
            <li><b>Can the work be interrupted?</b> <span>Yes → <a href={LEARN.spot.href} target="_blank" rel="noopener noreferrer">Spot</a>, the deepest discount, with no capacity promise.</span></li>
            <li><b>Will it run steadily for a year or more?</b> <span>No → pay as you go.</span></li>
            <li><b>Will it stay the same size in the same region?</b> <span>Yes → a <a href={LEARN.reservations.href} target="_blank" rel="noopener noreferrer">reservation</a>. No, or not sure → a <a href={LEARN.savingsPlan.href} target="_blank" rel="noopener noreferrer">savings plan</a>.</span></li>
            <li><b>Must the VMs be there when you need them?</b> <span>Add an <a href={LEARN.capacityReservation.href} target="_blank" rel="noopener noreferrer">on-demand capacity reservation</a>. Raise it on the <Link href="/capacity">Capacity</Link> page, where each option is priced side by side.</span></li>
          </ol>
          <p className="guide-note">Microsoft quotes savings of up to about 72% for reservations (with Hybrid Benefit) and 65% for savings plans. Those are ceilings for the best case, not a rate Meridian applies; the bars above are the real snapshot.</p>
          <div className="guide-learn"><LearnChip link={LEARN.decide} /><LearnChip link={LEARN.reservations} /><LearnChip link={LEARN.savingsPlan} /></div>
        </Topic>

        <Topic id="hours" title="The 730-hour month">
          <div className="guide-formula" aria-label="Monthly cost formula">
            <span><b>{usd(SNAPSHOT.payg, 3)}</b><small>rate per hour</small></span>
            <i aria-hidden="true">×</i>
            <span><b>730</b><small>hours (24 × 365 ÷ 12)</small></span>
            <i aria-hidden="true">×</i>
            <span><b>1</b><small>VM</small></span>
            <i aria-hidden="true">=</i>
            <span className="total"><b>{usd(payg)}</b><small>a month</small></span>
          </div>
          <p>Reservations are published as the whole term. Meridian spreads them evenly: a 1-year price ÷ 12 and a 3-year price ÷ 36 per month. So {usd(SNAPSHOT.ri3)} for three years is {usd(SNAPSHOT.ri3 / 36)} a month. Paid upfront, the whole amount shows now and the months show {usd(0)}.</p>
          <p>Hours you set on a line are used as typed. A dev environment run 10 hours a day on weekdays is about 217 hours, not 730:</p>
          <ul className="guide-bars compact" aria-label="Always on versus a weekday schedule">
            <li><span className="guide-bar-label">Always on · 730 h</span><span className="guide-bar-track"><span className="guide-bar base" style={{ width: "100%" }} /></span><span className="guide-bar-value">{usd(payg)}</span></li>
            <li><span className="guide-bar-label">10 h × 5 days · 217 h</span><span className="guide-bar-track"><span className="guide-bar" style={{ width: `${(217 / 730) * 100}%` }} /></span><span className="guide-bar-value">{usd(SNAPSHOT.payg * 217)}<small>{pct(1 - 217 / 730)} less</small></span></li>
          </ul>
          <p className="guide-note">B-series sizes bank CPU credits while idle; the meter is still the hourly rate. Constrained sizes such as E4-2s v5 keep the memory and run fewer cores, so licence meters follow the smaller core count.</p>
          <div className="guide-learn"><LearnChip link={LEARN.burstable} /><LearnChip link={LEARN.constrained} /></div>
        </Topic>

        <Topic id="commitments" title="Reservations and savings plans">
          <p>Both trade a promise for a lower rate. A <b>reservation</b> promises a VM size in a region. A <b>savings plan</b> promises an amount of compute spend each hour, wherever it lands. Either way you pay for the promise every hour of the term, whether or not anything uses it.</p>

          <h3>How the discount is applied</h3>
          <ol className="guide-decide">
            <li><b>Every hour, automatically.</b> <span>Azure checks what is running and gives the discount to matching usage. Nothing is attached to a VM; it is a billing discount.</span></li>
            <li><b>Use it or lose it.</b> <span>An hour that nothing matches is still paid and can&apos;t be carried forward. A reservation for one VM that runs 8 hours a day is paid for 24.</span></li>
            <li><b>Reservations first, then savings plans, then pay as you go.</b> <span>Usage above what you committed is billed at the normal rate.</span></li>
            <li><b>Compute only.</b> <span>Windows and SQL licence meters, disks and data transfer are billed separately; use Hybrid Benefit for the licence.</span></li>
            <li><b>A price, not capacity.</b> <span>Neither one holds VMs for you. To be sure they are there, add an on-demand capacity reservation, which a reservation can discount; raise it on the <Link href="/capacity">Capacity</Link> page.</span></li>
          </ol>

          <figure className="guide-chart">
            <figcaption>Hours a month one {vmLabel} must run before each option beats pay as you go</figcaption>
            <ul className="guide-bars">
              {breakEven.map((row) => (
                <li key={row.label} title={`${row.label}: ${Math.round(row.hours)} hours a month`}>
                  <span className="guide-bar-label">{row.label}</span>
                  <span className="guide-bar-track"><span className="guide-bar" style={{ width: `${(row.hours / 730) * 100}%` }} /></span>
                  <span className="guide-bar-value">{Math.round(row.hours)} h<small>{pct(row.hours / 730)} of the month</small></span>
                </li>
              ))}
            </ul>
            <details className="guide-table-view">
              <summary>Show as a table</summary>
              <div className={styles.scrollTable} role="region" aria-label="Break-even hours by purchase model" tabIndex={0}>
                <SimpleTable
                  label="options"
                  columns={[{ label: "Option" }, { label: "Monthly", numeric: true }, { label: "Break-even hours", numeric: true }, { label: "Share of 730", numeric: true }]}
                  rows={breakEven.map((row) => ({
                    key: row.label,
                    cells: [row.label, usd(row.monthly), Math.round(row.hours), pct(row.hours / 730)],
                    values: [row.label, row.monthly, row.hours, row.hours / 730],
                  }))}
                />
              </div>
            </details>
          </figure>
          <p>The monthly cost of a commitment divided by the pay-as-you-go hourly rate gives the break-even. Below it, pay as you go is cheaper. The 217-hour dev box above costs {usd(SNAPSHOT.payg * 217)} a month on demand; a 1-year reservation for it would cost {usd(SNAPSHOT.ri1 / 12)}.</p>

          <h3>Reservation or savings plan</h3>
          <div className="guide-compare-wrap">
            <table className="data guide-compare">
              <thead><tr><th scope="col" /><th scope="col">Reservation</th><th scope="col">Savings plan for compute</th></tr></thead>
              <tbody>
                <tr><th scope="row">You commit to</th><td>A VM size family in one region, for 1 or 3 years</td><td>A fixed spend per hour, for 1 or 3 years</td></tr>
                <tr><th scope="row">It covers</th><td>Matching VMs; with instance size flexibility, other sizes in the same group by ratio</td><td>Eligible compute in any region and size: VMs, dedicated hosts, App Service Premium v3 and Isolated v2, Functions Premium, Container Instances and Container Apps, among others</td></tr>
                <tr><th scope="row">Discount on this VM</th><td>{pct(1 - (SNAPSHOT.ri1 / 12) / payg)} (1 year) · {pct(1 - (SNAPSHOT.ri3 / 36) / payg)} (3 years)</td><td>{pct(1 - SNAPSHOT.sp1 / SNAPSHOT.payg)} (1 year) · {pct(1 - SNAPSHOT.sp3 / SNAPSHOT.payg)} (3 years)</td></tr>
                <tr><th scope="row">Paying</th><td colSpan={2}>All upfront or monthly; the total is the same either way</td></tr>
                <tr><th scope="row">Scope</th><td colSpan={2}>Shared across the billing account, a management group, one subscription or one resource group</td></tr>
                <tr><th scope="row">Changing your mind</th><td>Exchanges and limited refunds, under rules Microsoft has been tightening for compute</td><td>Can&apos;t be cancelled, exchanged or refunded; a reservation can be traded in for one</td></tr>
                <tr><th scope="row">Best for</th><td>A steady, known size that won&apos;t move</td><td>Steady spend whose shape changes: resizing, new regions, VMs moving to containers</td></tr>
              </tbody>
            </table>
          </div>

          <h3>1 year or 3 years</h3>
          <ul className="guide-points">
            <li><b>3 years saves more</b>: {pct(1 - (SNAPSHOT.ri3 / 36) / payg)} against {pct(1 - (SNAPSHOT.ri1 / 12) / payg)} here, and it breaks even at fewer hours.</li>
            <li><b>3 years is a long time for hardware.</b> A new VM generation is usually cheaper for the same work; a 3-year reservation can lock you to the old one. A savings plan moves with you.</li>
            <li><b>Match the term to the workload&apos;s life</b>: a planned migration, a contract end or a data-centre exit should cap the term.</li>
            <li><b>Budget and cash flow</b>: paying upfront moves the whole term into this year; monthly spreads it at no extra cost.</li>
          </ul>

          <h3>Before you commit</h3>
          <ol className="guide-checklist">
            <li>Look at at least 30 days of real usage; Azure Advisor recommends purchases from 7, 30 or 60 days.</li>
            <li>Commit to the floor, not the peak. Cover the always-on base and leave bursts on pay as you go or Spot.</li>
            <li>Layer them: reservations for fixed, steady VMs; a savings plan over the rest of the steady compute; pay as you go on top.</li>
            <li>Right-size and switch off idle VMs first, or you commit to waste.</li>
            <li>Prefer shared scope so any subscription can use an idle hour.</li>
            <li>Name an owner who checks utilization monthly, and decides on renewal before the end date.</li>
            <li>Report amortized cost in Cost Management, so the upfront payment is spread over the months that use it.</li>
          </ol>
          <div className="guide-learn">
            <LearnChip link={LEARN.reservationCharges} />
            <LearnChip link={LEARN.sizeFlexibility} />
            <LearnChip link={LEARN.savingsPlanApply} />
            <LearnChip link={LEARN.reservationExchange} />
            <LearnChip link={LEARN.decide} />
          </div>
        </Topic>

        <Topic id="licence" title="Licences: Hybrid Benefit and Dev/Test">
          <p>A Windows VM&apos;s meter includes the Windows Server licence. If you already own licences with Software Assurance, Azure Hybrid Benefit removes that part. Dev/Test subscriptions remove it too. If both apply, the licence comes off once.</p>
          <figure className="guide-chart">
            <figcaption>One D4s v5 for a month: what the Windows meter is made of</figcaption>
            <div className="guide-stack" role="group" aria-label="Windows monthly cost by component">
              <span className="seg compute" style={{ width: `${(linuxMonth / windowsMonth) * 100}%` }}>Compute {usd(linuxMonth)}</span>
              <span className="seg licence" style={{ width: `${(licence / windowsMonth) * 100}%` }}>Licence {usd(licence)}</span>
            </div>
            <p className="guide-stack-note">Windows pay as you go <b>{usd(windowsMonth)}</b> → with Hybrid Benefit <b>{usd(linuxMonth)}</b>, saving <b>{pct(licence / windowsMonth)}</b>. A Linux VM has no licence in the meter, so Hybrid Benefit changes nothing.</p>
          </figure>
          <div className="guide-learn"><LearnChip link={LEARN.hybridBenefit} /><LearnChip link={LEARN.devTest} /></div>
        </Topic>

        <Topic id="agreement" title="Agreement discount and support">
          <p>Your negotiated EA or MCA discount is not in the public price list. Meridian applies the percentage you enter to Azure usage, reservations and savings plans included, and then adds support, which is not discounted.</p>
          <figure className="guide-chart">
            <figcaption>Two VMs on a 3-year reservation, 15% agreement discount, Standard support</figcaption>
            <ol className="guide-waterfall">
              <li><span>List price</span><b>{usd(list)}</b></li>
              <li className="minus"><span>Agreement discount 15%</span><b>−{usd(discount)}</b></li>
              <li className="plus"><span>Standard support</span><b>+{usd(support)}</b></li>
              <li className="total"><span>Monthly estimate</span><b>{usd(withTerms.monthly)}</b></li>
            </ol>
            <p className="guide-stack-note">Over three years with support: <b>{usd(withTerms.tco3y)}</b>.</p>
          </figure>
          <div className="guide-learn"><LearnChip link={LEARN.mca} /><LearnChip link={LEARN.supportPlans} /></div>
        </Topic>

        <Topic id="around" title="Costs around a VM">
          <p>The VM price covers compute only. Everything it needs to be useful is a separate meter and its own line in the estimate. A meter Microsoft doesn&apos;t publish stays unpriced; it is never treated as free.</p>
          <div className="guide-hub">
            <div className="guide-hub-core"><b>Virtual machine</b><small>compute hours</small></div>
            <ul>
              {around.map((item) => (
                <li key={item.title}>
                  <h3>{item.title}</h3>
                  <p>{item.body}</p>
                  <a href={item.learn.href} target="_blank" rel="noopener noreferrer">Learn more ↗<span className="sr-only"> about {item.learn.title} (opens in a new tab)</span></a>
                </li>
              ))}
            </ul>
          </div>
        </Topic>

        <Topic id="models" title="How do I customize an Azure quote?">
          <p>Open the <Link href="/#cost-models">Azure cost models</Link> and choose a workload. Check its regions, change quantities and review the itemized monthly costs, annual total and any upfront charges in USD.</p>
          <p>For a hybrid network, open the <Link href="/architectures/expressroute#expressroute-connection">ExpressRoute connection diagram</Link> and compare one or two circuits. Choose the peering billing zone separately from the VNet region. The <Link href="/architectures/expressroute#provider-costs">combined CSV</Link> adds quoted provider fees to Microsoft charges. Provider fees stay in your browser tab.</p>
          <p>The homepage diagram and <Link href="/architectures">architecture library</Link> start with a Dec 20–21, 2026 snapshot of USD retail rates covering 376 cost lines across 55 designs. The interactive pages update when Azure pricing loads. Rates may be cached for up to six hours. Choose <b>Refresh prices</b> for a new lookup.</p>
          <p>In the <Link href="/architectures/serverless-api#serverless-guide">serverless API walkthrough</Link>, compare Starter, Growth and High traffic. Choose <b>Data flow</b> to follow a request through the Cosmos DB write and Event Hubs publication. Open <b>Security flow</b> for the access checks, then inspect the audit trail and regional recovery plan.</p>
          <p>Sign in and select <b>Save quote</b> to keep a named estimate. Choose <b>Share quote</b> to create a read-only link. Anyone with the link can see later edits until the link expires after 90 days or you revoke it. See <Link href="/docs/cost-modeling#customize-and-share-a-cost-model">how to customize and share a model</Link>.</p>
        </Topic>

        <Topic id="primary" title="Which prices does an Azure Pricing Calculator export contain?">
          <p>The export records the configuration, usage and prices you selected in Microsoft&apos;s calculator. If you signed in and selected an eligible agreement, the figures can include negotiated rates. Upload the workbook to <Link href="/estimates">Calculator estimates</Link> to preserve that baseline.</p>
          <p>For updated agreement prices, sign in to the Azure Pricing Calculator, select the agreement and upload a new export under <b>Versions</b>. Meridian keeps the earlier file with its original version.</p>
          <div className="guide-learn"><LearnChip link={LEARN.calculatorGuide} /><LearnChip link={LEARN.calculator} /></div>
        </Topic>

        <Topic id="refresh" title="How do I refresh Azure pricing before saving?">
          <p>Choose <b>Refresh Azure pricing</b> to preview current retail rates alongside the saved costs. Closing the preview leaves the saved prices unchanged.</p>
          <ol>
            <li>Open the latest active, itemized estimate in <Link href="/estimates">Calculator estimates</Link> with edit access.</li>
            <li>Review the monthly, annual and upfront totals, then check individual charges. Each line Meridian cannot match keeps its saved amount.</li>
            <li>Save the comparison as a new version if you accept the changes. Under <b>Versions</b> you can reopen the original upload and compare versions.</li>
          </ol>
          <h3>Why did some charges stay the same?</h3>
          <p>A verified rate can be unchanged. A line that lacks enough information to identify its Azure meter keeps its earlier amount. Check the line status before using the total. Negotiated estimates require an updated calculator export.</p>
          <p>See the <Link href="/docs/cost-modeling#refresh-azure-pricing">step-by-step refresh guide</Link>.</p>
        </Topic>

        <Topic id="source" title="Where prices come from">
          <p>Meridian requests public rates from Microsoft&apos;s Azure Retail Prices API at <code>prices.azure.com</code> by service, region and SKU. Microsoft publishes retail prices in USD and provides other currencies for budget planning. Check actual charges in Microsoft Cost Management.</p>
          <div className="guide-learn"><LearnChip link={LEARN.retailApi} /><LearnChip link={LEARN.costManagement} /></div>
        </Topic>

        <Topic id="learn" title="Keep learning on Microsoft Learn">
          <p>A path from first principles to running cost management as a practice.</p>
          <ol className="guide-path">
            {LEARNING_PATH.map((stage, index) => (
              <li key={stage.step}>
                <span className="guide-step-n" aria-hidden="true">{index + 1}</span>
                <h3>{stage.step}</h3>
                <ul>
                  {stage.links.map((link) => (
                    <li key={link.href}>
                      <a href={link.href} target="_blank" rel="noopener noreferrer">{link.title} ↗<span className="sr-only"> (opens in a new tab)</span></a>
                      <small>{link.what}</small>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        </Topic>

        <Topic id="questions" title="Questions">
          {GUIDE_FAQS.map((item) => (
            <details key={item.question} className="guide-faq">
              <summary>{item.question}</summary>
              <p>{item.answer}</p>
            </details>
          ))}
        </Topic>
      </div>
    </main>
  );
}
