// Run on an approved, isolated deployment host. Never package this entry point.
import { readFile, readdir } from "node:fs/promises";
import pg from "pg";
import { flexibleServer } from "./runtime-config.mjs";

const host = process.argv[2] ?? "";
const admin = process.env.MERIDIAN_DB_ADMIN_PASSWORD;
const runtime = process.env.MERIDIAN_DB_RUNTIME_PASSWORD;
if (!flexibleServer(host) || process.env.NODE_TLS_REJECT_UNAUTHORIZED === "0" ||
    !admin || !runtime || runtime.length < 24 || runtime === admin || process.env.PRICING_DATABASE_URL) {
  console.error("Provide the exact flexible server DNS name and distinct deployment and runtime credentials for a dedicated database.");
  process.exit(2);
}
const url = new URL("postgres://meridianadmin@" + host + ":5432/meridian?sslmode=verify-full");
url.password = encodeURIComponent(admin);
const config = { connectionString: url.href, connectionTimeoutMillis: 20000 };

try {
  // The portable migrator tolerates missing directories. A dedicated Azure
  // release must include every module and cannot alias two ledger entries.
  for (const dirs of [["migrations","db/migrations","db/canvas-migrations","db/planning-migrations"],["db/pricing-migrations"]]) {
    const seen = new Set();
    for (const dir of dirs) {
      const names = (await readdir(dir)).filter(name => name.endsWith(".sql"));
      if (!names.length || names.some(name => seen.has(name))) throw new Error("Incomplete or ambiguous migration inventory");
      for (const name of names) seen.add(name);
    }
  }
  const readiness = await readFile(new URL("./check-runtime.sql", import.meta.url), "utf8");
  try {
    process.env.DATABASE_URL_UNPOOLED = url.href;
    await import("../../scripts/migrate.mjs");
  } finally {
    delete process.env.DATABASE_URL_UNPOOLED;
  }
  const client = new pg.Client(config);
  await client.connect();
  try {
    await client.query("begin");
    await client.query("set local lock_timeout = '60s'");
    await client.query("select pg_advisory_xact_lock(7272741)");
    await client.query("select pg_advisory_xact_lock(7272742)");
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
    if ((await probe.query(readiness)).rowCount !== 1) throw new Error("Runtime grant mismatch");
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
