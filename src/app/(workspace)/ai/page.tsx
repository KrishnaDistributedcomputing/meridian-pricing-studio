import type { Metadata } from "next";
import { AiCosts } from "@/components/ai-costs";
import { pageMeta } from "@/lib/agent/site";

export const metadata: Metadata = pageMeta({
  path: "/ai",
  title: "Azure OpenAI token cost calculator — Meridian",
  description: "Estimate monthly Azure OpenAI costs by model, region, request volume, token usage and prompt caching. Compare supported models and sign in to save a quote.",
});

export default function AiPage() {
  return <AiCosts />;
}
