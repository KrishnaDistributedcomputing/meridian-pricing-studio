import "server-only";

import { REGIONS, type AzureRegion } from "./azure/regions";
import { sql } from "./db";
import { bundledReference, type ReferenceData } from "./reference-core";

const TTL_MS = 10 * 60 * 1000;
const memo = globalThis as unknown as { referenceCache?: { at: number; data: Promise<ReferenceData> } };

async function load(): Promise<ReferenceData> {
  const [regions, mappings, skus, runs] = await Promise.all([
    sql<{ id: string; name: string; geography: AzureRegion["geography"]; featured: boolean; zone_count: number }>(
      "select id, name, geography, featured, zone_count from ref_regions order by geography, name",
    ),
    sql<{ region: string; logical_zone: number; physical_zone: string }>("select region, logical_zone, physical_zone from ref_zone_mappings"),
    sql<{ sku: string }>("select sku from ref_vm_skus where in_price_list order by sku"),
    sql<{ kind: string; ran_at: string | Date; source: string; row_count: number }>("select kind, ran_at, source, row_count from ref_sync_runs"),
  ]);
  if (!regions.length || !skus.length) return bundledReference();
  const zoneMappings: ReferenceData["zoneMappings"] = {};
  for (const row of mappings) (zoneMappings[row.region] ??= {})[String(row.logical_zone)] = row.physical_zone;
  // Seed migrations may predate new locations. Keep database-only locations
  // and all synced counts (including zero) without fabricating zone mappings.
  const byId = new Map(REGIONS.map(region => [region.id, region]));
  for (const row of regions) {
    const access = byId.get(row.id)?.access;
    byId.set(row.id, {
      id: row.id,
      name: row.name,
      geography: row.geography,
      ...(access ? { access } : {}),
      ...(row.featured ? { featured: true } : {}),
      ...(Number(row.zone_count) > 0 ? { zones: Number(row.zone_count) } : {}),
    });
  }
  return {
    regions: Array.from(byId.values()).sort((a, b) =>
      a.geography.localeCompare(b.geography, "en") || a.name.localeCompare(b.name, "en")),
    zoneMappings,
    vmSkus: skus.map((row) => row.sku),
    syncedAt: Object.fromEntries(runs.map((run) => [run.kind, { ranAt: new Date(run.ran_at).toISOString(), source: run.source, rows: Number(run.row_count) }])),
    from: "database",
  };
}

/** Azure reference data from the database, cached for ten minutes; the bundled copy if the database fails. */
export function getReference(): Promise<ReferenceData> {
  const now = Date.now();
  if (memo.referenceCache && now - memo.referenceCache.at < TTL_MS) return memo.referenceCache.data;
  const data = load().catch((error: unknown) => {
    console.error("reference data: falling back to the bundled copy", error);
    memo.referenceCache = undefined;
    return bundledReference();
  });
  memo.referenceCache = { at: now, data };
  return data;
}
