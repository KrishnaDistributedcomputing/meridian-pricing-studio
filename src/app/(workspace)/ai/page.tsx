import type { Metadata } from "next";
import { AiCosts } from "@/components/ai-costs";
import { pageMeta } from "@/lib/agent/site";

export const metadata: Metadata = pageMeta({
  path: "/ai",
  title: "AI costs — Meridian",
  description: "What a generative AI workload costs a month on Azure OpenAI: tokens in and out, prompt caching, the Batch API and every model compared, from Microsoft's live list prices.",
});

export default function AiPage() {
  return <AiCosts />;
}
