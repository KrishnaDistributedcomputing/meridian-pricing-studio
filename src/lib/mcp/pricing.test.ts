import { afterEach, expect, it, vi } from "vitest";
import * as azure from "@/lib/azure/client";
import * as resolver from "@/lib/azure/resolve";
import * as regional from "@/lib/cost-models/region-prices";
import * as fabric from "@/lib/fabric/retail";
import * as desktop from "@/lib/avd/retail";
import * as tokens from "@/lib/ai/token-prices";
import type { BomLine } from "@/lib/pricing/types";
import { priceTool } from "./pricing";
import { checked, matches, tools, type Data } from "./contract";

const ws = { workspaceId:"ws_demo" };
const base = { ...ws, customerId:"cus_demo", region:"eastus", currency:"USD" };
const now = new Date().toISOString();
async function call(name:string, args:Data) {
  const tool = tools.find(t=>t.name===name)!;
  expect(matches(tool.inputSchema,args)).toBe(true);
  return checked(name, await priceTool(name,args,"record_demo"));
}
const estimate = (engine:string, quantities:Data, extras:Data={}) =>
  call("estimate_calculate",{ ...base,engine,quantities,...extras });

afterEach(()=>{ vi.restoreAllMocks(); });

it("binds every catalog field to the current quantity and component graph", async ()=>{
  const first = await call("architecture_search",{ ...ws,limit:35 });
  const last = await call("architecture_search",{ ...ws,cursor:first.nextCursor });
  const all = [...first.architectures,...last.architectures];
  expect(new Set(all.map(m=>m.architectureId)).size).toBe(55);
  let count=0;
  for (const { architectureId,catalogVersion } of all) {
    const d=await call("architecture_get",{ ...ws,architectureId,catalogVersion });
    const ids=new Set(d.components.map((x:Data)=>x.componentId));
    expect(d.flows.every((x:Data)=>ids.has(x.from) && ids.has(x.to))).toBe(true);
    const args={ ...base,engine:"architecture",architectureId,catalogVersion,
      quantities:Object.fromEntries(d.fields.map((f:Data)=>[f.key,f.default])),
      ...(d.secondaryRegion && { secondaryRegion:d.secondaryRegion }) };
    expect(matches(tools.find(t=>t.name==="estimate_calculate")!.inputSchema,args)).toBe(true);
    count+=d.fields.length;
  }
  expect(count).toBe(171);
  await expect(call("architecture_get",{...ws,architectureId:"expressroute",catalogVersion:"old"})).rejects.toThrow(/Catalog changed/);
});

it.each(["USD","CAD"] as const)("uses native %s architecture rates and requires both circuit provider quotes",async currency=>{
  vi.spyOn(regional,"regionalPrices").mockResolvedValue(new Map());
  const pricing = vi.spyOn(resolver,"quoteDrafts").mockImplementation(async drafts=>({
    fxSource:"identity",unitsPerUsd:1,warnings:[],lines:drafts.map((draft,i):BomLine=>({
      draft,id:"line-"+i,role:String(draft.role),region:String(draft.region),serviceName:String(draft.serviceName ?? "Storage"),
      kind:"meter",priceSource:"cache",pricedCurrency:currency,group:"Test",notes:"",serviceFamily:"Networking",sku:null,
      riBilling:"monthly",hybridBenefit:null,pricedAt:now,prices:{standard:{unit:"month",payg:10}},
      quantity:Number(draft.quantity??1),hoursPerMonth:730,model:"payg",components:[],spec:"Test rate",
    })),
  }));
  const one = await estimate("architecture",{ billingZone:1,storageGB:1000,inboundGB:100,logGB:20,outboundGB:2000,circuits:2 },
    { architectureId:"expressroute",currency,providerQuotes:[{circuit:1,provider:"Carrier",peeringLocation:"Site A",currency,
      monthly:"20",upfront:"300",quotedAt:"2025-01-01T00:00:00Z",sourceId:"quote1"}] });
  expect(pricing).toHaveBeenCalledTimes(1);
  expect(pricing.mock.calls[0][1]).toBe(currency);
  expect(one.lines[0].formula).toContain(currency==="USD" ? "$" : currency);
  expect(one.coverage).toBe("partial");
  expect(one.totals.monthly).toBeNull();
  expect(one.lines[0]).toMatchObject({componentId:"node-0",quantity:"2",monthly:"20",region:"zone1"});
  expect(one.lines.at(-2)).toMatchObject({status:"manual",upfront:"300",source:{source:"user_input"}});
  expect(one.lines.at(-1)).toMatchObject({status:"unavailable",monthly:null});
});

const row: azure.RetailItem = {
  serviceName:"Storage",skuName:"SSD",meterName:"Disk",productName:"Premium",armRegionName:"eastus",
  meterId:"meter_1",currencyCode:"USD",type:"Consumption",tierMinimumUnits:0,retailPrice:10,
  unitOfMeasure:"1/Month",location:"East US",serviceFamily:"Storage",unitPrice:10,
};
const input = { lineId:"L1",quantity:"2",unit:"1/Month",meter:"Disk",purchaseOption:"payg",service:"Storage",sku:"SSD" };

it("rejects stale, wrong-location and ambiguous rates without manufacturing zero costs",async ()=>{
  const mock=vi.spyOn(azure,"queryPrices").mockResolvedValue({items:[row],source:"stale",fetchedAt:now});
  expect((await estimate("services",{ lines:[input] })).totals.monthly).toBeNull();
  mock.mockResolvedValue({items:[{...row,armRegionName:"westus"}],source:"live",fetchedAt:now});
  expect((await estimate("services",{ lines:[input] })).coverage).toBe("unavailable");
  expect((await call("rates_lookup",{...ws,service:"Storage",sku:"SSD",currency:"USD",region:"eastus"})).alternatives).toEqual(["westus"]);
  mock.mockResolvedValue({items:[row,{...row,meterId:"other"}],source:"live",fetchedAt:now});
  expect((await call("rates_lookup",{...ws,service:"Storage",sku:"SSD",currency:"USD",region:"eastus"})).status).toBe("ambiguous");
});

it("bills tiered usage only above the allowance and spreads a term once",async ()=>{
  const mock=vi.spyOn(azure,"queryPrices").mockResolvedValue({items:[{...row,retailPrice:0},{...row,tierMinimumUnits:1}],source:"cache",fetchedAt:now});
  expect((await estimate("services",{ lines:[input] })).totals).toEqual({monthly:"10",annual:"120",upfront:"0"});
  mock.mockResolvedValue({items:[{...row,type:"Reservation",reservationTerm:"1 Year",retailPrice:120}],source:"live",fetchedAt:now});
  expect((await estimate("services",{lines:[{...input,purchaseOption:"reservation_1y",unit:"1 Year"}]})).totals)
    .toEqual({monthly:"20",annual:"240",upfront:"0"});
});

it("requires Power BI licence coverage before reporting a complete capacity price",async ()=>{
  vi.spyOn(fabric,"fabricRates").mockResolvedValue({region:"eastus",source:"live",pricedAt:now,payg:1,hot:.5,
    ri1:null,ri3:null,cool:null,cold:null,hotDr:null,coolDr:null,coldDr:null,cache:null,spark:null});
  const q={scenario:"pilot",capacityUnits:4,activeHours:176,hotGB:400,publishers:3,viewers:15,oneLakeDR:false};
  const partial=await estimate("fabric",q);
  expect(partial.pricedSubtotal).toBe("904");
  expect(partial.totals.monthly).toBeNull();
  const complete=await estimate("fabric",{...q,coveredPublishers:3,coveredViewers:15});
  expect(complete.totals.monthly).toBe("904");
});

it("preserves AVD pool sizing without adding worked-example allowances",async ()=>{
  vi.spyOn(desktop,"avdRetail").mockResolvedValue({region:"eastus",pricedAt:now,cached:true,externalAvailable:true,
    rates:{payg:2,reserved:1,savings:1,disk:3,files:1,apps:1,desktop:10}});
  const pool={users:25,peak:20,usersPerHost:5,spareHosts:1,peakHours:176,offHoursHosts:1,profileGiBPerUser:30};
  const q={internal:pool,external:pool,licensedInternal:25,activeExternal:22,fullDesktopExternal:10,hostSku:"Standard_D8s_v5"};
  expect((await estimate("avd",q,{currency:"CAD"})).totals.monthly).toBe("7378");
  await expect(estimate("avd",{...q,hostSku:"Other"})).rejects.toThrow(/D8s/);
});

it("passes cache and Batch assumptions to the same AI quote engine as the portal",async ()=>{
  vi.spyOn(tokens,"tokenPrices").mockImplementation(async (region,currency,names=[])=>({
    region,currency,fetchedAt:now,source:"live",rates:Object.fromEntries(names.map(n=>[n,1])),
  }));
  const result=await estimate("ai",{modelId:"gpt-5-mini",requestsPerDay:1000,daysPerMonth:10,inputTokens:2000,
    outputTokens:1000,cachedPct:50,batchPct:25});
  expect(Number(result.totals.monthly)).toBeCloseTo(30);
  expect(result.lines.map((l:Data)=>l.quantity)).toEqual(["10000000","10000000","10000000"]);
});
