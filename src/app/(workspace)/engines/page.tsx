import type { Metadata } from "next";
import Link from "next/link";
import { pageMeta } from "@/lib/agent/site";

export const metadata: Metadata = pageMeta({
  path: "/engines",
  title: "Cost engines — Meridian",
  description: "How Meridian works out every figure: Azure calculator estimates, list-price sheets, commitments, forecasts, growth, return on investment and AI token costs.",
});

type Engine = { name: string; answers: string; source: string; how: string[]; where: { href: string; label: string } };

const ENGINES: Engine[] = [
  {
    name: "Calculator estimates",
    answers: "What will this cost, officially?",
    source: "Your Azure Pricing Calculator export",
    how: ["Stored exactly as exported, with your agreement's prices.", "Each upload is a new version; nothing is recalculated.", "The figure to quote and to approve."],
    where: { href: "/estimates", label: "Calculator estimates" },
  },
  {
    name: "What-if sheets",
    answers: "What would this design cost, and which option is cheaper?",
    source: "Microsoft Retail Prices API (list prices)",
    how: ["Each line is matched to its retail meter in the chosen region.", "Hourly meters × 730 hours a month × quantity; usage meters × monthly usage.", "Then reservation, savings plan or Spot rates, Hybrid Benefit, Dev/Test and the customer's agreement discount."],
    where: { href: "/sheets", label: "What-if sheets" },
  },
  {
    name: "Price watch",
    answers: "Have list prices moved since this sheet was priced?",
    source: "Retail Prices API, today against the sheet",
    how: ["Re-reads every line's meter and compares it with the saved rate.", "Shows each change in money and percent, and the new monthly total."],
    where: { href: "/sheets", label: "In a sheet: Check for price changes" },
  },
  {
    name: "Commitment planner",
    answers: "Should approved capacity be bought pay as you go, reserved or on a savings plan?",
    source: "Retail Prices API terms for each VM size and region",
    how: ["Groups approved and fulfilled capacity by size and region.", "Prices each on pay as you go, 1- and 3-year reservations and savings plans; 1-year options from 12 months needed, 3-year from 36.", "Picks the cheapest that fits and totals the saving."],
    where: { href: "/capacity", label: "In capacity requests: Commitment plan" },
  },
  {
    name: "Budget and forecast",
    answers: "What will we spend month by month while we move?",
    source: "A sheet's cost, migration waves and budget",
    how: ["Each workload group starts in its wave month and ramps over its ramp months.", "Organic growth compounds monthly.", "Months at or above the alert share of the budget are flagged."],
    where: { href: "/sheets", label: "In a sheet: Budget & forecast" },
  },
  {
    name: "Growth over 1, 3 and 5 years",
    answers: "What does today's monthly cost become as usage grows?",
    source: "A sheet's or estimate's monthly and upfront cost",
    how: ["Monthly cost grows by the yearly rate, compounded monthly, at today's prices.", "Shows total spend, the year's spend and the monthly cost at the end of each period."],
    where: { href: "/sheets", label: "In a sheet: Budget & forecast" },
  },
  {
    name: "Return on investment",
    answers: "Is moving this workload to Azure worth it?",
    source: "Today's running cost against the Azure estimate",
    how: [
      "Compares staying as you are with moving, over 1, 3 and 5 years.",
      "Pays for both estates during the overlap while Azure ramps up; counts an avoided hardware refresh.",
      "Keeps hard savings apart from soft benefits, which count only at the confidence chosen.",
      "Gives payback, ROI, net present value at your cost of capital, and a range for Azure costing 20% more or less.",
    ],
    where: { href: "/sheets", label: "In a sheet: Budget & forecast, or any calculator estimate" },
  },
  {
    name: "AI token costs",
    answers: "What will this AI workload cost a month, and on which model?",
    source: "Retail Prices API token meters (Global Standard)",
    how: [
      "Requests a day × days × tokens per request, priced per million tokens.",
      "Input, cached input and output priced apart; Batch requests at half price; embeddings on their own model.",
      "The same workload priced on every model, cheapest first.",
    ],
    where: { href: "/ai", label: "AI costs" },
  },
  {
    name: "Showback",
    answers: "Who is each part of the cost for?",
    source: "A sheet's lines and their tags",
    how: ["Groups cost by customer, business unit, department, environment or team.", "Shared lines are pooled and spread in proportion, unless a line has its own team split."],
    where: { href: "/sheets", label: "In a sheet: Showback" },
  },
];

export default function EnginesPage() {
  return (
    <div className="page engines-page">
      <header className="page-head">
        <div>
          <div className="kicker">How the numbers are made</div>
          <h1>Cost engines</h1>
          <p>Every figure in Meridian comes from one of these engines. The Azure calculator estimate is the official price; the others start from Microsoft&apos;s public list prices to compare, plan and make the case. <Link href="/guide#primary">Why the calculator comes first</Link>.</p>
        </div>
      </header>
      <ol className="engines-list">
        {ENGINES.map((engine, index) => (
          <li key={engine.name} className={`card pad engine-card${index === 0 ? " engine-primary" : ""}`}>
            <div className="engine-head">
              <h2>{engine.name}</h2>
              {index === 0 ? <span className="engine-badge">Official figure</span> : null}
            </div>
            <p className="engine-answers">{engine.answers}</p>
            <p className="muted small"><b>Starts from:</b> {engine.source}</p>
            <ul>{engine.how.map((line) => <li key={line}>{line}</li>)}</ul>
            <Link href={engine.where.href} className="engine-link">{engine.where.label} →</Link>
          </li>
        ))}
      </ol>
    </div>
  );
}
