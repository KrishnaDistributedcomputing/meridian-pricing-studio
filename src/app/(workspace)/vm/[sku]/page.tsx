import type { Metadata } from "next";
import { VmPage } from "@/components/vm-page";
import { pageMeta } from "@/lib/agent/site";
import { getVmSpec } from "@/lib/vm/specs";

export async function generateMetadata({ params }: { params: Promise<{ sku: string }> }): Promise<Metadata> {
  const sku = decodeURIComponent((await params).sku);
  const spec = getVmSpec(sku);
  return pageMeta({
    path: `/vm/${encodeURIComponent(spec.sku)}`,
    title: `${spec.sku} — Azure VM price`,
    description: `${spec.computeNote}. ${spec.vcpus} vCPU and ${spec.memoryGiB} GiB, with regional retail prices from Microsoft's Azure Retail Prices API.`,
  });
}

export default async function VmRoute({
  params,
  searchParams,
}: {
  params: Promise<{ sku: string }>;
  searchParams: Promise<{ region?: string }>;
}) {
  const { sku } = await params;
  const { region } = await searchParams;
  return <VmPage sku={decodeURIComponent(sku)} focusRegion={region ?? ""} />;
}
