import { vmRouteMarket, vmQuery, type VmQuery } from "@/lib/vm/market";
import type { Metadata } from "next";
import { permanentRedirect } from "next/navigation";
import { VmPage } from "@/components/vm-page";
import { pageMeta } from "@/lib/agent/site";
import { canonicalSku, getVmSpec } from "@/lib/vm/specs";
import { regionsForSku, SKU_REGIONS_AS_OF } from "@/lib/vm/sku-regions";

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
  searchParams: Promise<VmQuery>;
}) {
  const { sku } = await params;
  const paramsQuery = await searchParams;
  const market = vmRouteMarket(paramsQuery);
  const name = decodeURIComponent(sku);
  // One page per size: send other casings (/vm/standard_d4s_v5) to Azure's own name.
  const canonical = canonicalSku(name);
  if (canonical !== name) {
    permanentRedirect(`/vm/${encodeURIComponent(canonical)}${paramsQuery.region != null || paramsQuery.currency != null ? vmQuery(market) : ""}`);
  }
  return <VmPage key={name + vmQuery(market)} sku={name} initialMarket={market} offered={regionsForSku(getVmSpec(name).sku)} offeredAsOf={SKU_REGIONS_AS_OF} />;
}
