import type { Metadata } from "next";
import { AiCosts } from "@/components/ai-costs";
import { pageMeta } from "@/lib/agent/site";

export const metadata: Metadata = pageMeta({
  path: "/ai",
  title: "Azure OpenAI token cost calculator — Meridian",
  description: "Compare Azure OpenAI models in Microsoft Foundry by region and currency. Estimate token charges with caching, Batch and an optional MACC discount, then save a quote.",
});

export default function AiPage() {
  return <AiCosts />;
}
