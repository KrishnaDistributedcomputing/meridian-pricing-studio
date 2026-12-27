import { test } from "node:test";
import assert from "node:assert/strict";
import { runtimeConnection } from "./runtime-config.mjs";

const url = "postgres://meridian_runtime:sample%40%2B%2F%3F%23%25@meridian-stage.postgres.database.azure.com:5432/meridian?sslmode=verify-full";
test("require a dedicated runtime login, Azure endpoint and verified TLS", () => {
  for (const DATABASE_URL of [url, url.replace("postgres:", "postgresql:")]) {
    assert.equal(runtimeConnection({ DATABASE_URL }), DATABASE_URL);
  }
  for (const DATABASE_URL of [
    "", url.replace("runtime", "admin"), url.replace("meridian_runtime", "meridianadmin"),
    url.replace(/:sample.*@/, ":@"), url.replace("sample", "%00"),
    url.replace("azure.com", "azure.com.invalid"), url.replace("5432", "6432"),
    url.replace("/meridian?", "/postgres?"), url.replace("verify-full", "require"),
    url + "&sslmode=disable", url + "&user=meridianadmin", url + "&options=-crole=other",
    url + "#fragment", url.replace("5432/", "5432/database/../")
  ]) assert.throws(() => runtimeConnection({ DATABASE_URL }));
  for (const key of ["PGUSER", "PGOPTIONS", "PGDATABASE", "PGSSLMODE", "PGPASSWORD", "PGHOST",
    "MERIDIAN_DB_ADMIN_PASSWORD", "PRICING_DATABASE_URL", "DATABASE_URL_UNPOOLED", "NODE_TLS_REJECT_UNAUTHORIZED"]) {
    assert.throws(() => runtimeConnection({DATABASE_URL:url,[key]:"0"}));
  }
});
