import "server-only";
import { sql } from "./db";
import { sendSummary, smtpConfigured } from "./email";
import { SITE_URL } from "./agent/site";
import { weeklyReportText, type WeeklyData } from "./weekly-report-core";

export async function weeklyReportSetting(orgId: string, userId: string): Promise<boolean> {
  const rows = await sql<{ weekly_report: boolean }>("select weekly_report from memberships where org_id = $1 and user_id = $2", [orgId, userId]);
  return rows[0]?.weekly_report === true;
}

export async function setWeeklyReport(orgId: string, userId: string, on: boolean): Promise<void> {
  await sql("update memberships set weekly_report = $3 where org_id = $1 and user_id = $2", [orgId, userId, on]);
}

async function gather(orgId: string, orgName: string): Promise<WeeklyData> {
  const latest = `select e.id, e.name, v.monthly_total, v.currency, e.updated_at
      from saved_estimates e join saved_estimate_versions v on v.estimate_id = e.id and v.version_number = e.current_version
     where e.org_id = $1 and e.status = 'active'`;
  const [totals, changed, sheets, awaiting, approved] = await Promise.all([
    sql<{ n: string; total: string | null; currency: string | null }>(`select count(*) as n, sum(monthly_total) as total, min(currency) as currency from (${latest}) x`, [orgId]),
    sql<{ name: string; monthly_total: string; currency: string }>(`${latest} and e.updated_at > now() - interval '7 days' order by e.updated_at desc limit 20`, [orgId]),
    sql<{ name: string }>("select name from sheets where org_id = $1 and updated_at > now() - interval '7 days' order by updated_at desc limit 20", [orgId]),
    sql<{ title: string; monthly_estimate: string | null }>("select title, monthly_estimate from capacity_requests where org_id = $1 and status = 'submitted' order by updated_at desc limit 20", [orgId]),
    sql<{ title: string; monthly_estimate: string | null }>("select title, monthly_estimate from capacity_requests where org_id = $1 and status = 'approved' and updated_at > now() - interval '7 days' order by updated_at desc limit 20", [orgId]),
  ]);
  const num = (value: string | null) => (value == null ? null : Number(value));
  return {
    orgName,
    estimates: { count: Number(totals[0]?.n ?? 0), monthly: Number(totals[0]?.total ?? 0), currency: totals[0]?.currency ?? "USD" },
    changedEstimates: changed.map((row) => ({ name: row.name, monthly: Number(row.monthly_total), currency: row.currency })),
    changedSheets: sheets.map((row) => row.name),
    awaiting: awaiting.map((row) => ({ title: row.title, monthly: num(row.monthly_estimate) })),
    approved: approved.map((row) => ({ title: row.title, monthly: num(row.monthly_estimate) })),
  };
}

/** Sends the weekly summary to every member who turned it on, one email per organization. */
export async function sendWeeklyReports(): Promise<{ orgs: number; sent: number; skipped?: string }> {
  if (!smtpConfigured()) return { orgs: 0, sent: 0, skipped: "smtp-not-configured" };
  const rows = await sql<{ org_id: string; org_name: string; email: string }>(
    `select m.org_id, o.name as org_name, u.email from memberships m
       join organizations o on o.id = m.org_id join users u on u.id = m.user_id
      where m.weekly_report and u.email <> '' order by m.org_id`,
  );
  const byOrg = new Map<string, { name: string; emails: string[] }>();
  for (const row of rows) {
    const entry = byOrg.get(row.org_id) ?? { name: row.org_name, emails: [] };
    entry.emails.push(row.email);
    byOrg.set(row.org_id, entry);
  }
  let sent = 0;
  for (const [orgId, entry] of byOrg) {
    const report = weeklyReportText(await gather(orgId, entry.name), SITE_URL);
    // One email per person, so addresses are never shared between members.
    for (const email of entry.emails) {
      const result = await sendSummary({ to: [email], ...report }).catch(() => ({ sent: false }));
      if (result.sent) sent += 1;
    }
  }
  return { orgs: byOrg.size, sent };
}
