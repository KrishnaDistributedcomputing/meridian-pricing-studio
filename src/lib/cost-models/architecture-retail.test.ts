import {it,expect,vi} from "vitest";
import {costModels} from "./catalog";
import {priceModel} from "./pricing";
import {regionalCoverage} from "./region-prices";
import {locate} from "./regions";
import {excludedServices} from "./region-guide";
import {REGIONS} from "../azure/regions";

vi.mock("../db",()=>({sql:vi.fn(async()=>[])}));
it("checks primary and standby filters against uncached Azure retail lookups",async()=>{
  const errors:string[]=[];
  for(const model of costModels) {
    const {id,region,secondaryRegion}=model;
    try {
      const data=await regionalCoverage(model);
      const available=REGIONS.filter(r=>r.id!=="global" && !r.access && !excludedServices(id,r.id).length && !data.primary[r.id]).map(r=>r.id);
      const other=["northcentralus","eastus","canadaeast","westeurope","eastus2","westus3",...available]
        .find(r=>available.includes(r) && r!==region && r!==secondaryRegion);
      const missing=[...data.primary[region]??[],...(secondaryRegion ? data.secondary[secondaryRegion]??[] : [])];
      const next=other && locate(model,other);
      const result=next && await priceModel(next,model.inputs.map(i=>i.initial));
      console.log("[regional-run]",JSON.stringify([id,region,secondaryRegion,data.checks.primary.length,data.checks.secondary.length,available.length,missing,other,result && result.quote.monthly]));
      if(!result || result.quote.monthly<=0 || missing.length) errors.push(id);
    } catch(e) {
      console.log("[regional-run]",JSON.stringify([id,String(e).slice(0,390)]));
      errors.push(id);
    }
  }
  expect(errors).toEqual([]);
},590000);
