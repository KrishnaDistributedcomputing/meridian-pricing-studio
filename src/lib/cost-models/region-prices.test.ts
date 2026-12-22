import {afterEach,expect,it,vi} from "vitest";
import * as retail from "../azure/client";
import {REGIONS} from "../azure/regions";
import {costModels} from "./catalog";
import {priceModel} from "./pricing";
import {excludedServices,placementIssue} from "./region-guide";
import {regionalCoverage} from "./region-prices";
import {locate} from "./regions";

const base = costModels.find(m=>m.id==="tenant-gateway")!;
const site = "northcentralus";
const selected = locate(base,site)!;
const values = base.inputs.map(i=>i.initial);
const row = (serviceName:string,productName:string,skuName:string,meterName:string,unitOfMeasure:string,retailPrice:number,tierMinimumUnits=0) =>
  ({serviceName,productName,skuName,meterName,unitOfMeasure,retailPrice,unitPrice:retailPrice,tierMinimumUnits,
    armRegionName:site,type:"Consumption",currencyCode:"USD",meterId:meterName,location:site,serviceFamily:serviceName});
const apim = row("API Management","API Management","Standard v2","Standard v2 Unit","1 Hour",0.9589);
const rates = [
  apim,
  row("Foundry Models","Azure OpenAI GPT5","GPT 5 Mini Inpt Glbl","GPT 5 Mini Inpt Glbl 1M Tokens","1M",0.25),
  row("Foundry Models","Azure OpenAI GPT5","GPT 5 Mini outpt Glbl","GPT 5 Mini outpt Glbl 1M Tokens","1M",2),
  row("Log Analytics","Log Analytics","Analytics Logs","Analytics Logs Data Ingestion","1 GB",0),
  row("Log Analytics","Log Analytics","Analytics Logs","Analytics Logs Data Ingestion","1 GB",2.76,5),
  row("Storage","General Block Blob v2","Cool LRS","Cool LRS Data Stored","1 GB/Month",0.0152),
];
const live = (items:retail.RetailItem[]) => ({items,source:"live" as const,fetchedAt:new Date().toISOString()});
afterEach(()=>vi.restoreAllMocks());

it("keeps the published examples valid and distinguishes AI deployment availability from retail coverage",async()=>{
  for (const model of costModels) expect(placementIssue(model),model.id).toBe("");
  expect(REGIONS.filter(r=>!excludedServices(base.id,r.id).length)).toHaveLength(26);
  expect(excludedServices(base.id,"canadacentral")).toEqual(["GPT-5 mini Global Standard"]);
  const call = vi.spyOn(retail,"queryPrices").mockResolvedValue(live([]));
  await expect(priceModel(locate(base,"canadacentral")!,values)).rejects.toThrow(/GPT-5 mini/);
  expect(call).not.toHaveBeenCalled();
});
it("quotes all five North Central US meters in one request and applies the free log tier once",async()=>{
  const call = vi.spyOn(retail,"queryPrices").mockResolvedValue(live([...rates,
    {...apim,armRegionName:"eastus",retailPrice:123}, {...apim,skuName:"Premium v2",retailPrice:567},
    {...apim,type:"Reservation",retailPrice:222},{...apim,unitOfMeasure:"1/Month",retailPrice:50}]));
  const {quote} = await priceModel(selected,values);
  expect(quote.lines).toHaveLength(5);
  expect(quote.lines.every(line=>line.region===site)).toBe(true);
  expect(quote.monthly).toBeCloseTo(0.9589*730+120*0.25+30*2+45*2.76+100*0.0152,4);
  expect(call).toHaveBeenCalledTimes(1);
});
it("uses an exact lookup if the grouped response missed a regional unit",async()=>{
  const call = vi.spyOn(retail,"queryPrices").mockResolvedValueOnce(live(rates.slice(1))).mockResolvedValue(live([apim]));
  const {quote} = await priceModel(selected,values);
  expect(quote.lines).toHaveLength(5);
  expect(call).toHaveBeenCalledTimes(2);
  expect(call.mock.calls[1][0].filter).toContain("armRegionName eq 'northcentralus'");
});
it("filters only confirmed gaps and refuses incomplete or conflicting prices",async()=>{
  const call = vi.spyOn(retail,"queryPrices").mockResolvedValue(live([...rates,
    {...apim,armRegionName:"eastus",skuName:"Premium v2"}, {...apim,armRegionName:"eastus",retailPrice:0}]));
  const coverage = await regionalCoverage(base);
  expect(coverage.checks.primary).toHaveLength(5);
  expect(coverage.primary[site]).toBeUndefined();
  expect(coverage.primary.eastus).toContain("API Management Standard v2");
  expect(coverage.secondary).toEqual({});
  call.mockResolvedValue(live([{...apim,armRegionName:"eastus"}, ...rates.slice(1)]));
  await expect(priceModel(selected,values)).rejects.toThrow(/API Management Standard v2/);
  call.mockResolvedValue(live([...rates,{...apim,retailPrice:7}]));
  await expect(priceModel(selected,values)).rejects.toThrow(/API Management Standard v2/);
});
it("does not blacklist all regions when Azure omits a meter or returns stale prices",async()=>{
  const call = vi.spyOn(retail,"queryPrices").mockResolvedValue(live(rates.slice(1)));
  expect((await regionalCoverage(base)).primary[site]).toBeUndefined();
  call.mockResolvedValue({...live(rates),source:"stale"});
  await expect(regionalCoverage(base)).rejects.toThrow(/fresh/);
});

it("checks each design from server-defined inputs and keeps primary and secondary SQL rates distinct",async()=>{
  const sql = (size:string,armRegionName:string)=>({
    ...row("SQL Database","SQL Database Single General Purpose - Compute Gen5",size+" vCore",size+" vCore","1 Hour",0.4),
    armRegionName,
  });
  vi.spyOn(retail,"queryPrices").mockResolvedValue(live([sql("4","canadacentral"),sql("2","canadaeast")]));
  for(const model of costModels) {
    const coverage=await regionalCoverage(model);
    expect(coverage.id).toBe(model.id);
    if(model.id==="canada-dr") {
      expect(coverage.primary.canadaeast).toContain("SQL Database · GP Gen5 4 vCore");
      expect(coverage.secondary.canadacentral).toContain("SQL Database · GP Gen5 2 vCore");
      expect(coverage.primary.canadacentral).toBeUndefined();
      expect(coverage.secondary.canadaeast).toBeUndefined();
    }
  }
});
