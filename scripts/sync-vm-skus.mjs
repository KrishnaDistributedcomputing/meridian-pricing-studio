#!/usr/bin/env node
/**
 * Pulls every virtual machine size from Microsoft's Resource SKUs API and writes two snapshots:
 *   src/lib/vm/azure-sku-specs.json   — vCPU, memory, disks, IOPS, network, GPU per size (bundled in the app)
 *   src/lib/vm/azure-sku-regions.json — the regions and zones each size is offered in (server only)
 *
 * Needs read access to one Azure subscription (the built-in Reader role is enough):
 *   AZURE_SUBSCRIPTION_ID  and either
 *   AZURE_TENANT_ID + AZURE_CLIENT_ID + AZURE_CLIENT_SECRET (a service principal), or
 *   AZURE_ACCESS_TOKEN (from `az account get-access-token --resource https://management.azure.com`), or
 *   neither, when a proxy adds the Authorization header for management.azure.com.
 *
 * Usage: node scripts/sync-vm-skus.mjs [--from file.json]   (--from reads a saved API response instead)
 */
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { databaseConfigured, saveVmSkuDetails } from "./reference-db.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SPECS_FILE = path.join(ROOT, "src/lib/vm/azure-sku-specs.json");
const REGIONS_FILE = path.join(ROOT, "src/lib/vm/azure-sku-regions.json");
const API_VERSION = "2021-07-01";

/** Order of the values stored for each size in azure-sku-specs.json. */
export const SPEC_FIELDS = [
  "vcpus", "vcpusAvailable", "memoryGiB", "acus", "gpus", "maxDataDisks", "maxNics",
  "premiumIO", "acceleratedNetworking", "rdma", "architecture", "hyperVGenerations",
  "tempDiskGiB", "uncachedIops", "uncachedMBps", "lowPriority", "capacityReservation", "family",
];

function number(caps, name) {
  const raw = caps.get(name);
  if (raw == null || raw === "") return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

function flag(caps, name) {
  const raw = caps.get(name);
  return raw == null ? null : String(raw).toLowerCase() === "true";
}

/** Collapse the API's one-row-per-location list into one record per size. Pure, for tests. */
export function collapseSkus(rows) {
  const specs = new Map();
  const regions = new Map();
  for (const row of rows) {
    if (row?.resourceType !== "virtualMachines" || typeof row.name !== "string") continue;
    // Basic_ and promo sizes are retired or never billed separately.
    if (!row.name.startsWith("Standard_") || /_Promo$/i.test(row.name)) continue;
    const caps = new Map((row.capabilities ?? []).map((cap) => [cap.name, cap.value]));
    if (!specs.has(row.name)) {
      const resourceMb = number(caps, "MaxResourceVolumeMB");
      const uncachedBytes = number(caps, "UncachedDiskBytesPerSecond");
      specs.set(row.name, [
        number(caps, "vCPUs"),
        number(caps, "vCPUsAvailable"),
        number(caps, "MemoryGB"),
        number(caps, "ACUs"),
        number(caps, "GPUs") ?? 0,
        number(caps, "MaxDataDiskCount"),
        number(caps, "MaxNetworkInterfaces"),
        flag(caps, "PremiumIO"),
        flag(caps, "AcceleratedNetworkingEnabled"),
        flag(caps, "RdmaEnabled"),
        caps.get("CpuArchitectureType") ?? null,
        caps.get("HyperVGenerations") ?? null,
        resourceMb == null ? null : Math.round(resourceMb / 1024),
        number(caps, "UncachedDiskIOPS"),
        uncachedBytes == null ? null : Math.round(uncachedBytes / 1048576),
        flag(caps, "LowPriorityCapable"),
        flag(caps, "CapacityReservationSupported"),
        row.family ?? null,
      ]);
    }
    const seen = regions.get(row.name) ?? new Map();
    for (const info of row.locationInfo ?? []) {
      if (!info?.location) continue;
      const location = String(info.location).toLowerCase();
      // A location restriction means the size is not offered there for this subscription.
      const blocked = (row.restrictions ?? []).some((r) => r.type === "Location" && (r.values ?? []).map((v) => String(v).toLowerCase()).includes(location));
      if (blocked) continue;
      const zones = [...new Set([...(seen.get(location) ?? []), ...(info.zones ?? []).map(String)])].sort();
      seen.set(location, zones);
    }
    regions.set(row.name, seen);
  }
  const names = [...specs.keys()].sort();
  const regionNames = [...new Set(names.flatMap((name) => [...(regions.get(name)?.keys() ?? [])]))].sort();
  const index = new Map(regionNames.map((region, i) => [region, i]));
  return {
    specs: Object.fromEntries(names.map((name) => [name, specs.get(name)])),
    regions: regionNames,
    offered: Object.fromEntries(
      names.map((name) => [name, [...(regions.get(name) ?? new Map())].sort(([a], [b]) => a.localeCompare(b)).map(([region, zones]) => (zones.length ? [index.get(region), zones.join("")] : index.get(region)))]),
    ),
  };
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
  const headers = bearer ? { authorization: `Bearer ${bearer}` } : {};
  let url = `https://management.azure.com/subscriptions/${subscription}/providers/Microsoft.Compute/skus?api-version=${API_VERSION}`;
  const rows = [];
  while (url) {
    const response = await fetch(url, { headers });
    if (!response.ok) throw new Error(`Resource SKUs API answered HTTP ${response.status}: ${(await response.text()).slice(0, 300)}`);
    const page = await response.json();
    rows.push(...(page.value ?? []));
    // Follow next pages only while they stay on Azure Resource Manager.
    url = page.nextLink && new URL(page.nextLink).host === "management.azure.com" ? page.nextLink : null;
  }
  return rows;
}

async function main() {
  const from = process.argv.indexOf("--from");
  const rows = from > 0 ? JSON.parse(await readFile(process.argv[from + 1], "utf8")).value : await download();
  const result = collapseSkus(rows);
  const count = Object.keys(result.specs).length;
  if (count < 100) throw new Error(`Only ${count} VM sizes came back; not overwriting the snapshot.`);
  const generatedAt = new Date().toISOString();
  const source = "Microsoft Resource SKUs API (Microsoft.Compute/skus)";
  if (databaseConfigured()) {
    const saved = await saveVmSkuDetails(result.specs, SPEC_FIELDS, result.offered, result.regions, source);
    console.log(`Saved details for ${saved.saved} VM sizes to the database.`);
    return;
  }
  await writeFile(SPECS_FILE, JSON.stringify({ generatedAt, source, fields: SPEC_FIELDS, skus: result.specs }) + "\n");
  await writeFile(REGIONS_FILE, JSON.stringify({ generatedAt, source, regions: result.regions, offered: result.offered }) + "\n");
  console.log(`Wrote ${count} VM sizes across ${result.regions.length} regions.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
