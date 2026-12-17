import type { Metadata } from "next";
import { Landing } from "@/components/landing";
import { pageMeta } from "@/lib/agent/site";

export const metadata: Metadata = pageMeta({
  path: "/",
  title: "Meridian — Azure Pricing Calculator & FinOps Studio",
  description: "Price Azure virtual machines, reservations, savings plans, and project bills of materials from Microsoft's public Retail Prices API.",
});

export default function LandingPage() {
  return <Landing />;
}
