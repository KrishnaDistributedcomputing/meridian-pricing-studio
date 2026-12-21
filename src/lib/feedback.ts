import "server-only";

import { randomBytes } from "node:crypto";
import { sql } from "./db";
import { hasOrg, orgId } from "./tenant";
import { FEEDBACK_STATUSES, sanitizeFeedback, type FeedbackCategory, type FeedbackItem, type FeedbackStatus } from "./feedback-core";

type Row = {
  id: string;
  product: FeedbackItem["product"];
  feedback_type: FeedbackItem["type"];
  category: FeedbackCategory;
  summary: string;
  details: string;
  service: string;
  sku: string;
  region: string;
  expected: string;
  sheet_id: string | null;
  page: string;
  status: FeedbackStatus;
  admin_note: string;
  author: string | null;
  org_name?: string | null;
  created_at: string;
  updated_at: string;
};

function toItem(row: Row): FeedbackItem {
  return {
    id: row.id,
    product: row.product,
    type: row.feedback_type,
    category: row.category,
    summary: row.summary,
    details: row.details,
    service: row.service,
    sku: row.sku,
    region: row.region,
    expected: row.expected,
    sheetId: row.sheet_id ?? "",
    page: row.page,
    status: row.status,
    adminNote: row.admin_note,
    author: row.author ?? "Deleted account",
    organization: row.org_name ?? "",
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

function selectFrom(source: "feedback" | "submitted") {
  return `select f.*, u.username as author, o.name as org_name from ${source} f
          left join users u on u.id = f.user_id left join organizations o on o.id = f.org_id`;
}
const SELECT = selectFrom("feedback");

export async function submitFeedback(userId: string, input: unknown): Promise<{ ok: true; item: FeedbackItem } | { ok: false; error: string }> {
  const parsed = sanitizeFeedback(input);
  if (!parsed.ok) return parsed;
  const f = parsed.feedback;
  const id = `fb_${randomBytes(12).toString("hex")}`;
  // Return the stored report and its attribution in the same statement.
  const rows = await sql<Row>(
    `with submitted as (
       insert into feedback (id, user_id, product, feedback_type, category, summary, details,
                             service, sku, region, expected, sheet_id, page, org_id)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
       returning *
     ) ${selectFrom("submitted")}`,
    [id, userId, f.product, f.type, f.category, f.summary, f.details,
      f.service, f.sku, f.region, f.expected, f.sheetId || null, f.page, hasOrg() ? orgId() : null],
  );
  return { ok: true, item: toItem(rows[0]) };
}

export async function listMyFeedback(userId: string): Promise<FeedbackItem[]> {
  const rows = await sql<Row>(`${SELECT} where f.user_id = $1 order by f.created_at desc limit 200`, [userId]);
  return rows.map(toItem);
}

export async function listAllFeedback(): Promise<FeedbackItem[]> {
  const rows = await sql<Row>(`${SELECT} order by case f.status when 'new' then 0 when 'planned' then 1 else 2 end, f.created_at desc limit 2000`);
  return rows.map(toItem);
}

export async function triageFeedback(id: string, input: unknown): Promise<{ ok: true; item: FeedbackItem } | { ok: false; error: string; status?: number }> {
  const source = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const status = FEEDBACK_STATUSES.includes(source.status as FeedbackStatus) ? (source.status as FeedbackStatus) : null;
  if (!status) return { ok: false, error: "Choose a status." };
  const note = typeof source.adminNote === "string" ? source.adminNote.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, "").trim().slice(0, 2000) : "";
  const rows = await sql<{ id: string }>("update feedback set status = $2, admin_note = $3, updated_at = now() where id = $1 returning id", [id, status, note]);
  if (!rows.length) return { ok: false, error: "Feedback not found.", status: 404 };
  const updated = await sql<Row>(`${SELECT} where f.id = $1`, [id]);
  return { ok: true, item: toItem(updated[0]) };
}
