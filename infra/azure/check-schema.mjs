// Packaged in scripts/ by package.sh. External migrations must finish before release.
import { readFile, readdir } from "node:fs/promises";
import pg from "pg";
import { runtimeConnection } from "./runtime-config.mjs";

try {
  const db = new pg.Client({ connectionString: runtimeConnection(process.env), connectionTimeoutMillis: 20000 });
  await db.connect();
  try {
    const login = await db.query(await readFile(new URL("./check-runtime.sql", import.meta.url), "utf8"));
    if (login.rowCount !== 1) throw new Error();
    for (const [query, dirs] of [
      ["select name from schema_migrations", ["migrations", "db/migrations"]],
      ["select name from pricing_schema_migrations", ["db/pricing-migrations"]],
    ]) {
      const applied = new Set((await db.query(query)).rows.map(row => row.name));
      for (const dir of dirs) {
        if ((await readdir(dir)).some(file => file.endsWith(".sql") && !applied.has(file))) throw new Error();
      }
    }
  } finally {
    await db.end();
  }
  console.log("Runtime database ready.");
} catch {
  console.error("Runtime database check failed. Verify the restricted login and apply any pending migrations on the deployment host.");
  process.exitCode = 1;
}
