import { EstimateDetail } from "@/components/estimate-detail";

export default async function EstimateRoute({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ v?: string }>;
}) {
  const { id } = await params;
  const { v } = await searchParams;
  return <EstimateDetail id={id} version={v ?? ""} />;
}
