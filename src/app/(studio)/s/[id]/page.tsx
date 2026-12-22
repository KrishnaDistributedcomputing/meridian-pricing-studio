import { Editor } from "@/components/editor";

export default async function SheetPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams:Promise<{view?:string}> }) {
  const { id } = await params;
  const view = (await searchParams).view;
  return <Editor id={id} initialView={view === "diagram" || view === "checklist" ? view : "bom"} />;
}
