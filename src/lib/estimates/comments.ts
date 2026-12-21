import { resolve, seesVersion } from "./access";
import { id, iso, type EstimateDb } from "./store-core";

/** Comments on saved estimates. */

export async function listComments(db: EstimateDb, actorId: string, estimateId: string) {
  const found = await resolve(db.query, actorId, estimateId);
  if (!found) return { ok: false as const, code: "denied", error: "That estimate is not available." };
  const rows = await db.query<{ id: string; body: string; version_number: number | null; author_id: string; author_name: string | null; created_at: string | Date }>(
    `select c.id, c.body, c.version_number, c.author_id,
            coalesce(nullif(u.display_name, ''), u.username, c.author_id) as author_name, c.created_at
     from saved_estimate_comments c
     left join users u on u.id = c.author_id
     where c.estimate_id = $1 and (c.version_number is null or $2::int[] is null or c.version_number = any($2::int[]))
     order by c.created_at desc, c.id desc
     limit 200`,
    [estimateId, found.access.versions === "all" ? null : found.access.versions],
  );
  return {
    ok: true as const,
    comments: rows.map((row) => ({
      id: row.id,
      body: row.body,
      versionNumber: row.version_number,
      authorName: row.author_name ?? row.author_id,
      mine: row.author_id === actorId,
      createdAt: iso(row.created_at),
    })),
  };
}

/** Anyone who can see an import may comment on it; the imported data itself never changes. */
export async function addComment(db: EstimateDb, actorId: string, estimateId: string, input: { body?: unknown; version?: unknown }) {
  const found = await resolve(db.query, actorId, estimateId);
  if (!found) return { ok: false as const, code: "denied", error: "That estimate is not available." };
  const body = typeof input.body === "string" ? input.body.trim().slice(0, 2000) : "";
  if (!body) return { ok: false as const, code: "invalid", error: "Write a comment first." };
  const version = typeof input.version === "number" && Number.isInteger(input.version) && seesVersion(found.access, input.version) ? input.version : null;
  await db.query(
    `insert into saved_estimate_comments (id, estimate_id, version_number, author_id, body) values ($1, $2, $3, $4, $5)`,
    [id(), estimateId, version, actorId, body],
  );
  return { ok: true as const };
}

/** Authors remove their own comments. */
export async function deleteComment(db: EstimateDb, actorId: string, estimateId: string, commentId: string) {
  const found = await resolve(db.query, actorId, estimateId);
  if (!found) return { ok: false as const, code: "denied", error: "That estimate is not available." };
  const rows = await db.query(`delete from saved_estimate_comments where id = $1 and estimate_id = $2 and author_id = $3 returning id`, [commentId, estimateId, actorId]);
  if (!rows[0]) return { ok: false as const, code: "denied", error: "You can only remove your own comments." };
  return { ok: true as const };
}
