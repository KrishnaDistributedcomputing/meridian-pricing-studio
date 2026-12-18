#!/usr/bin/env node
/**
 * Pulls the availability zones of every Azure region from Azure Resource Manager and writes
 *   src/lib/azure/zones.json — per region: its logical zones and the physical zone (datacenter
 *   group) each logical zone maps to in the subscription used for the pull.
 *
 * Source: GET /subscriptions/{id}/locations?api-version=2022-12-01 (availabilityZoneMappings).
 * Logical zone numbers are assigned per subscription, so the physical mapping is only true for
 * that subscription; the list of zonal regions is the same for everyone.
 *
 * Needs read access to one subscription (Reader is enough):
 *   AZURE_SUBSCRIPTION_ID  and either
 *   AZURE_TENANT_ID + AZURE_CLIENT_ID + AZURE_CLIENT_SECRET (a service principal), or
 *   AZURE_ACCESS_TOKEN (from `az account get-access-token --resource https://management.azure.com`).
 *
 * Usage: node scripts/sync-zones.mjs [--from locations.json]
 *   --from reads a saved response, e.g. from
 *   az rest --method get --url "/subscriptions/<id>/locations?api-version=2022-12-01" > locations.json
 */
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { databaseConfigured, saveZones } from "./reference-db.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "src/lib/azure/zones.json");
const API_VERSION = "2022-12-01";

/** One record per physical region that has zones. Pure, for tests. */
export function collectZones(locations) {
  const regions = {};
  for (const location of locations ?? []) {
    const name = String(location?.name ?? "").toLowerCase();
    if (!name || location?.metadata?.regionType === "Logical") continue;
    const mappings = (location.availabilityZoneMappings ?? [])
      .map((item) => ({ logical: String(item.logicalZone ?? ""), physical: String(item.physicalZone ?? "") }))
      .filter((item) => /^[1-9]$/.test(item.logical))
      .sort((a, b) => a.logical.localeCompare(b.logical));
    if (!mappings.length) continue;
    regions[name] = {
      displayName: location.displayName ?? name,
      zones: mappings.map((item) => Number(item.logical)),
      physical: Object.fromEntries(mappings.map((item) => [item.logical, item.physical])),
    };
  }
  return Object.fromEntries(Object.entries(regions).sort(([a], [b]) => a.localeCompare(b)));
}

async function token() {
  if (process.env.AZURE_ACCESS_TOKEN) return process.env.AZURE_ACCESS_TOKEN;
  const { AZURE_TENANT_ID: tenant, AZURE_CLIENT_ID: client, AZURE_CLIENT_SECRET: secret } = process.env;
  if (!tenant || !client || !secret) return null;
  const response = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: client, client_secret: secret, scope: "https://management.azure.com/.default" }),
  });
  if (!response.ok) throw new Error(`Sign-in to Microsoft Entra ID failed: HTTP ${response.status}`);
  return (await response.json()).access_token;
}

async function download() {
  const subscription = process.env.AZURE_SUBSCRIPTION_ID;
  if (!subscription || !/^[0-9a-f-]{36}$/i.test(subscription)) throw new Error("Set AZURE_SUBSCRIPTION_ID to a subscription you can read.");
  const bearer = await token();
  const response = await fetch(`https://management.azure.com/subscriptions/${subscription}/locations?api-version=${API_VERSION}`, {
    headers: bearer ? { authorization: `Bearer ${bearer}` } : {},
  });
  if (!response.ok) throw new Error(`Locations API answered HTTP ${response.status}: ${(await response.text()).slice(0, 300)}`);
  return (await response.json()).value ?? [];
}

async function main() {
  const from = process.argv.indexOf("--from");
  const locations = from > 0 ? JSON.parse(await readFile(process.argv[from + 1], "utf8")).value : await download();
  const regions = collectZones(locations);
  const count = Object.keys(regions).length;
  if (count < 20) throw new Error(`Only ${count} zonal regions came back; not overwriting the snapshot.`);
  const body = { generatedAt: new Date().toISOString(), source: "Azure Resource Manager locations API (availabilityZoneMappings)", regions };
  if (databaseConfigured()) {
    const result = await saveZones(regions, body.source);
    console.log(`Saved zones for ${result.updated} regions to the database.`);
  } else {
    await writeFile(OUT, JSON.stringify(body, null, 1) + "\n");
    console.log(`Wrote zones for ${count} regions (set DATABASE_URL to save to the database).`);
  }
  for (const [name, info] of Object.entries(regions)) {
    console.log(`${name.padEnd(22)} ${info.zones.map((zone) => `${zone}→${info.physical[zone]}`).join("  ")}`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
