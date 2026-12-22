import "server-only";
import { queryPrices, type RetailItem } from "../azure/client";
import { REGIONS } from "../azure/regions";
import { retailTiers } from "../azure/retail-rates";
import { escapeOData } from "../azure/url";
import type { WorkDraft } from "../azure/resolve";
import { DISK_PRODUCT } from "../disks";
import { modelDrafts } from "./catalog";
import type { CostModel } from "./types";
import type { RegionalCoverage } from "./region-guide";

type Result = Awaited<ReturnType<typeof queryPrices>>;
type Site = "primary" | "secondary";
type Check = {
  site: Site; label:string; service:string; meter:string; product?:string; productIncludes?:string; sku?:string;
  armSku?:string; unit?:RegExp; windows?:boolean; paid?:boolean;
};

function rule(draft:WorkDraft, site:Site): Check | undefined {
  const meter = String(draft.meterName ?? "");
  const service = String(draft.serviceName ?? "");
  if (draft.kind === "storage") {
    const name = String(draft.access ?? "Hot") + " " + String(draft.redundancy ?? "LRS") + " Data Stored";
    return {site,label:"Blob storage · " + name,service:"Storage",meter:name,product:"General Block Blob v2",unit:/^1 GB\/Month$/,paid:true};
  }
  if (draft.kind === "vm" || draft.kind === "aks") {
    const sku = String(draft.sku ?? "");
    if (!sku) return;
    return {site,label:(draft.kind === "aks" ? "AKS nodes" : "VM") + " · " + sku,
      service:"Virtual Machines",armSku:sku,meter:"",unit:/^1[ /]Hour$/,paid:true,
      windows:draft.os === "windows" && !draft.hybridBenefit};
  }
  if (draft.kind === "disk" && draft.size &&
      (draft.series === "premium" || draft.series === "standard-ssd" || draft.series === "standard-hdd")) {
    const name = String(draft.size) + " " + String(draft.redundancy ?? "LRS") + " Disk";
    return {site,label:name,service:"Storage",meter:name,product:DISK_PRODUCT[draft.series],unit:/^1\/Month$/,paid:true};
  }
  if (draft.kind !== "meter" || !service) return;
  if (!meter) {
    if (service==="SQL Database" && draft.productIncludes==="General Purpose - Compute Gen5" && draft.skuEquals) {
      return {site,label:"SQL Database · GP Gen5 "+String(draft.skuEquals),service,meter,productIncludes:draft.productIncludes,
        sku:String(draft.skuEquals),unit:/^1[ /]Hour$/};
    }
    return;
  }
  const apim = service === "API Management" && /^(Basic|Standard|Premium) v2 Unit$/.test(meter);
  const mini = service === "Foundry Models" && /^GPT 5 Mini (Inpt|outpt) Glbl 1M Tokens$/.test(meter);
  const logs = service === "Log Analytics" && meter === "Analytics Logs Data Ingestion";
  return {
    site,service,meter,label:apim ? "API Management " + meter.slice(0,-5) :
      mini ? (meter.includes("Inpt") ? "GPT-5 mini input" : "GPT-5 mini output") :
      logs ? "Log Analytics ingestion" : service + " · " + meter,
    product:apim ? "API Management" : mini ? "Azure OpenAI GPT5" : draft.productName ? String(draft.productName) : undefined,
    productIncludes:draft.productIncludes ? String(draft.productIncludes) : undefined,
    sku:apim ? meter.slice(0,-5) : draft.skuEquals ? String(draft.skuEquals) : undefined,
    unit:apim ? /^1[ /]Hour$/ : mini ? /^1M$/ : logs ? /^1 GB$/ : undefined,
    paid:apim || mini || logs,
  };
}

function clause(c:Check) {
  const eq = (field:string,value:string) => field + " eq '" + escapeOData(value) + "'";
  return "(" + [eq("serviceName",c.service), c.meter && eq("meterName",c.meter),
    c.armSku && eq("armSkuName",c.armSku), c.product && eq("productName",c.product),
    c.productIncludes && "contains(productName, '"+escapeOData(c.productIncludes)+"')",
    c.sku && !c.meter && eq("skuName",c.sku)]
    .filter(Boolean).join(" and ") + ")";
}

function candidates(c:Check, rows:RetailItem[], region:string) {
  const matches = rows.filter(row => row.currencyCode === "USD" && row.type === "Consumption" &&
    row.armRegionName === region && row.serviceName === c.service &&
    (!c.meter || row.meterName === c.meter) && (!c.unit || c.unit.test(row.unitOfMeasure)) &&
    (!c.productIncludes || row.productName.includes(c.productIncludes)) &&
    (!c.product || row.productName === c.product) && (!c.sku || row.skuName === c.sku || (!c.paid && row.armSkuName === c.sku)) &&
    (!c.armSku || (row.armSkuName === c.armSku && /windows/i.test(row.productName) === c.windows &&
      !/spot|low priority|promo/i.test(row.skuName + " " + row.meterName))) &&
    !(c.service === "API Management" && c.paid && row.tierMinimumUnits !== 0));
  const tiers = retailTiers(matches);
  if (!tiers.length || (c.paid && !tiers.some(t=>t.price > 0))) return [];
  return matches;
}

// Location data is indicative. Never infer a missing region from a whole
// missing meter, a failed query or stale rates. The quote checks every line.
function checksFor(model:CostModel) {
  const {drafts} = modelDrafts(model.id,model.inputs.map(input=>input.initial));
  const checks:Check[] = [];
  for (const draft of drafts) {
    const site = model.meterSites[String(draft.role)];
    if (site !== "primary" && site !== "secondary") continue;
    const check = rule(draft,site);
    if (check && !checks.some(other=>JSON.stringify(other)===JSON.stringify(check))) checks.push(check);
  }
  return checks;
}

async function table(checks:Check[]) {
  const clauses = [...new Set(checks.map(clause))];
  // Keep each Azure URL bounded. Split long filters at a complete predicate.
  const groups:string[][] = [];
  for (const part of clauses) {
    const last = groups.at(-1);
    if (!last || last.length >= 7 || last.join(" or ").length + part.length > 1100) groups.push([part]);
    else last.push(part);
  }
  const rows:RetailItem[] = [];
  let source:Result["source"] = "live";
  let fetchedAt = "";
  for (const group of groups) {
    const data = await queryPrices({currency:"USD", filter:"priceType eq 'Consumption' and (" + group.join(" or ") + ")", maxPages:4});
    if (data.source === "stale" || !Number.isFinite(Date.parse(data.fetchedAt)) ||
        Date.now()-Date.parse(data.fetchedAt) >= 6*3600000 || data.items.length >= 4000)
      throw Error("Regional coverage needs fresh, complete prices.");
    if (data.source === "cache") source = "cache";
    if (!fetchedAt || data.fetchedAt < fetchedAt) fetchedAt = data.fetchedAt;
    rows.push(...data.items);
  }
  return {items:rows,source,fetchedAt};
}

export async function regionalCoverage(model:CostModel):Promise<RegionalCoverage> {
  const checks = checksFor(model);
  const data = await table(checks);
  const result:RegionalCoverage = {id:model.id,fetchedAt:data.fetchedAt,primary:{},secondary:{},checks:{primary:[],secondary:[]}};
  const locations = REGIONS.filter(r=>r.id !== "global").map(r=>r.id);
  for (const check of checks) {
    const found = locations.filter(id=>candidates(check,data.items,id).length);
    if (!found.length) continue;
    result.checks[check.site].push(check.label);
    const known = new Set(found);
    for (const id of locations) if (!known.has(id)) {
      (result[check.site][id] ??= []).push(check.label);
    }
  }
  return result;
}

// The five gateway lines use the same bounded Azure lookup as the picker.
// An optional control or absent meter still goes to its normal exact lookup.
export async function gatewayPrices(model:CostModel,drafts:WorkDraft[]) {
  const data = await table(checksFor(model));
  const rates = new Map<WorkDraft,Result>();
  for (const draft of drafts) {
    if (draft.region !== model.region || model.meterSites[String(draft.role)] !== "primary") continue;
    const check = rule(draft,"primary");
    if (!check || (draft.kind !== "meter" && draft.kind !== "storage")) continue;
    const items = candidates(check,data.items,model.region);
    if (items.length) rates.set(draft,{...data,items});
  }
  return rates;
}
