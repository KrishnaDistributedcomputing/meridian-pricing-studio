import "server-only";

import { randomBytes } from "node:crypto";
import { fetchPage, selectCurrent } from "../azure/client";
import { buildRetailUrl } from "../azure/url";
import { pricingDatabaseLabel, pricingSql } from "./db";
import { GUIDES, GUIDES_VERSION, guideFor, type CostGuide } from "./guides";
import { describeModel, meterKey, serviceModels, toMeterRow, type MeterRow, type ServiceModel } from "./model";

/**
 * The reference sweep: every priced meter in East US, plus meters that are not tied to a
 * region. Together they cover the cost model of every service in the price list.
 */
export const SWEEP = ["armRegionName eq 'eastus'", "armRegionName eq ''", "armRegionName eq 'Global'"] as const;
export const REFERENCE_REGION = "eastus";

export type BuildStatus = {
  database: "azure" | "app" | "local";
  current: { id: string; finishedAt: string; services: number; meters: number } | null;
  building: { id: string; phase: number; phases: number; pages: number; items: number; startedAt: string; error: string | null } | null;
  guides: number;
};

type BuildRow = { id: string; phase: number; next_link: string | null; pages: number; items: number; started_at: string; finished_at: string | null; status: string; error: string | null };

export async function buildStatus(): Promise<BuildStatus> {
  await seedGuides();
  const [current] = await pricingSql<BuildRow & { services: string; meters: string }>(
    `select b.*, (select count(*) from pc_services s where s.build_id = b.id) as services,
            (select count(*) from pc_meters m where m.build_id = b.id) as meters
     from pc_builds b where b.status = 'current' order by b.finished_at desc limit 1`,
  );
  const [building] = await pricingSql<BuildRow>("select * from pc_builds where status = 'building' order by started_at desc limit 1");
  const [guides] = await pricingSql<{ n: string }>("select count(*) as n from pc_guides");
  return {
    database: pricingDatabaseLabel(),
    current: current ? { id: current.id, finishedAt: new Date(current.finished_at!).toISOString(), services: Number(current.services), meters: Number(current.meters) } : null,
    building: building
      ? { id: building.id, phase: Number(building.phase), phases: SWEEP.length, pages: Number(building.pages), items: Number(building.items), startedAt: new Date(building.started_at).toISOString(), error: building.error }
      : null,
    guides: Number(guides?.n ?? 0),
  };
}

let stepping = false;

/**
 * Advances the build by up to `maxPages` price-list pages, or until `budgetMs` runs out, so it
 * fits inside one serverless request. Call it repeatedly; it resumes where it stopped and swaps
 * the finished build in as current in one step.
 */
export async function buildStep(maxPages = 6, budgetMs = 45_000): Promise<BuildStatus> {
  if (stepping) return buildStatus();
  stepping = true;
  const started = Date.now();
  try {
    let [build] = await pricingSql<BuildRow>("select * from pc_builds where status = 'building' order by started_at desc limit 1");
    if (!build) {
      const id = `b_${new Date().toISOString().slice(0, 10).replace(/-/g, "")}_${randomBytes(4).toString("hex")}`;
      await pricingSql("insert into pc_builds (id, phase, next_link) values ($1, 0, $2)", [id, buildRetailUrl(SWEEP[0], "USD")]);
      [build] = await pricingSql<BuildRow>("select * from pc_builds where id = $1", [id]);
    }
    let phase = Number(build.phase);
    let url = build.next_link ?? "";
    let pages = 0;
    try {
      while (url && pages < maxPages && Date.now() - started < budgetMs) {
        const page = await fetchPage(url);
        const rows = selectCurrent(page.items).map(toMeterRow).filter((row): row is MeterRow => row !== null);
        await insertMeters(build.id, rows);
        pages += 1;
        url = page.next ?? "";
        if (!url && phase + 1 < SWEEP.length) {
          phase += 1;
          url = buildRetailUrl(SWEEP[phase], "USD");
        }
        await pricingSql("update pc_builds set phase = $2, next_link = $3, pages = pages + 1, items = items + $4, error = null where id = $1", [build.id, phase, url || null, page.items.length]);
      }
    } catch (error) {
      await pricingSql("update pc_builds set error = $2 where id = $1", [build.id, error instanceof Error ? error.message.slice(0, 300) : "Build step failed"]);
      return buildStatus();
    }
    if (!url) await finishBuild(build.id);
    return buildStatus();
  } finally {
    stepping = false;
  }
}

async function insertMeters(buildId: string, rows: MeterRow[]) {
  const unique = new Map<string, MeterRow>();
  for (const row of rows) unique.set(meterKey(row), row);
  const list = [...unique.values()];
  for (let offset = 0; offset < list.length; offset += 250) {
    const chunk = list.slice(offset, offset + 250);
    const values: unknown[] = [];
    const tuples = chunk.map((row, index) => {
      const base = index * 15;
      values.push(buildId, row.serviceName, row.serviceFamily, row.productName, row.skuName, row.meterName, row.unit, row.priceType, row.term, row.tierMin, row.region, row.retailUsd, row.sp1y, row.sp3y, row.armSku);
      return `(${Array.from({ length: 15 }, (_, column) => `$${base + column + 1}`).join(", ")})`;
    });
    await pricingSql(
      `insert into pc_meters (build_id, service_name, service_family, product_name, sku_name, meter_name, unit, price_type, term, tier_min, region, retail_usd, sp_1y_usd, sp_3y_usd, arm_sku)
       values ${tuples.join(", ")}
       on conflict (build_id, service_name, product_name, sku_name, meter_name, unit, price_type, term, tier_min, region)
       do update set retail_usd = excluded.retail_usd, sp_1y_usd = excluded.sp_1y_usd, sp_3y_usd = excluded.sp_3y_usd`,
      values,
    );
  }
}

async function finishBuild(buildId: string) {
  const rows = await pricingSql<{
    service_name: string; service_family: string; product_name: string; sku_name: string; meter_name: string; unit: string;
    price_type: string; term: string; tier_min: string; region: string; retail_usd: string; sp_1y_usd: string | null; sp_3y_usd: string | null; arm_sku: string;
  }>("select * from pc_meters where build_id = $1", [buildId]);
  const models = serviceModels(rows.map((row) => ({
    serviceName: row.service_name,
    serviceFamily: row.service_family,
    productName: row.product_name,
    skuName: row.sku_name,
    meterName: row.meter_name,
    unit: row.unit,
    priceType: row.price_type,
    term: row.term,
    tierMin: Number(row.tier_min),
    region: row.region,
    retailUsd: Number(row.retail_usd),
    sp1y: row.sp_1y_usd === null ? null : Number(row.sp_1y_usd),
    sp3y: row.sp_3y_usd === null ? null : Number(row.sp_3y_usd),
    armSku: row.arm_sku,
  })));
  for (const model of models) {
    await pricingSql(
      `insert into pc_services (build_id, service_name, service_family, meter_count, product_count, sku_count, units, pricing, regional)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       on conflict (build_id, service_name) do nothing`,
      [buildId, model.serviceName, model.serviceFamily, model.meterCount, model.productCount, model.skuCount, JSON.stringify(model.units), JSON.stringify(model.pricing), model.regional],
    );
  }
  // Swap in the new build, then drop older builds so the database holds one complete context.
  await pricingSql("update pc_builds set status = 'retired' where status = 'current'");
  await pricingSql("update pc_builds set status = 'current', finished_at = now(), next_link = null where id = $1", [buildId]);
  await pricingSql("delete from pc_builds where status in ('retired', 'failed')");
  await seedGuides(true);
}

/** Copies the written guide into the pricing database when it changes. */
async function seedGuides(force = false) {
  const [row] = await pricingSql<{ version: string }>("select version from pc_guides limit 1");
  if (!force && row?.version === GUIDES_VERSION) return;
  for (const guide of GUIDES) {
    await pricingSql(
      `insert into pc_guides (service_name, guide, version, updated_at) values ($1, $2, $3, now())
       on conflict (service_name) do update set guide = excluded.guide, version = excluded.version, updated_at = now()`,
      [guide.names[0], JSON.stringify(guide), GUIDES_VERSION],
    );
  }
}

// ---------- Reading ----------

export type ServiceContext = ServiceModel & { summary: string[]; hasGuide: boolean };

export async function listServiceContexts(query = ""): Promise<{ services: ServiceContext[]; builtAt: string | null }> {
  await seedGuides();
  const needle = `%${query.trim().replace(/[%_\\]/g, "").slice(0, 80)}%`;
  const rows = await pricingSql<{ service_name: string; service_family: string; meter_count: number; product_count: number; sku_count: number; units: unknown; pricing: unknown; regional: boolean; finished_at: string }>(
    `select s.*, b.finished_at from pc_services s join pc_builds b on b.id = s.build_id and b.status = 'current'
     where $1 = '%%' or s.service_name ilike $1 or s.service_family ilike $1
     order by s.service_family, s.service_name limit 600`,
    [needle],
  );
  return {
    services: rows.map((row) => toContext(row)),
    builtAt: rows[0]?.finished_at ? new Date(rows[0].finished_at).toISOString() : null,
  };
}

function parse<T>(value: unknown): T {
  return (typeof value === "string" ? JSON.parse(value) : value) as T;
}

function toContext(row: { service_name: string; service_family: string; meter_count: number; product_count: number; sku_count: number; units: unknown; pricing: unknown; regional: boolean }): ServiceContext {
  const model: ServiceModel = {
    serviceName: row.service_name,
    serviceFamily: row.service_family,
    meterCount: Number(row.meter_count),
    productCount: Number(row.product_count),
    skuCount: Number(row.sku_count),
    units: parse(row.units),
    pricing: parse(row.pricing),
    regional: row.regional === true || (row.regional as unknown) === "t",
  };
  return { ...model, summary: describeModel(model), hasGuide: Boolean(guideFor(model.serviceName)) };
}

export type ServiceDetail = {
  service: ServiceContext | null;
  guide: CostGuide | null;
  meters: { product: string; sku: string; meter: string; unit: string; type: string; term: string; tierMin: number; region: string; usd: number; sp1y: number | null; sp3y: number | null }[];
  truncated: boolean;
};

export async function serviceDetail(name: string): Promise<ServiceDetail> {
  const serviceName = name.trim().slice(0, 140);
  const [row] = await pricingSql<{ service_name: string; service_family: string; meter_count: number; product_count: number; sku_count: number; units: unknown; pricing: unknown; regional: boolean }>(
    `select s.* from pc_services s join pc_builds b on b.id = s.build_id and b.status = 'current' where lower(s.service_name) = lower($1)`,
    [serviceName],
  );
  const [stored] = await pricingSql<{ guide: unknown }>("select guide from pc_guides where lower(service_name) = lower($1)", [guideFor(serviceName)?.names[0] ?? serviceName]);
  const LIMIT = 300;
  const meters = row
    ? await pricingSql<{ product_name: string; sku_name: string; meter_name: string; unit: string; price_type: string; term: string; tier_min: string; region: string; retail_usd: string; sp_1y_usd: string | null; sp_3y_usd: string | null }>(
        `select m.* from pc_meters m join pc_builds b on b.id = m.build_id and b.status = 'current'
         where m.service_name = $1
         order by m.product_name, m.sku_name, m.meter_name, m.price_type, m.term, m.tier_min
         limit ${LIMIT + 1}`,
        [row.service_name],
      )
    : [];
  return {
    service: row ? toContext(row) : null,
    guide: stored ? parse<CostGuide>(stored.guide) : guideFor(serviceName),
    meters: meters.slice(0, LIMIT).map((meter) => ({
      product: meter.product_name,
      sku: meter.sku_name,
      meter: meter.meter_name,
      unit: meter.unit,
      type: meter.price_type,
      term: meter.term,
      tierMin: Number(meter.tier_min),
      region: meter.region || "global",
      usd: Number(meter.retail_usd),
      sp1y: meter.sp_1y_usd === null ? null : Number(meter.sp_1y_usd),
      sp3y: meter.sp_3y_usd === null ? null : Number(meter.sp_3y_usd),
    })),
    truncated: meters.length > LIMIT,
  };
}
