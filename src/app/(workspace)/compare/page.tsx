import { vmRouteMarket, vmQuery, type VmQuery } from "@/lib/vm/market";
import { redirect } from "next/navigation";

export default async function CompareIndex({ searchParams }: { searchParams: Promise<VmQuery> }) {
  const query = await searchParams;
  redirect("/compare/Standard_D4s_v5-vs-Standard_D8s_v5" + (query.region != null || query.currency != null ? vmQuery(vmRouteMarket(query)) : ""));
}
