import { EstimateDetail } from "@/components/estimate-detail";

export default async function EstimateRoute({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ v?: string; refresh?: string; upload?: string }>;
}) {
  const { id } = await params;
  const { v, refresh, upload } = await searchParams;
  return <EstimateDetail key={id + ":" + (v ?? "") + ":" + (refresh ?? "") + ":" + (upload ?? "")} upload={upload === "1"} id={id} refresh={refresh} version={v ?? ""} />;
}
