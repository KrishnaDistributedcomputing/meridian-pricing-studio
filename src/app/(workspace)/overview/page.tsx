import type { Metadata } from "next";
import { OverviewDashboard } from "@/components/overview-dashboard";
import { pageMeta } from "@/lib/agent/site";

export const metadata: Metadata = pageMeta({
  path: "/overview",
  title: "Workspace overview — Meridian",
  description: "Saved Azure estimates, catalog coverage, and Retail Prices API status inside the Meridian workspace.",
});

export default function OverviewPage() {
  return <OverviewDashboard />;
}
