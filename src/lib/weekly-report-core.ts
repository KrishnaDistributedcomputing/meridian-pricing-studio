import { formatMoney } from "./format";

export type WeeklyData = {
  orgName: string;
  estimates: { count: number; monthly: number; currency: string };
  changedEstimates: { name: string; monthly: number; currency: string }[];
  changedSheets: string[];
  awaiting: { title: string; monthly: number | null }[];
  approved: { title: string; monthly: number | null }[];
};

/** The weekly summary as plain text. */
export function weeklyReportText(data: WeeklyData, siteUrl: string): { subject: string; text: string } {
  const money = (value: number | null, currency = "USD") => (value == null ? "price not set" : `${formatMoney(value, currency)} a month`);
  const list = (items: string[], none: string) => (items.length ? items.slice(0, 10).map((item) => `• ${item}`).concat(items.length > 10 ? [`• and ${items.length - 10} more`] : []) : [none]);
  const text = [
    `Weekly summary for ${data.orgName}`,
    "",
    `Calculator estimates: ${data.estimates.count}, ${money(data.estimates.monthly, data.estimates.currency)} in total.`,
    "",
    "Calculator estimates changed this week:",
    ...list(data.changedEstimates.map((item) => `${item.name}: ${money(item.monthly, item.currency)}`), "None."),
    "",
    "What-if sheets changed this week:",
    ...list(data.changedSheets, "None."),
    "",
    "Capacity requests awaiting approval:",
    ...list(data.awaiting.map((item) => `${item.title}: ${money(item.monthly)}`), "None."),
    "",
    "Capacity requests approved this week:",
    ...list(data.approved.map((item) => `${item.title}: ${money(item.monthly)}`), "None."),
    "",
    `Open Meridian: ${siteUrl}/overview`,
    "You get this email because you turned on the weekly summary on the Organization page. Turn it off there.",
  ].join("\n");
  const subject = `Meridian weekly summary: ${data.orgName}`;
  return { subject, text };
}
