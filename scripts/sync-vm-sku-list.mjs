#!/usr/bin/env node
/**
 * Builds the list of every Azure VM size (armSkuName) from Microsoft's public Retail Prices API,
 * across all regions Meridian lists, and writes src/lib/vm/azure-vm-skus.json.
 * No sign-in needed. Usage: node scripts/sync-vm-sku-list.mjs
 */
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "src/lib/vm/azure-vm-skus.json");
const API = "https://prices.azure.com/api/retail/prices?api-version=2023-01-01-preview";

/** VM sizes only: Standard_ names; dedicated hosts and Basic sizes are left out. Pure, for tests. */
export function vmSkuNames(items) {
  return [...new Set(items.map((item) => item?.armSkuName).filter((name) => typeof name === "string" && /^Standard_[A-Za-z0-9_-]+$/.test(name)))].sort();
}

async function page(url) {
  for (let attempt = 1; attempt <= 6; attempt += 1) {
    const response = await fetch(url);
    if (response.ok) return response.json();
    await new Promise((resolve) => setTimeout(resolve, 5000 * attempt));
  }
  throw new Error(`Retail Prices API kept failing for ${url}`);
}

async function region(name) {
  const filter = `serviceName eq 'Virtual Machines' and priceType eq 'Consumption' and armRegionName eq '${name}'`;
  let url = `${API}&$filter=${encodeURIComponent(filter)}`;
  const items = [];
  while (url) {
    const data = await page(url);
    items.push(...(data.Items ?? []));
    url = data.NextPageLink && new URL(data.NextPageLink).host === "prices.azure.com" ? data.NextPageLink : null;
  }
  return vmSkuNames(items);
}

async function main() {
  const source = await readFile(path.join(ROOT, "src/lib/azure/regions.ts"), "utf8");
  const regions = [...source.matchAll(/id: "([a-z0-9]+)"/g)].map((match) => match[1]).filter((id) => id !== "global");
  const all = new Set();
  for (const name of regions) {
    const names = await region(name);
    names.forEach((sku) => all.add(sku));
    console.log(`${name.padEnd(22)} ${names.length}`);
  }
  const skus = [...all].sort();
  if (skus.length < 500) throw new Error(`Only ${skus.length} VM sizes came back; not overwriting the list.`);
  await writeFile(OUT, JSON.stringify({ generatedAt: new Date().toISOString(), source: "Azure Retail Prices API (Virtual Machines, all regions)", skus }) + "\n");
  console.log(`Wrote ${skus.length} VM sizes.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
