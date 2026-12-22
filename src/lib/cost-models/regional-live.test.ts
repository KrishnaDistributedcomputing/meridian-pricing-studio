import {expect,it,vi} from "vitest";
import {costModels} from "./catalog";
import {locate} from "./regions";
import {priceModel} from "./pricing";
import {regionalCoverage} from "./region-prices";
import {excludedServices} from "./region-guide";
import {REGIONS} from "../azure/regions";

vi.mock("../db",()=>({sql:vi.fn(async()=>[])}));

// Public Azure prices only. No database, user workbook or subscription.
it.runIf(process.env.npm_lifecycle_event==="test:live" || process.env.MERIDIAN_LIVE_PRICES==="1")("prices the complete Shared AI gateway across three eligible regions using current Azure rates",async()=>{
  const base = costModels.find(m=>m.id==="tenant-gateway")!;
  const coverage = await regionalCoverage(base);
  const eligible = REGIONS.filter(r=>!excludedServices(base.id,r.id).length && !coverage.primary[r.id]);
  console.log("[regional] gateway",JSON.stringify(coverage.checks),eligible.length);
  expect(coverage.checks.primary).toHaveLength(5);
  for(const site of ["northcentralus","eastus","canadaeast"]){
    const model = locate(base,site)!;
    expect(coverage.primary[site]).toBeUndefined();
    const {quote} = await priceModel(model,model.inputs.map(i=>i.initial));
    console.log("[regional]",site,quote.monthly,JSON.stringify(quote.lines.map(l=>[l.role,l.monthly])));
    expect(quote.lines).toHaveLength(5);
    expect(quote.lines.every(l=>l.region===site && l.monthly>0)).toBe(true);
    expect(quote.monthly).toBeCloseTo(quote.lines.reduce((sum,line)=>sum+line.monthly,0),2);
  }
},65000);
