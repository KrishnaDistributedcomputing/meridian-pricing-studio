import { EstimateDetail } from "@/components/estimate-detail";

export default async function EstimateRoute({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ v?: string; refresh?: string }>;
}) {
  const { id } = await params;
  const { v, refresh } = await searchParams;
  return <EstimateDetail key={id + ":" + (v ?? "") + ":" + (refresh ?? "")} id={id} refresh={refresh} version={v ?? ""} />;
}
