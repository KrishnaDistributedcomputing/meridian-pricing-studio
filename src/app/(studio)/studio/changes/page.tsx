import Link from "next/link";
import { ChangeRegister } from "@/components/calculator/change-register";

export const metadata = { title: "Project change control" };

export default async function ChangesPage({ searchParams }: { searchParams: Promise<{ sheetId?: string }> }) {
  const { sheetId } = await searchParams;
  const id = typeof sheetId === "string" && /^[a-zA-Z0-9_-]{1,80}$/.test(sheetId) ? sheetId : "";
  return (
    <div className="page">
      <h1>Project change control</h1>
      <p>Link a request to a saved <Link href="/sheets">what-if sheet</Link> or start from <Link href="/studio/calculator">cost modeling</Link> with a proposed Azure estimate.</p>
      <ChangeRegister key={id} initialSheetId={id} />
    </div>
  );
}
