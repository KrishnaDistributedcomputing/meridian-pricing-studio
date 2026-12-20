import "server-only";

import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import type pg from "pg";
import { createPool } from "../pg-pool";

/**
 * The pricing context has its own connection. Point PRICING_DATABASE_URL at an Azure Database
 * for PostgreSQL server (use ?sslmode=require) to keep it in a separate database on Azure.
 * Without it, the app database (DATABASE_URL) holds these tables; with neither, a separate
 * local embedded database is used, so local development behaves like production.
 */
const pricingUrl = process.env.PRICING_DATABASE_URL?.trim() || process.env.DATABASE_URL?.trim() || "";
const cache = globalThis as unknown as { pricingPool?: pg.Pool; pricingLocal?: Promise<PGlite> };

export function pricingDatabaseLabel(): "azure" | "app" | "local" {
  if (process.env.PRICING_DATABASE_URL?.trim()) return "azure";
  return process.env.DATABASE_URL?.trim() ? "app" : "local";
}

export async function pricingSql<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  if (pricingUrl) {
    cache.pricingPool ??= createPool({ connectionString: pricingUrl, max: 4, idleTimeoutMillis: 30_000 });
    return (await cache.pricingPool.query(text, params)).rows as T[];
  }
  cache.pricingLocal ??= startLocal().catch((error: unknown) => {
    cache.pricingLocal = undefined;
    throw error;
  });
  return (await (await cache.pricingLocal).query<T>(text, params)).rows;
}

async function startLocal(): Promise<PGlite> {
  const db = new PGlite(process.env.NODE_ENV === "production" ? undefined : ".pglite-pricing");
  await db.exec("create table if not exists pricing_schema_migrations (name text primary key)");
  const done = new Set((await db.query<{ name: string }>("select name from pricing_schema_migrations")).rows.map((row) => row.name));
  const files = (await readdir("db/pricing-migrations").catch(() => [] as string[])).filter((file) => file.endsWith(".sql")).sort();
  for (const file of files.filter((name) => !done.has(name))) {
    const migration = await readFile(`db/pricing-migrations/${file}`, "utf8");
    await db.transaction(async (tx) => {
      await tx.exec(migration);
      await tx.query("insert into pricing_schema_migrations (name) values ($1)", [file]);
    });
  }
  return db;
}
