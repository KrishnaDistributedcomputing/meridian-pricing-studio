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
    { n: 2, title: "Estimate", href: "/sheets", what: "Pricing sheets", items: ["Sample architectures", "Every Azure service", "Tag by " + [words.recordLower, ...words.tags.map((tag) => (tag === "businessUnit" ? "business unit" : "department"))].join(", ")] },
    { n: 3, title: "Optimize", href: "/sheets", what: "FinOps on each sheet", items: ["Reservations, savings plans", "Hybrid Benefit, Dev/Test", "Rightsizing and schedules"] },
    { n: 4, title: "Secure capacity", href: "/capacity", what: "Capacity requests", items: ["Quota vs capacity", "Capacity reservations", "Approval against quota"] },
    { n: 5, title: "Track and govern", href: "/overview", what: "Run rate and history", items: ["Versions and audit trail", "Showback by tag", "Feedback and fixes"] },
  ];
  return (
    <section className="card pad lifecycle" aria-labelledby="lifecycle-title">
      <h2 id="lifecycle-title">How Meridian manages the cost and capacity lifecycle</h2>

      <div className="lc-sources" aria-label="Where prices come from">
        <div className="lc-source">
          <b>Azure Pricing Calculator</b>
          <span>Export your estimate from Microsoft&apos;s calculator and <Link href="/estimates">upload it</Link>. Its lines, totals and share link are kept with versions.</span>
        </div>
        <div className="lc-source">
          <b>Microsoft Retail Prices API</b>
          <span>Pricing sheets are priced live from Microsoft&apos;s published retail rates, refreshed daily, then your agreement discount is applied.</span>
        </div>
        <svg className="lc-merge" viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden="true">
          <path d="M25 0 V8 Q25 12 29 12 H71 Q75 12 75 8 V0 M50 12 V24" fill="none" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
        </svg>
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
