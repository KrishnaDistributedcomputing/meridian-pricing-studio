import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { QuoteView } from "@/components/quote";
import { PrintButton } from "@/components/print-button";
import { userFromToken } from "@/lib/auth";
import { getSheet } from "@/lib/sheets";
import { getCustomer } from "@/lib/customers";

export const dynamic = "force-dynamic";

export default async function PrintQuotePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const jar = await cookies();
  const user = await userFromToken(jar.get("meridian_session")?.value);
  if (!user) redirect(`/login?next=/s/${id}/quote`);
  const sheet = await getSheet(id, user.id);
  if (!sheet) notFound();
  const customer = sheet.document.clientId ? await getCustomer(sheet.document.clientId) : null;
  return (
    <div className="page">
      <div className="no-print btn-row" style={{ marginBottom: 16 }}>
        <PrintButton />
        <a className="btn quiet" href={`/api/sheets/${id}/csv`}>Download CSV</a>
      </div>
      <QuoteView document={sheet.document} customer={customer} />
    </div>
  );
}
