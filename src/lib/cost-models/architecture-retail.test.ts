import {it,expect,vi} from "vitest";
import {BATCH_SIZE} from "./types";
import {retailRetrySeconds} from "../azure/client";
import {costModels} from "./catalog";
import {priceModel} from "./pricing";
import {regionalCoverage} from "./region-prices";
import {locate} from "./regions";
import {excludedServices} from "./region-guide";
import {REGIONS} from "../azure/regions";

vi.mock("../db",()=>({sql:vi.fn(async()=>[])}));
it.runIf(process.env.npm_lifecycle_event==="test:live:retail")("checks primary and standby filters against uncached Azure retail lookups",async()=>{
  const errors:string[]=[];
  for(const model of costModels) {
    const {id,region,secondaryRegion}=model;
    try {
      const data=await regionalCoverage(model).catch(async e=>{
        const seconds=retailRetrySeconds(e);
        if(!seconds || seconds>180) throw e;
        console.log("[retry]",id,seconds);
        await new Promise(resolve=>setTimeout(resolve,1000*(seconds+1)));
        return regionalCoverage(model);
      });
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

it.runIf(process.env.npm_lifecycle_event==="test:live:retail")("compares each public default with a separate Microsoft retail pricing run",async()=>{
  const errors:string[]=[];
  const origin="https://pricing.azuretools.wiki";
  for(let start=0;start<costModels.length;start+=BATCH_SIZE){
    const batch=Math.floor(start/BATCH_SIZE);
    const response=await fetch(origin+"/api/cost-models?batch="+batch,{signal:AbortSignal.timeout(60000)});
    expect(response.status,"public pricing batch "+batch).toBe(200);
    const payload=await response.json() as {results:{id:string;quote?:import("./types").ModelQuote;error?:string}[]};
    for(const model of costModels.slice(start,start+BATCH_SIZE)){
      const entry=payload.results.find(v=>v.id===model.id);
      const published=entry?.quote;
      if(!published){
        console.log("[compare]",JSON.stringify([model.id,entry?.error??"no public response"]));
        errors.push(model.id);continue;
      }
      try{
        const {quote:now}=await priceModel(model,model.inputs.map(i=>i.initial));
        const issues=now.lines.filter(line=>{
          const page=published.lines.find(l=>l.architectureRole===line.architectureRole);
          return !page || page.region!==line.region || page.commitment!==line.commitment ||
            Math.abs(page.monthly-line.monthly)>=0.005 || JSON.stringify(page.usageParts)!==JSON.stringify(line.usageParts);
        }).map(l=>l.role);
        if(issues.length || published.lines.length!==now.lines.length ||
          Math.abs(now.monthly-published.monthly)>=0.005 || Math.abs(now.annual-published.annual)>=0.005 ||
          Math.abs(now.upfront-published.upfront)>=0.005) errors.push(model.id);
        console.log("[compare]",JSON.stringify([model.id,published.monthly,now.monthly,now.lines.length,issues]));
      }catch(e){
        console.log("[compare]",JSON.stringify([model.id,String(e).slice(0,280)]));
        errors.push(model.id);
      }
    }
  }
  expect(errors).toEqual([]);
},610000);

it.runIf(process.env.GITHUB_EVENT_NAME==="pull_request")("checks single quote requests for the previously throttled batch entries",async()=>{
  const {chromium}=await import("playwright");
  const browser=await chromium.launch({channel:"chrome"});
  const errors:string[]=[];
  try{
    const page=await browser.newPage();
    await page.goto("https://pricing.azuretools.wiki/about",{waitUntil:"domcontentloaded"});
    for(const id of ["ai-contact-center","enterprise-bom","ai-training","ai-content"]){
      const model=costModels.find(m=>m.id===id)!;
      const values=model.inputs.map(i=>i.initial);
      const response=await page.evaluate(async payload=>{
        const res=await fetch("/api/cost-models",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload),signal:AbortSignal.timeout(90000)});
        return res.json();
      },{id,values,region:model.region});
      const quote:import("./types").ModelQuote|undefined=response.quote;
      const {quote:reference}=await priceModel(model,values);
      const mismatches=reference.lines.filter(line=>{
        const actual=quote?.lines.find(l=>l.architectureRole===line.architectureRole);
        return !actual || Math.abs(actual.monthly-line.monthly)>=0.005 ||
          JSON.stringify(line.usageParts)!==JSON.stringify(actual.usageParts);
      });
      if(!quote || mismatches.length || quote.lines.length!==reference.lines.length || Math.abs(quote.monthly-reference.monthly)>=0.005) errors.push(id);
      console.log("[individual]",JSON.stringify(quote ? [id,quote.monthly,reference.monthly,reference.lines.length,mismatches.map(l=>l.role)] : [id,response.error]));
    }
  }finally{await browser.close();}
  expect(errors).toEqual([]);
},470000);
