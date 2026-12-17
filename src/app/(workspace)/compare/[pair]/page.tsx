import type { Metadata } from "next";
import { ComparePage } from "@/components/compare-page";
import { pageMeta } from "@/lib/agent/site";

export async function generateMetadata({ params }: { params: Promise<{ pair: string }> }): Promise<Metadata> {
  const pair = decodeURIComponent((await params).pair);
  return pageMeta({
    path: `/compare/${encodeURIComponent(pair)}`,
    title: `${pair.replace(/-vs-/g, " vs ")} — Azure VM comparison`,
    description: `Side-by-side hardware and retail price context for ${pair.replace(/-vs-/g, " and ")}.`,
  });
}

export default async function CompareRoute({ params }: { params: Promise<{ pair: string }> }) {
  const { pair } = await params;
  return <ComparePage pair={decodeURIComponent(pair)} />;
}
