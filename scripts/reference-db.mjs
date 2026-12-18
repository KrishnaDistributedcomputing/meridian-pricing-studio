/**
 * Writes Azure reference data straight into the app database, for the sync scripts.
 * Uses DATABASE_URL_UNPOOLED or DATABASE_URL; returns false when neither is set.
 */
import pg from "pg";

const url = () => process.env.DATABASE_URL_UNPOOLED?.trim() || process.env.DATABASE_URL?.trim() || "";

export function databaseConfigured() {
  return url() !== "";
}

async function withClient(fn) {
  const client = new pg.Client({ connectionString: url() });
  await client.connect();
  try {
    await client.query("begin");
    const result = await fn(client);
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }
}

async function recordRun(client, kind, source, rows) {
  await client.query(
    `insert into ref_sync_runs (kind, ran_at, source, row_count) values ($1, now(), $2, $3)
     on conflict (kind) do update set ran_at = now(), source = excluded.source, row_count = excluded.row_count`,
    [kind, source, rows],
  );
}

/** Every VM size in the price list; sizes no longer listed are kept but marked out of the list. */
export async function saveVmSkuList(skus, source) {
  return withClient(async (client) => {
    await client.query(
      `insert into ref_vm_skus (sku, in_price_list, source, updated_at) select unnest($1::text[]), true, $2, now()
       on conflict (sku) do update set in_price_list = true, updated_at = now()`,
      [skus, source],
    );
    const retired = await client.query(`update ref_vm_skus set in_price_list = false, updated_at = now() where in_price_list and not (sku = any($1::text[]))`, [skus]);
    await recordRun(client, "vm-sku-list", source, skus.length);
    return { saved: skus.length, retired: retired.rowCount ?? 0 };
  });
}

/** Zone counts and logical -> physical zone mappings per region. Regions not already listed are skipped. */
export async function saveZones(regions, source) {
  return withClient(async (client) => {
    let updated = 0;
    for (const [id, info] of Object.entries(regions)) {
      const result = await client.query(`update ref_regions set zone_count = $2, source = $3, updated_at = now() where id = $1`, [id, info.zones.length, source]);
      if (!result.rowCount) continue;
      updated += 1;
      await client.query(`delete from ref_zone_mappings where region = $1`, [id]);
      for (const [logical, physical] of Object.entries(info.physical)) {
        await client.query(
          `insert into ref_zone_mappings (region, logical_zone, physical_zone, source) values ($1, $2, $3, $4)`,
          [id, Number(logical), physical, source],
        );
      }
    }
    await recordRun(client, "zones", source, updated);
    return { updated };
  });
}

/** Microsoft's per-size details (vCPU, memory, disks…) and where each size is offered. */
export async function saveVmSkuDetails(specs, fields, offered, regionNames, source) {
  return withClient(async (client) => {
    for (const [sku, row] of Object.entries(specs)) {
      const detail = Object.fromEntries(fields.map((field, index) => [field, row[index] ?? null]));
      const where = Object.fromEntries((offered[sku] ?? []).map((entry) => (Array.isArray(entry) ? [regionNames[entry[0]], entry[1].split("")] : [regionNames[entry], []])));
      await client.query(
        `insert into ref_vm_skus (sku, specs, offered, in_price_list, source, updated_at) values ($1, $2::jsonb, $3::jsonb, false, $4, now())
         on conflict (sku) do update set specs = excluded.specs, offered = excluded.offered, updated_at = now()`,
        [sku, JSON.stringify(detail), JSON.stringify(where), source],
      );
    }
    await recordRun(client, "vm-sku-details", source, Object.keys(specs).length);
    return { saved: Object.keys(specs).length };
  });
}
