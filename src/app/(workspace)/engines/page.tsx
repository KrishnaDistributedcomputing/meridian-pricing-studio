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
    answers: "What did the original estimate include?",
    source: "Your Azure Pricing Calculator export",
    how: ["Each upload preserves the original file and its prices.", "Preview current retail prices on eligible itemized estimates and save the result as a new version.", "For negotiated rates, upload a new export from the calculator with your agreement selected."],
    where: { href: "/estimates", label: "Calculator estimates" },
  },
  {
    name: "Microsoft Fabric",
    answers: "How much capacity, storage and Power BI access should I budget for?",
    source: "Regional Azure retail meters and your license assumptions",
    how: ["Compare hourly F capacity with one-year and three-year reservations.", "Price tiered OneLake storage, disaster recovery and Spark autoscale.", "Count only additional Power BI licenses for your audience."],
    where: { href: "/fabric", label: "Calculate Fabric costs" },
  },
  {
    name: "Azure Virtual Desktop",
    answers: "What does it cost to deliver desktops and apps to employees and customers?",
    source: "Regional Azure retail rates in CAD and your operating assumptions",
    how: ["Size the internal and external host pools independently.", "Compare scheduled compute, commitments and persistent storage.", "Budget access, operations and a separate reserve."],
    where: { href: "/avd", label: "Calculate AVD costs" },
  },
  {
    name: "What-if sheets",
    answers: "What would this design cost, and which option is cheaper?",
    source: "Microsoft Retail Prices API (list prices)",
    how: ["Each line is matched to its retail meter in the chosen region.", "Hourly meters × 730 hours a month × quantity; usage meters × monthly usage.", "Then reservation, savings plan or Spot rates, Hybrid Benefit, Dev/Test and the customer's agreement discount."],
    where: { href: "/sheets", label: "What-if sheets" },
  },
  {
    name: "Refresh Azure pricing",
    answers: "How would current retail rates change my costs?",
    source: "Your saved costs and the Azure Retail Prices API",
    how: ["Compare monthly, annual and upfront totals before saving.", "Review each line. Unmatched charges keep their saved amounts.", "Confirm to update a what-if sheet in place or save a new version of a calculator estimate."],
    where: { href: "/guide#refresh", label: "How to review a price refresh" },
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
      "Meridian looks up rates for the selected region and currency, including embedding rates for document search.",
      "The optional MACC discount applies once to token charges after caching and Batch savings.",
      "Models with complete rates appear in order of monthly cost, lowest first.",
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
          <p>Use the <Link href="/guide#primary">original calculator export</Link> to check a customer estimate. Use <Link href="/guide#refresh">current retail rates</Link> to see how a change would affect the budget.</p>
        </div>
      </header>
      <ol className="engines-list">
        {ENGINES.map((engine, index) => (
          <li key={engine.name} className={`card pad engine-card${index === 0 ? " engine-primary" : ""}`}>
            <div className="engine-head">
              <h2>{engine.name}</h2>
              {index === 0 ? <span className="engine-badge">Saved baseline</span> : null}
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
