import type { PriceBook } from "../pricing/types";
import type { RetailItem } from "./client";

/**
 * Services whose price list publishes reservations for meters a sheet line prices directly.
 * Virtual Machines, managed disks and Redis read their reservations in their own resolvers.
 * Storage, Backup and NetApp Files reserve capacity in 100 TB to 1 PB blocks, which a
 * per-GB line cannot express, so they are left to the reservation guide.
 */
export const RESERVABLE_SERVICES = new Set([
  "SQL Database",
  "SQL Managed Instance",
  "Azure Database for MySQL",
  "Azure Database for PostgreSQL",
  "Azure App Service",
  "Azure Synapse Analytics",
  "Azure Data Factory v2",
  "Microsoft Fabric",
  "Foundry Models",
  "Azure Cosmos DB",
  "Specialized Compute",
]);

export type ReservationTerms = Pick<PriceBook, "rim" | "ri1" | "ri3">;

const TERM: Record<string, keyof ReservationTerms> = { "1 Month": "rim", "1 Year": "ri1", "3 Years": "ri3" };

/** A sized vCore SKU ("4 vCore", "8 vCore Zone Redundancy") reserves per single vCore. */
const SIZED_VCORE = /^(\d+(?:\.\d+)?) vCore( Zone Redundancy)?$/i;

/**
 * The reservation rows that cover one consumption meter, with how many reserved units one
 * consumption unit needs. Reservation prices are full-term commitments for one unit.
 */
export function matchReservation(sample: RetailItem, rows: RetailItem[]): { item: RetailItem; factor: number }[] {
  const reservations = rows.filter((row) => row.type === "Reservation" && row.reservationTerm && TERM[row.reservationTerm]);
  const direct = reservations.filter((row) => row.skuName === sample.skuName && row.meterName === sample.meterName);
  if (direct.length) return direct.map((item) => ({ item, factor: 1 }));

  const sized = sample.skuName.match(SIZED_VCORE);
  if (sized) {
    const vcores = Number(sized[1]);
    const base = reservations.filter((row) => row.skuName === "vCore" && row.meterName === "vCore");
    if (!base.length) return [];
    const zone = sized[2] ? reservations.filter((row) => row.meterName === "Zone Redundancy vCore") : [];
    if (sized[2] && !zone.length) return [];
    return [...base, ...zone].map((item) => ({ item, factor: vcores }));
  }

  const sameMeter = reservations.filter((row) => row.meterName === sample.meterName);
  if (sameMeter.length && new Set(sameMeter.map((row) => row.skuName)).size === 1) {
    return sameMeter.map((item) => ({ item, factor: 1 }));
  }
  return [];
}

/** Sum matched rows into term commitments. A term is set only when every part of it was found. */
export function reservationTerms(matched: { item: RetailItem; factor: number }[]): ReservationTerms {
  const parts = new Set(matched.map(({ item }) => `${item.skuName}|${item.meterName}`));
  const out: ReservationTerms = {};
  for (const [term, field] of Object.entries(TERM)) {
    const rows = matched.filter(({ item }) => item.reservationTerm === term);
    const covered = new Set(rows.map(({ item }) => `${item.skuName}|${item.meterName}`));
    if (!rows.length || covered.size !== parts.size) continue;
    const seen = new Set<string>();
    let total = 0;
    for (const { item, factor } of rows) {
      const key = `${item.skuName}|${item.meterName}`;
      if (seen.has(key)) continue;
      seen.add(key);
      total += item.retailPrice * factor;
    }
    out[field] = Math.round(total * 100) / 100;
  }
  return out;
}
