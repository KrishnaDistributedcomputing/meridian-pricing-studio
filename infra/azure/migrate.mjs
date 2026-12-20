// Run on an approved, isolated deployment host. Never package this entry point.
import { readFile } from "node:fs/promises";
import pg from "pg";

const host = process.argv[2] ?? "";
const admin = process.env.MERIDIAN_DB_ADMIN_PASSWORD;
const runtime = process.env.MERIDIAN_DB_RUNTIME_PASSWORD;
if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]\.postgres\.database\.azure\.com$/.test(host) ||
    !admin || !runtime || runtime.length < 24 || runtime === admin || process.env.PRICING_DATABASE_URL) {
  console.error("Provide the exact flexible server DNS name and distinct deployment and runtime credentials for a dedicated database.");
  process.exit(2);
}
const url = new URL("postgres://meridianadmin@" + host + ":5432/meridian?sslmode=verify-full");
url.password = encodeURIComponent(admin);
const config = { connectionString: url.href, connectionTimeoutMillis: 20000 };

try {
  process.env.DATABASE_URL_UNPOOLED = url.href;
  await import("../../scripts/migrate.mjs");
  delete process.env.DATABASE_URL_UNPOOLED;
  const client = new pg.Client(config);
  await client.connect();
  try {
    await client.query("begin");
    await client.query("select pg_advisory_xact_lock(7272741)");
    await client.query("set local search_path = pg_catalog, public");
    await client.query(await readFile(new URL("./runtime.sql", import.meta.url), "utf8"));
    // A parameterized value keeps the password out of SQL text and process arguments.
    await client.query("select set_config('meridian.runtime_password', $1, true)", [runtime]);
    await client.query(`do $login$ begin
      execute format('alter role meridian_runtime password %L', current_setting('meridian.runtime_password'));
    end $login$`);
    await client.query("commit");
  } finally {
    await client.end(); // Also aborts any incomplete transaction.
  }
  url.username = "meridian_runtime";
  url.password = encodeURIComponent(runtime);
  const probe = new pg.Client({ ...config, connectionString: url.href });
  await probe.connect();
  try {
    await probe.query("select id from users limit 0");
    await probe.query("select id from pc_builds limit 0");
    console.log("Migration and runtime read checks passed.");
  } finally {
    await probe.end();
  }
} catch (error) {
  const code = /^[0-9A-Z]{5}$/.test(error.code) ? error.code : "unavailable";
  console.error("Migration failed. Review connectivity, credentials and grant prerequisites. SQLSTATE", code);
  process.exitCode = 1;
}
