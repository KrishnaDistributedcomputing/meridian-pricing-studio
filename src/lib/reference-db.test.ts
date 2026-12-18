import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";

describe("reference data migration", () => {
  it("seeds every region with its zone count and the full VM size list", async () => {
    const db = new PGlite();
    await db.exec(await readFile("db/migrations/020_reference_data.sql", "utf8"));
    const regions = await db.query<{ id: string; zone_count: number }>("select id, zone_count from ref_regions");
    const zones = Object.fromEntries(regions.rows.map((row) => [row.id, Number(row.zone_count)]));
    expect(zones.eastus2).toBe(4);
    expect(zones.northcentralus).toBe(3);
    expect(zones.canadaeast).toBe(0);
    const skus = await db.query<{ count: number }>("select count(*)::int as count from ref_vm_skus where in_price_list");
    expect(skus.rows[0].count).toBeGreaterThan(2000);
    // Applying it again changes nothing.
    await db.exec(await readFile("db/migrations/020_reference_data.sql", "utf8"));
    expect((await db.query("select * from ref_regions")).rows).toHaveLength(regions.rows.length);
    await db.close();
  });
});
