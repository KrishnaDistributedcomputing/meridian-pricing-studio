import "server-only";

import type { EstimateDocument } from "./pricing/types";
import { costSheet } from "./pricing/engine";
import { formatMoney } from "./format";
import { regionLabel } from "./azure/regions";

export function smtpConfigured(): boolean {
  return Boolean(process.env.SMTP_HOST?.trim());
}

export function executiveSummary(doc: EstimateDocument, shareUrl?: string): { subject: string; text: string } {
  const cost = costSheet(doc);
  const lines = doc.items.slice(0, 12).map((line, index) => {
    const row = cost.lines[index];
    return `• ${line.role} — ${formatMoney(row.monthly, doc.currency)} / month`;
  });
  const more = doc.items.length > 12 ? `\n• ${doc.items.length - 12} more lines are on the what-if sheet.` : "";
  const subject = `${doc.name} — ${formatMoney(cost.monthly, doc.currency)} / month`;
  const text = [
    doc.name,
    [doc.clientName, doc.projectName].filter(Boolean).join(" · "),
    "",
    `Upfront ${formatMoney(cost.upfront, doc.currency)}`,
    `Monthly ${formatMoney(cost.monthly, doc.currency)}`,
    `Annual ${formatMoney(cost.annual, doc.currency)}`,
    `3-year total ${formatMoney(cost.tco3y, doc.currency)}`,
    "",
    `${doc.items.length} lines · ${regionLabel(doc.defaultRegion)} · ${doc.currency}`,
    doc.eaDiscountPct ? `Enterprise discount ${doc.eaDiscountPct}% is included in these totals.` : "",
    "",
    ...lines,
    more,
    shareUrl ? `\nOpen the quote: ${shareUrl}\nThis link expires 90 days after it was created.` : "",
    "",
    "Rates come from Microsoft's Azure Retail Prices API. USD is the authoritative retail currency.",
  ]
    .filter((line) => line !== "")
    .join("\n");
  return { subject, text };
}

export async function sendSummary(input: { to: string[]; subject: string; text: string }): Promise<{ sent: boolean; reason?: string }> {
  const host = process.env.SMTP_HOST?.trim();
  if (!host) return { sent: false, reason: "smtp-not-configured" };
  const port = Number(process.env.SMTP_PORT || 587);
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_AUTH_SECRET?.trim();
  const from = process.env.SMTP_FROM?.trim() || user;
  if (!from) return { sent: false, reason: "smtp-from-missing" };
  const recipients = input.to.map((address) => address.trim()).filter(Boolean).slice(0, 10);
  if (!recipients.length) return { sent: false, reason: "no-recipients" };
  const nodemailer = await import("nodemailer");
  const transport = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: user ? { user, pass } : undefined,
  });
  const delivery = await transport.sendMail({
    from,
    to: recipients.join(", "),
    subject: input.subject.slice(0, 200),
    text: input.text.slice(0, 8000),
  });
  if (delivery.rejected?.length) return {sent: false, reason: "recipient-rejected"};
  return { sent: true };
}
