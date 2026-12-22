"use client";

import dynamic from "next/dynamic";
import { Suspense } from "react";
import { AuthPanel } from "./auth-panel";
import { CalculatorLink } from "./calculator-link";
import { isCalculator } from "@/lib/calculator-links";
import Link from "next/link";
import { CATALOG_ENTRY, CATALOG_TITLE } from "@/lib/catalog-links";
import { planningExamples } from "@/app/(studio)/assistant/examples";
import { usePathname, useSearchParams } from "next/navigation";

type Gate = { kicker: string; title: string; detail: string; points: string[] };

const STUDIO: Gate = {
  kicker: "New estimate",
  title: "Sign in to start an Azure estimate",
  detail: "Build an estimate for a customer from a sample architecture or a blank sheet, priced live from Microsoft's Retail Prices API.",
  points: [
    "Explore animated architectures for AI, apps, data and infrastructure",
    "Prices in the customer's currency and region, with their agreement discount applied",
    "Compare pay-as-you-go, reservations and savings plans line by line",
  ],
};

/** What each signed-in page is for, so a signed-out visitor knows what they are signing in to. */
export function gateFor(pathname: string): Gate {
  if (pathname === "/assistant") return {
    kicker: "Ask Meridian",
    title: "Sign in to plan an Azure workload",
    detail: "Describe a workload, check the agent’s assumptions and refine the result in your workspace.",
    points: [
      "Check line items, regional prices and missing costs",
      "Trace the network and security paths",
      "Review the proposed deployment steps and recovery checks",
    ],
  };
  if (pathname === "/studio" || pathname.startsWith("/studio/")) return STUDIO;
  if (pathname === "/overview") {
    return {
      kicker: "Customer overview",
      title: "Sign in to see your customers' Azure costs",
      detail: "Choose a customer to review their Azure costs.",
      points: ["Check costs from uploaded Azure Pricing Calculator exports", "Open saved customer sheets", "Start a new estimate with the customer’s terms"],
    };
  }
  if (pathname.startsWith("/s/")) {
    return {
      kicker: "Saved quotes",
      title: "Sign in to open your quote",
      detail: "Your quote is private to your organization unless you share it.",
      points: ["Review Azure price changes before updating the quote", "Share with a team or a read-only link", "Export for your customer"],
    };
  }
  if (pathname === "/estimates" || pathname.startsWith("/estimates/")) {
    return {
      kicker: "Calculator estimates",
      title: "Sign in to open your calculator estimates",
      detail: "Open your organization’s Azure Pricing Calculator exports and review their history.",
      points: [
        "Excel exports keep the prices recorded when you exported them",
        "For current prices, export again in Azure Pricing Calculator and choose Upload new version",
        "Review changes before saving and compare saved files under Versions",
      ],
    };
  }
  if (pathname === "/customers") return { kicker: "Customers", title: "Sign in to manage customers", detail: "Each customer's agreement, discount, currency and region, set once for every estimate.", points: [] };
  if (pathname === "/capacity") return { kicker: "Capacity requests", title: "Sign in to request capacity", detail: "Ask for capacity on a VM size and region, and track approvals against your quota.", points: [] };
  return { kicker: "Workspace", title: "Sign in to continue", detail: "This page holds your organization's private work.", points: [] };
}

const GuestFeedback = dynamic(() => import("./feedback-page").then(module => module.FeedbackPage));

export function SignInGate() {
  const pathname = usePathname() || "/studio";
  const query = useSearchParams();
  if (pathname === "/feedback") {
    return <Suspense fallback={<div className="page">Loading feedback…</div>}><GuestFeedback guest /></Suspense>;
  }
  if (isCalculator(pathname) && pathname !== "/studio/calculator") {
    const section = pathname.split("/")[2];
    return <div className="page sign-in-gate">
      <section className="card pad gate-card" style={{ width: "min(100%, 485px)", margin: "0 auto" }}>
        <div className="kicker">Meridian · Azure cost modeling</div>
        <h1>{section === "demo" ? "Guided demo" : section ? "Architecture costs" : "Azure cost calculator"}</h1>
        <p>Sign in to open this {section ? "example" : "calculator"} in your own workspace. Shared links leave private estimates out.</p>
        <CalculatorLink section={section} />
        <div id="calculator-sign-in" style={{ scrollMarginTop: 84 }}><AuthPanel next={pathname} /></div>
      </section>
    </div>;
  }
  const gate = gateFor(pathname);
  // Carry just the public preset across authentication, never a raw prompt or a customer ID.
  const examples = query.getAll("example");
  const preset = pathname === "/assistant" && examples.length === 1 && planningExamples.some(item => item.id === examples[0]);
  const next = encodeURIComponent(preset ? pathname + "?example=" + examples[0] : pathname);
  return (
    <div className="page sign-in-gate">
      <section className="card pad gate-card">
        <div className="kicker">{gate.kicker}</div>
        <h1>{gate.title}</h1>
        <p>{gate.detail}</p>
        {gate.points.length ? (
          <ul className="gate-points">
            {gate.points.map((point) => <li key={point}>{point}</li>)}
          </ul>
        ) : null}
        <div className="btn-row">
          <Link className="btn primary" href={`/login?next=${next}`}>Sign in</Link>
          <Link className="btn quiet" href={`/login?mode=create&next=${next}`}>Create a free account</Link>
        </div>
      </section>
      <section className="gate-open" aria-labelledby="gate-open">
        <h2 id="gate-open">Open without an account</h2>
        <div className="gate-links">
          {pathname === "/assistant" && <Link href="/agents" className="card pad"><strong>Connect an agent</strong><span>Test the public MCP tools without signing in.</span></Link>}
          <Link href={CATALOG_ENTRY} className="card pad"><strong>{CATALOG_TITLE}</strong><span>Compare Azure rates by region, unit and purchase option.</span></Link>
          <Link href="/guide" className="card pad"><strong>Pricing guide</strong><span>How Azure charges, reservations and savings plans.</span></Link>
          <Link href="/compare/Standard_D4s_v5-vs-Standard_D8s_v5" className="card pad"><strong>Compare VM sizes</strong><span>Two sizes side by side, with every price option.</span></Link>
        </div>
      </section>
    </div>
  );
}
