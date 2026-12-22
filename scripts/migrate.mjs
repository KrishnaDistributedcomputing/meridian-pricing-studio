import { readdir, readFile } from "node:fs/promises";
import pg from "pg";

// The app database: users, sheets, customers, feedback.
const appUrl = process.env.DATABASE_URL_UNPOOLED?.trim() || process.env.DATABASE_URL?.trim() || "";
// The Azure pricing context lives in its own database when PRICING_DATABASE_URL is set
// (for example Azure Database for PostgreSQL). Without it, its tables sit in the app database.
const pricingUrl = process.env.PRICING_DATABASE_URL?.trim() || appUrl;

let ran = false;
if (appUrl) {
  await apply("app", appUrl, ["migrations", "db/migrations", "db/canvas-migrations", "db/planning-migrations"], "schema_migrations", 7272741);
  ran = true;
}
if (pricingUrl) {
  await apply("pricing", pricingUrl, ["db/pricing-migrations"], "pricing_schema_migrations", 7272742);
  ran = true;
}
if (!ran) console.log("migrate: nothing to do");

async function apply(label, url, dirs, table, lock) {
  const files = (await Promise.all(dirs.map(listed))).flat();
  if (!files.length) return;
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await client.query("set lock_timeout = '60s'");
    await client.query("select pg_advisory_lock($1)", [lock]);
    await client.query(`create table if not exists ${table} (name text primary key, applied_at timestamptz not null default now())`);
    const done = new Set((await client.query(`select name from ${table}`)).rows.map((r) => r.name));
    for (const file of files.filter((f) => !done.has(f.name))) {
      await client.query("begin");
      try {
        await client.query(await readFile(file.path, "utf8"));
        await client.query(`insert into ${table} (name) values ($1)`, [file.name]);
        await client.query("commit");
        console.log(`migrate (${label}): applied ${file.name}`);
      } catch (error) {
        await client.query("rollback");
        throw error;
      }
    }
  } finally {
    await client.end();
  }
}

async function listed(dir) {
  return (await readdir(dir).catch(() => []))
    .filter((file) => file.endsWith(".sql"))
    .sort()
    .map((file) => ({ name: file, path: `${dir}/${file}` }));
}
