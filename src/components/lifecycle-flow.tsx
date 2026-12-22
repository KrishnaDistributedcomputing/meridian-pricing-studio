import Link from "next/link";
import type { OrgTerms } from "@/lib/org-terms";

type Stage = { n: number; title: string; href: string; what: string; items: string[] };

/**
 * The cost and capacity lifecycle as a diagram: where prices come from, then each stage the
 * tool manages, left to right, with a loop back from tracking to planning.
 */
export function LifecycleFlow({ words }: { words: OrgTerms }) {
  const stages: Stage[] = [
    { n: 1, title: "Plan", href: "/customers", what: `${words.records} and terms`, items: ["Agreement and discount", "Currency and region", "Support and Dev/Test"] },
    { n: 2, title: "Estimate", href: "/estimates", what: "Calculator estimates", items: ["Azure exports and Meridian quotes", "Versions and share links", "Tag by " + [words.recordLower, ...words.tags.map((tag) => (tag === "businessUnit" ? "business unit" : "department"))].join(", ")] },
    { n: 3, title: "Optimize", href: "/calculator", what: "Compare cost options", items: ["Reservations, savings plans", "Hybrid Benefit, Dev/Test", "Rightsizing and schedules"] },
    { n: 4, title: "Secure capacity", href: "/capacity", what: "Capacity requests", items: ["Quota vs capacity", "Capacity reservations", "Approval against quota"] },
    { n: 5, title: "Track and govern", href: "/overview", what: "Run rate and history", items: ["Versions and audit trail", "Showback by tag", "Feedback and fixes"] },
  ];
  return (
    <section className="card pad lifecycle" aria-labelledby="lifecycle-title">
      <h2 id="lifecycle-title">How Meridian manages the cost and capacity lifecycle</h2>

      <div className="lc-sources" role="group" aria-label="Pricing sources for step 2, Estimate">
        <div className="lc-source lc-primary">
          <span className="lc-badge">Imported estimates</span>
          <b>Azure Pricing Calculator</b>
          <span>Export your estimate and <Link href="/estimates">upload it</Link> to keep its original line items, totals and share link.</span>
        </div>
        <div className="lc-source lc-check">
          <span className="lc-badge">Live quotes and price checks</span>
          <b>Microsoft Retail Prices API</b>
          <span>Use regional rates to <Link href="/calculator">model costs</Link> in Meridian or compare updated prices with a saved estimate before creating a new version.</span>
        </div>
        <div className="lc-merge" aria-hidden="true">
          <svg viewBox="0 0 100 24" preserveAspectRatio="none">
            <path d="M80 0 V8 Q80 12 76 12 H30" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />
            <path d="M30 0 V21" fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" />
          </svg>
          <span>Both sources feed step 2 · Estimate</span>
        </div>
      </div>

      <ol className="lc-stages">
        {stages.map((stage) => (
          <li key={stage.n} className="lc-stage">
            <Link href={stage.href}>
              <span className="lc-num" aria-hidden="true">{stage.n}</span>
              <b>{stage.title}</b>
              <span className="lc-what">{stage.what}</span>
              <ul>{stage.items.map((item) => <li key={item}>{item}</li>)}</ul>
            </Link>
          </li>
        ))}
      </ol>
      <p className="lc-loop muted"><span aria-hidden="true">↺</span> Actuals and feedback from tracking feed the next plan.</p>
    </section>
  );
}
