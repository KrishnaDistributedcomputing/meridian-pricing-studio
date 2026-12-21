import { notFound } from "next/navigation";
import { CalculatorBuilder } from "@/components/calculator/builder";
import { designFor } from "@/lib/architecture/catalog";
import { pageMeta } from "@/lib/agent/site";

type Props = { params: Promise<{ section?: string[] }> };

async function destination({ params }: Props) {
  const { section = [] } = await params;
  const id = section[0] || "";
  if (section.length > 1 || (id && id !== "demo" && !designFor(id))) notFound();
  return id;
}

export async function generateMetadata(props: Props) {
  const id = await destination(props);
  const design = designFor(id);
  return pageMeta({
    path: id ? "/calculator/" + id : "/calculator",
    title: (design?.title || (id === "demo" ? "Guided demo" : "Azure cost calculator")) + " · Meridian",
    description: design?.purpose || "Explore Azure architectures, compare costs and build a tagged estimate in Meridian.",
  });
}

// Uses the same signed-in layout and permissions as the original Studio route.
export default async function CalculatorLink(props: Props) {
  const id = await destination(props);
  return <CalculatorBuilder key={id} initialDesign={id === "demo" ? "" : id} startDemo={id === "demo"} />;
}
