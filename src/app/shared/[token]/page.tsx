import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PrintButton } from "@/components/print-button";
import { QuoteView } from "@/components/quote";
import { sheetFromToken } from "@/lib/sheets";

export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" };

export const dynamic = "force-dynamic";

function shareExpiry(value: string): string {
  return new Date(value).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
}

export default async function SharedPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const sheet = await sheetFromToken(token);
  if (!sheet) notFound();
  return (
    <main>
      <div className="no-print page" style={{ paddingBottom: 0 }}>
        <div className="btn-row">
          <PrintButton />
          <a className="btn quiet" href={`/api/shared/${token}/csv`}>Download CSV</a>
        </div>
      </div>
      <QuoteView document={sheet.document} shareNote={`Read-only quote. This link stops working on ${shareExpiry(sheet.expiresAt)}. The owner can revoke it sooner.`} />
    </main>
  );
}
