import { sql } from "@/lib/db";

export const dynamic = "force-dynamic";

// Keep this check cheap and independent of customer data and public pricing APIs.
export async function GET() {
  const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" };
  const revision = process.env.MERIDIAN_PACKAGE_REVISION ?? "";
  if (process.env.MERIDIAN_SCHEMA_MODE === "external" && process.env.DATABASE_URL?.trim() &&
      /^[a-f0-9]{40}$/.test(revision)) {
    try {
      const [row] = await sql<{ ready: boolean }>(
        `select current_user = 'meridian_runtime' and session_user = current_user
          and current_database() = 'meridian'
          and exists (select 1 from schema_migrations)
          and exists (select 1 from pricing_schema_migrations) as ready`,
      );
      if (row?.ready === true) return Response.json({ ready: true, revision }, { headers });
    } catch {
      // Do not expose configuration, driver errors or SQL to a public probe.
    }
  }
  return Response.json({ ready: false }, { status: 503, headers });
}
