import "server-only";

import { sql } from "../db";
import { fetchPage } from "./client";
import { buildRetailUrl } from "./url";

export type CatalogService = { serviceFamily: string; serviceName: string; seenCount: number };
export type CatalogProgress = {
  pagesDone: number;
  itemsSeen: number;
  serviceCount: number;
  complete: boolean;
  error: string | null;
  updatedAt: string | null;
};

let crawling = false;

export async function listServices(query = ""): Promise<{ services: CatalogService[]; progress: CatalogProgress }> {
  const needle = `%${query.trim().replace(/[%_]/g, "")}%`;
  const services = query.trim()
    ? await sql<CatalogService>(
        `select s.service_family as "serviceFamily", s.service_name as "serviceName", s.seen_count as "seenCount"
         from catalog_services s
         where s.service_name ilike $1
            or s.service_family ilike $1
            or exists (
              select 1 from catalog_products p
              where p.service_name = s.service_name and p.product_name ilike $1
            )
         order by s.service_family, s.service_name
         limit 400`,
        [needle],
      )
    : await sql<CatalogService>(
        `select service_family as "serviceFamily", service_name as "serviceName", seen_count as "seenCount"
         from catalog_services
         order by service_family, service_name
         limit 800`,
      );
  return { services, progress: await catalogProgress() };
}

export async function listProducts(serviceName: string, query = ""): Promise<string[]> {
  const needle = `%${query.trim().replace(/[%_]/g, "")}%`;
  const rows = query.trim()
    ? await sql<{ product_name: string }>(
        `select product_name from catalog_products
         where service_name = $1 and product_name ilike $2
         order by product_name limit 200`,
        [serviceName, needle],
      )
    : await sql<{ product_name: string }>(
        `select product_name from catalog_products where service_name = $1 order by product_name limit 200`,
        [serviceName],
      );
  return rows.map((row) => row.product_name);
}

export async function catalogProgress(): Promise<CatalogProgress> {
  const rows = await sql<{
    pages_done: number;
    items_seen: number;
    service_count: number;
    complete: boolean;
    error: string | null;
    updated_at: string | null;
  }>("select pages_done, items_seen, service_count, complete, error, updated_at from catalog_state where id = 1");
  const row = rows[0];
  if (!row) {
    return { pagesDone: 0, itemsSeen: 0, serviceCount: 0, complete: false, error: null, updatedAt: null };
  }
  return {
    pagesDone: Number(row.pages_done),
    itemsSeen: Number(row.items_seen),
    serviceCount: Number(row.service_count),
    complete: Boolean(row.complete),
    error: row.error,
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
  };
}

/** Walk a few pages of the unfiltered retail catalog and store every service and product name. */
export async function crawlCatalog(maxPages = 3): Promise<CatalogProgress> {
  if (crawling) return catalogProgress();
  crawling = true;
  try {
    const state = await ensureState();
    if (state.complete) return catalogProgress();
    let url = state.next_link || buildRetailUrl(undefined, "USD");
    let pages = 0;
    let itemsSeen = Number(state.items_seen) || 0;
    let pagesDone = Number(state.pages_done) || 0;
    while (url && pages < maxPages) {
      const page = await fetchPage(url);
      await rememberPage(page.items);
      itemsSeen += page.items.length;
      pagesDone += 1;
      pages += 1;
      url = page.next ?? "";
      if (!page.next) {
        await sql(
          `update catalog_state
           set next_link = null, pages_done = $1, items_seen = $2, service_count = (select count(*) from catalog_services),
               complete = true, updated_at = now(), error = null
           where id = 1`,
          [pagesDone, itemsSeen],
        );
        return catalogProgress();
      }
    }
    await sql(
      `update catalog_state
       set next_link = $1, pages_done = $2, items_seen = $3, service_count = (select count(*) from catalog_services),
           complete = false, updated_at = now(), error = null
       where id = 1`,
      [url, pagesDone, itemsSeen],
    );
    return catalogProgress();
  } catch (error) {
    const message = error instanceof Error ? error.message : "Catalog scan failed";
    await sql(`update catalog_state set error = $1, updated_at = now() where id = 1`, [message]).catch(() => undefined);
    return catalogProgress();
  } finally {
    crawling = false;
  }
}

async function ensureState(): Promise<{ next_link: string | null; items_seen: number; pages_done: number; complete: boolean }> {
  await sql(
    `insert into catalog_state (id, next_link, pages_done, items_seen, service_count, complete)
     values (1, null, 0, 0, 0, false)
     on conflict (id) do nothing`,
  );
  const rows = await sql<{ next_link: string | null; items_seen: number; pages_done: number; complete: boolean }>(
    "select next_link, items_seen, pages_done, complete from catalog_state where id = 1",
  );
  return rows[0];
}

async function rememberPage(items: { serviceFamily?: string; serviceName?: string; productName?: string; armRegionName?: string; location?: string }[]) {
  const services = new Map<string, { family: string; name: string; count: number }>();
  const products = new Set<string>();
  const regions = new Map<string, string>();
  for (const item of items) {
    const family = (item.serviceFamily || "Other").trim();
    const name = (item.serviceName || "").trim();
    if (!name) continue;
    const key = `${family}\u0000${name}`;
    const current = services.get(key) ?? { family, name, count: 0 };
    current.count += 1;
    services.set(key, current);
    if (item.productName) products.add(`${family}\u0000${name}\u0000${item.productName}`);
    if (item.armRegionName) regions.set(item.armRegionName, item.location || item.armRegionName);
  }
  for (const service of services.values()) {
    await sql(
      `insert into catalog_services (service_family, service_name, seen_count)
       values ($1, $2, $3)
       on conflict (service_family, service_name)
       do update set seen_count = catalog_services.seen_count + excluded.seen_count`,
      [service.family, service.name, service.count],
    );
  }
  for (const product of products) {
    const [family, name, productName] = product.split("\u0000");
    await sql(
      `insert into catalog_products (service_family, service_name, product_name)
       values ($1, $2, $3)
       on conflict (service_name, product_name) do nothing`,
      [family, name, productName],
    );
  }
  for (const [id, location] of regions) {
    if (!/^[a-z0-9]+$/.test(id)) continue;
    await sql(
      `insert into catalog_regions (arm_region_name, location) values ($1, $2)
       on conflict (arm_region_name) do update set location = excluded.location`,
      [id, location],
    );
  }
}
