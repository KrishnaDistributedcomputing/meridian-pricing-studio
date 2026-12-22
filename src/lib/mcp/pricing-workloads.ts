import { withLivePrices } from "@/lib/azure/client";
import { aiBounds, quoteInput } from "@/lib/ai/quote-input";
import { priceAiQuote } from "@/lib/ai/saved-quote";
import { calculateFabric, fabricQuoteScope, validFabricInput } from "@/lib/fabric/engine";
import { fabricRates } from "@/lib/fabric/retail";
import { avdRetail } from "@/lib/avd/retail";
import { defaults, priceAvd, type Pool } from "@/lib/avd/model";
import { InputError } from "./contract";
import { conversion, decimal, engineLine, source, type Args, type Breakdown, type Line } from "./pricing-core";

export async function ai({ quantities, currency, region }: Args): Promise<Breakdown> {
  const { modelId, embeddingId, ...workload } = quantities;
  if (workload.embeddingTokens && !embeddingId) throw new InputError("Choose the embedding model for these tokens.");
  const input = quoteInput({ modelId, embeddingId: embeddingId ?? "embed-3-small", region, currency,
    presetId: "agent", workload: { embeddingTokens: 0, ...workload } });
  if (!input) throw new InputError("Check model and token limits. Caching needs 1,024+ input tokens. Output tokens must be between 1 and " + aiBounds.outputTokens[1] + ".");
  const priced = await withLivePrices(() => priceAiQuote(input, "Planning estimate"));
  if (!priced) throw new InputError("No verified AI rates for that region, model, cache and Batch combination.");
  const { estimate, prices } = priced;
  const lines = estimate.lines.map((item,i) => {
    const price = Number(item.rates.retailPerMillion);
    const meter = String(item.rates.meter);
    const batch = item.rates.batchMeter ? " + " + item.rates.batchMeter : "";
    const line = engineLine(i, "Azure OpenAI", String(item.sku), meter + batch, region, "tokens", Number(item.quantity), price,
      Number(item.monthlyCost), item.label + " × " + decimal(price) + " per million",
      source(meter + batch, prices.fetchedAt, prices.source));
    line.rateUnitSize = "1000000";
    return line;
  });
  return { lines, assumptions: [String(estimate.assumptions["Batch assumption"]), "Token charges only. Rates include the selected cache and Batch mix."],
    exclusions: ["Hosting, retrieval, private endpoints and provisioned throughput."], warnings: [] };
}

export async function fabric({ region, currency, quantities: q }: Args): Promise<Breakdown> {
  const input = { region, currency, cu: q.capacityUnits, hours: q.activeHours, hot: q.hotGB, cool: q.coolGB ?? 0, cold: q.coldGB ?? 0,
    cache: q.kqlCacheGB ?? 0, spark: q.sparkCUHours ?? 0, bcdr: q.oneLakeDR, authors: q.publishers, viewers: q.viewers,
    coveredAuthors: q.coveredPublishers ?? 0, coveredViewers: q.coveredViewers ?? 0, pro: 0, extra: 0,
    plan: q.purchaseOption === "reservation_1y" ? "ri-1" : "payg" };
  if (!validFabricInput(input) || !input.hours) throw new InputError("Check Fabric capacity, active hours, storage and seat coverage.");
  const rates = await fabricRates(region, false, undefined, currency);
  const result = calculateFabric(input, rates);
  const lines = result.lines.filter(item => item.quantity > 0).map(({ label, key, quantity, rate, monthly, formula },i) => {
    const capacity = key === "payg" || key === "ri1";
    const unit = key === "pro" ? "seat-month" : key === "ri1" ? "CU-year" : key === "payg" || key === "spark" ? "CU-hour" : "GB-month";
    const billed = key === "payg" ? quantity * q.activeHours : quantity;
    const line = engineLine(i, "Microsoft Fabric", capacity ? "F" + q.capacityUnits : label, label, region, unit, billed, rate,
      key === "pro" ? null : monthly, formula, source("fabric." + key, rates.pricedAt, rates.source, key === "pro" ? "engine_rule" : "azure_retail"));
    line.componentId = "node-" + (capacity ? 0 : key === "pro" ? 2 : key === "spark" ? 3 : key === "cache" ? 4 : 1);
    line.purchaseOption = key === "ri1" ? "reservation_1y" : "payg";
    return line;
  });
  return { lines, assumptions: [q.scenario + " uses the supplied quantities. " + fabricQuoteScope(input),
    ...(result.term ? ["Capacity reservation spread over 12 months, paid monthly."] : [])],
    exclusions: ["External services and dedicated monitoring."],
    warnings: result.unpricedSeats ? ["Obtain a Power BI Pro price for " + result.unpricedSeats + " uncovered seats."] : [] };
}

function pool(p: Args, active: number): Pool {
  if (active > p.users || p.peak > active || p.users > 1000000 || p.spareHosts > 100000 ||
    (p.users === 0 && p.spareHosts) || p.offHoursHosts > Math.ceil(p.peak / p.usersPerHost) + p.spareHosts ||
    !Number.isSafeInteger(p.users * p.profileGiBPerUser) || (p.users && !p.profileGiBPerUser)) {
    throw new InputError("Check AVD user, concurrency, storage and baseline host counts.");
  }
  return { users: p.users, peak: p.peak, density: p.usersPerHost, spare: p.spareHosts, business: p.peakHours,
    baseline: p.offHoursHosts, profile: p.profileGiBPerUser };
}

export async function avd({ region, currency, quantities: q }: Args): Promise<Breakdown> {
  if (q.hostSku !== "Standard_D8s_v5") throw new InputError("The AVD engine supports Standard_D8s_v5. Use services for another host SKU.");
  if (!q.internal.users && !q.external.users || q.licensedInternal > q.internal.users || q.fullDesktopExternal > q.activeExternal) {
    throw new InputError("Check AVD user counts and existing licences.");
  }
  const internal = pool(q.internal, q.internal.users);
  const external = pool(q.external, q.activeExternal);
  const card = await avdRetail(region);
  const { rates } = card;
  const v2 = !rates.files;
  // Do not include the portal's illustrative per-pool allowances or licence prices.
  const config = { ...defaults, internal, external, v2, licensed: q.licensedInternal, active: q.activeExternal, desktops: q.fullDesktopExternal,
    reserve: q.reservePercent ?? 0, licence: 0, network: 0, logs: 0, security: 0, backup: 0, identity: 0, support: 0, setup: 0 };
  const result = priceAvd(config, rates);
  const assumptions = ["Windows 11 multi-session on D8s v5, scheduled PAYG, P10 OS disks and FSLogix via Azure Files " +
    (v2 ? "SSD LRS v2." : "Premium LRS v1."), "Contingency is " + config.reserve + "% of modeled infrastructure."];
  const factor = await conversion("CAD", currency, assumptions);
  const lines: Line[] = [];
  const warnings: string[] = [];
  for (const side of ["internal","external"] as const) {
    const p = result[side];
    if (!p.users) continue;
    assumptions.push(side + " pool: " + p.hosts + " hosts including " + p.spare + " spare, " + p.hours + " compute hours and " + p.profiles + " GiB profiles.");
    function add(sku: string, meter: string, unit: string, n: number, unitRate?: number, node?: number) {
      if (!n) return;
      const r = unitRate === undefined ? undefined : unitRate * factor;
      const line = engineLine(lines.length, "Azure Virtual Desktop", sku, side + " · " + meter, region, unit, n, r,
        r === undefined ? null : n*r, r === undefined ? "Licence price required" : n + " × " + decimal(r) + " " + currency + "/" + unit,
        source("avd." + meter, card.pricedAt, card.cached ? "cache" : "live", !r || sku === "Reserve" ? "engine_rule" : "azure_retail"));
      if (node !== undefined) line.componentId = "node-" + node;
      lines.push(line);
    }
    add(q.hostSku, "Session hosts", "VM-hour", p.hours, rates.payg, 0);
    add("P10", "OS disks", "disk-month", p.hosts, rates.disk, 0);
    if (v2 && rates.v2) {
      add("SSD LRS v2", "Profile capacity", "GiB-hour", p.profiles*730, rates.v2.storage, 1);
      add("SSD LRS v2", "Profile IOPS", "IOPS-hour", Math.max(0,p.iops-3000)*730, rates.v2.iops, 1);
      add("SSD LRS v2", "Profile throughput", "MiB/s-hour", Math.max(0,p.throughput-100)*730, rates.v2.throughput, 1);
    } else add("Premium LRS", "Profile capacity", "GiB-month", p.profiles, rates.files, 1);
    if (side === "external") {
      add("Full desktop", "Desktop and apps", "user-month", p.desktops, rates.desktop);
      add("RemoteApp", "Apps only", "user-month", p.active-p.desktops, rates.apps);
    } else if (p.newLicences) {
      add("Internal licence", "New licences", "user-month", p.newLicences);
      warnings.push("Obtain a price for " + p.newLicences + " new internal licences.");
    }
    if (p.reserve) add("Reserve", "Infrastructure contingency " + config.reserve + "%", "pool-month", 1, p.reserve);
  }
  return { lines, assumptions, warnings, exclusions: ["Networking, egress, logging, security, backup, recovery, identity services, support and setup need separate pricing."] };
}
