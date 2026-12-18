import type { Metadata } from "next";
import { Suspense } from "react";
import { OverviewDashboard } from "@/components/overview-dashboard";
import { pageMeta } from "@/lib/agent/site";

export const metadata: Metadata = pageMeta({
  path: "/overview",
  title: "Customer overview — Meridian",
  description: "Each customer's Azure run rate, pricing sheets and calculator imports, with one-click new estimates.",
});

export default function OverviewPage() {
  return (
    <Suspense fallback={<div className="page overview-page"><p className="muted">Loading…</p></div>}>
      <OverviewDashboard />
    </Suspense>
  );
}
