import "server-only";
import { queryPrices, type RetailItem } from "../azure/client";
import { REGIONS } from "../azure/regions";
import { retailTiers } from "../azure/retail-rates";
import { escapeOData } from "../azure/url";
import { modelOf, redisRates, splitVmBooks, vmRetailRows, type WorkDraft } from "../azure/resolve";
import { bookHas } from "../pricing/engine";
import { MODEL_LABEL, type PricingModel } from "../pricing/types";
import { DISK_PRODUCT } from "../disks";
import { modelDrafts } from "./catalog";
import type { CostModel } from "./types";
import type { RegionalCoverage } from "./region-guide";

type Result = Awaited<ReturnType<typeof queryPrices>>;
type Site = "primary" | "secondary";
type Check = {
  site: Site; label:string; service:string; meter:string; product?:string; productIncludes?:string; sku?:string;
  armSku?:string; unit?:RegExp; windows?:boolean; paid?:boolean; plan?:PricingModel; redisHa?:boolean;
};

function rule(draft:WorkDraft, site:Site): Check | undefined {
  const meter = String(draft.meterName ?? "");
  const service = String(draft.serviceName ?? "");
  const plan=modelOf(draft.model);
  if (draft.kind === "redis") {
    const sku=String(draft.sku ?? "B10").toUpperCase();
    const tier=String(draft.tier ?? "Balanced");
    return {site,label:"Managed Redis · "+sku+" · "+MODEL_LABEL[plan],service:"Redis Cache",
      product:"Azure Managed Redis - "+tier,sku,meter:"",unit:/^1 Hour$/,plan,redisHa:!!draft.ha};
  }
  if (draft.kind === "cassandra") {
    const sku=String(draft.sku ?? "Standard_D32s_v4").replace(/^Standard_/,"");
    return {site,label:"Cassandra · "+sku,service:"Azure Managed Instance for Apache Cassandra",
      productIncludes:"Compute",sku,meter:"",paid:true};
  }
  if (draft.kind === "bandwidth" && draft.mode!=="inter-region") {
    return {site,label:"Internet egress",service:"Bandwidth",product:"Rtn Preference: MGN",
      meter:"Standard Data Transfer Out",unit:/^1 GB$/};
  }
  if (draft.kind === "storage") {
    const name = String(draft.access ?? "Hot") + " " + String(draft.redundancy ?? "LRS") + " Data Stored";
    return {site,label:"Blob storage · " + name,service:"Storage",meter:name,product:"General Block Blob v2",unit:/^1 GB\/Month$/,paid:true};
  }
  if (draft.kind === "vm" || draft.kind === "aks") {
    const sku = String(draft.sku ?? "");
    if (!sku) return;
    const windows = (draft.os === "windows" || draft.os === "windows-ahb") &&
      !(typeof draft.hybridBenefit==="boolean" ? draft.hybridBenefit : draft.os==="windows-ahb");
    return {site,label:(draft.kind === "aks" ? "AKS nodes" : "VM") + " · " + sku + " · " + MODEL_LABEL[plan],
      service:"Virtual Machines",armSku:sku,meter:"",unit:/^1[ /]Hour$/,paid:true,
      plan,windows};
  }
  if (draft.kind === "disk" && draft.size &&
      (draft.series === "premium" || draft.series === "standard-ssd" || draft.series === "standard-hdd")) {
    const name = String(draft.size) + " " + String(draft.redundancy ?? "LRS") + " Disk";
    return {site,label:name,service:"Storage",meter:name,product:DISK_PRODUCT[draft.series],unit:/^1\/Month$/,paid:true};
  }
  if (draft.kind !== "meter" || !service) return;
  if (!meter) {
    if (service==="Azure Database for PostgreSQL" && draft.productName && draft.skuEquals)
      return {site,label:"PostgreSQL · "+String(draft.skuEquals),service,meter,product:String(draft.productName),
        sku:String(draft.skuEquals),unit:/^1[ /]Hour$/,paid:true};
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
  if (c.armSku && c.plan) {
    const items=vmRetailRows(rows,c.armSku,"USD",region);
    const books=splitVmBooks(items);
    return bookHas(c.windows ? books.windows.standard : books.linux.standard,c.plan) ? items : [];
  }
  const matches = rows.filter(row => row.currencyCode === "USD" &&
    (row.type === "Consumption" || (c.redisHa!==undefined && row.type==="Reservation")) &&
    row.armRegionName === region && row.serviceName === c.service &&
    (!c.meter || row.meterName === c.meter) && (!c.unit || c.unit.test(row.unitOfMeasure)) &&
    (!c.productIncludes || row.productName.includes(c.productIncludes)) &&
    (!c.product || row.productName === c.product) && (!c.sku || row.skuName === c.sku || (!c.paid && row.armSkuName === c.sku)) &&
    !(c.service === "API Management" && c.paid && row.tierMinimumUnits !== 0));
  if (c.redisHa!==undefined && c.plan) return bookHas(redisRates(matches,c.redisHa).book,c.plan) ? matches : [];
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
    const add=(check:Check|undefined)=>{
      if(check && !checks.some(other=>JSON.stringify(other)===JSON.stringify(check))) checks.push(check);
    };
    add(rule(draft,site));
    if(draft.includeBaseCompute && typeof draft.skuEquals==="string")
      add(rule({...draft,skuEquals:draft.skuEquals.replace(/ Zone Redundancy$/,"")},site));
    const disks:WorkDraft[] = [];
    if(draft.kind==="disk") disks.push(draft);
    if(draft.kind==="vm" && Array.isArray(draft.disks)) disks.push(...draft.disks);
    if(draft.kind==="aks"){
      disks.push((draft.osDisk as WorkDraft) ?? {series:"premium",size:"P20"});
      if(draft.includeClusterFee!==false && draft.tier!=="free"){
        const meter = draft.tier==="premium" ? "Standard Long Term Support" :
          draft.tier==="automatic" ? "Automatic Hosted Control Plane" : "Standard Uptime SLA";
        add({site,service:"Azure Kubernetes Service",meter,label:"AKS · "+meter,unit:/^1 Hour$/,paid:true});
      }
    }
    for(const disk of disks){
      if(disk.series!=="premium-v2" && disk.series!=="ultra") {
        add(rule({...disk,kind:"disk"},site));
        continue;
      }
      const ultra=disk.series==="ultra";
      const product=ultra?"Ultra Disks":"Azure Premium SSD v2";
      const sku=(ultra?"Ultra ":"Premium ")+String(disk.redundancy ?? "LRS");
      for(const name of ["Capacity","IOPS","Throughput (MBps)"])
        add({site,service:"Storage",meter:sku+" Provisioned "+name,sku,product,label:product+" · "+name,
          unit:name==="Capacity" ? /^1 GiB\/Hour$/ : /^1\/Hour$/,paid:true});
    }
    if(draft.kind==="vm" && draft.egress && typeof draft.egress==="object" && (draft.egress as WorkDraft).mode==="internet")
      add(rule({kind:"bandwidth",mode:"internet"},site));
  }
  return checks;
}

async function table(checks:Check[],needed?:Set<string>) {
  const clauses = [...new Set(checks.map(clause))];
  const reserved = new Set(checks.filter(c=>c.plan?.startsWith("ri-")).map(clause));
  // Keep each Azure URL bounded. Split long filters at a complete predicate.
  const groups:string[][] = [];
  for (const part of clauses) {
    const last = groups.at(-1);
    const complex=(part:string)=>part.includes("contains(") || part.includes("armSkuName");
    if (!last || last.length>=5 || last.join(" or ").length+part.length>800 ||
        reserved.has(last[0])!==reserved.has(part) || complex(last[0])!==complex(part) ||
        (complex(part) && (last.length>=2 || last[0].includes("contains(")!==part.includes("contains(")))) groups.push([part]);
    else last.push(part);
  }
  const rows:RetailItem[] = [];
  let source:Result["source"] = "live";
  let fetchedAt = "";
  const collected=new Set<string>();
  for (const group of groups) {
    if(needed && !group.some(q=>needed.has(q))) continue;
    const reservations=reserved.has(group[0]);
    const types=reservations ? "(priceType eq 'Consumption' or priceType eq 'Reservation')" : "priceType eq 'Consumption'";
    const request={currency:"USD",filter:types+" and ("+group.join(" or ")+")",maxPages:6,requireComplete:true};
    // Never infer availability from an incomplete list. A quote can still use
    // a different complete group, then request the missing charge directly.
    const data=needed ? await queryPrices({...request,cacheOnly:true}).catch(()=>undefined) : await queryPrices(request);
    if (!data || data.source === "stale" || !Number.isFinite(Date.parse(data.fetchedAt)) ||
        Date.now()-Date.parse(data.fetchedAt) >= 6*3600000) {
      if(needed) continue;
      throw Error("Regional coverage needs fresh, complete prices.");
    }
    group.forEach(q=>collected.add(q));
    if (data.source === "cache") source = "cache";
    if (!fetchedAt || data.fetchedAt < fetchedAt) fetchedAt = data.fetchedAt;
    rows.push(...data.items);
  }
  return {items:rows,source,fetchedAt,collected};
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

// The regional menu already downloaded the complete USD consumption tiers
// for these charges. Reuse them only for the identical, published bill.
// The gateway has a single bounded lookup. Other designs read cache only,
// leaving a cold quote, manual review or unmatched charge on the exact path.
export async function regionalPrices(model:CostModel,drafts:WorkDraft[]) {
  const checks = checksFor(model);
  const eligible = new Map<WorkDraft,Check>();
  for (const draft of drafts) {
    const site=model.meterSites[String(draft.role)];
    if(site!=="primary" && site!=="secondary") continue;
    const region=site==="primary" ? model.region : model.secondaryRegion;
    if(!region || draft.region!==region || modelOf(draft.model)!=="payg") continue;
    if(draft.kind!=="storage" && (draft.kind!=="meter" || !draft.meterName ||
      draft.sku || draft.skuIncludes || draft.meterId || draft.includeBaseCompute)) continue;
    const check=rule(draft,site);
    if(check?.meter && checks.some(item=>item.site===site && clause(item)===clause(check)))
      eligible.set(draft,check);
  }
  const rates = new Map<WorkDraft,Result>();
  if(!eligible.size) return rates;
  const needed=model.id==="tenant-gateway" ? undefined : new Set([...eligible.values()].map(clause));
  const {collected,...data}=await table(checks,needed);
  for(const [draft,check] of eligible) {
    if(!collected.has(clause(check))) continue;
    const items = candidates(check,data.items,String(draft.region))
      .filter(row=>!draft.skuEquals || row.skuName===draft.skuEquals);
    if(items.length) rates.set(draft,{...data,items});
  }
  return rates;
}
