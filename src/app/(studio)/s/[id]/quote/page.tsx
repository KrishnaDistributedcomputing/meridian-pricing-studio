import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { QuoteView } from "@/components/quote";
import { PrintButton } from "@/components/print-button";
import { userFromToken } from "@/lib/auth";
import { getSheet } from "@/lib/sheets";
import { getCustomer } from "@/lib/customers";
import { runInOrg } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function PrintQuotePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const jar = await cookies();
  const user = await userFromToken(jar.get("meridian_session")?.value);
  if (!user) redirect(`/login?next=/s/${id}/quote`);
  if (!user.orgId) redirect("/welcome");
  const { sheet, customer } = await runInOrg(user.orgId, async () => {
    const found = await getSheet(id, user.id);
    return { sheet: found, customer: found?.document.clientId ? await getCustomer(found.document.clientId) : null };
  });
  if (!sheet) notFound();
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
