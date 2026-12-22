import {it,expect} from "vitest";
import {costModels} from "./catalog";
import {excludedServices} from "./region-guide";
import {REGIONS} from "../azure/regions";
import type {ModelQuote} from "./types";
import {matchesQuote} from "../architecture/comparison";

const origin = "https://pricing.azuretools.wiki";
const pause=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
type Part=string|number|{rate:number};
// Independent monthly reconstruction from itemized units, tiers, term and rate.
// Never evaluate arbitrary formula text received over the network.
function extended(parts:Part[]) {
  let total=0, group=0, outer=1, term=1;
  function add() {group+=term;term=1;}
  function finish() {add();total+=group*outer;group=0;outer=1;}
  for (const part of parts) {
    if(typeof part==="number") term*=part;
    else if(typeof part==="object") term*=part.rate;
    else if(part===" × (") {outer=term;term=1;}
    else if(part===" h ÷ 24) × ") term/=24;
    else if(part.startsWith(" ÷ ")) term/=Number(part.split(" ")[2]);
    else if(part===" + ") add();
    else if(part==="  +  " || part===" + Windows Server licence · ") finish();
    else if(part==="0 units" || part===" upfront") term=0;
    else if(part==="Rate unavailable") return NaN;
  }
  finish();
  return total;
}

it.runIf(process.env.npm_lifecycle_event==="test:live:architectures")("checks all public pages, regional menus, links and quotes using real network responses",async()=>{
  const {chromium}=await import("playwright");
  const browser=await chromium.launch();
  const failures:string[]=[];
  const ctx=await browser.newContext({viewport:{width:1360,height:900}});
  const calculator=async()=>{
    const p=await ctx.newPage();
    try{
      await p.goto("https://azure.microsoft.com/en-us/pricing/calculator/",{waitUntil:"domcontentloaded",timeout:30000});
      await pause(7500);
      console.log("[calculator]",await p.title(),p.frames().map(f=>f.url().split("?")[0].slice(0,90)).slice(0,6));
      for (const frame of p.frames().slice(0,3)) {
        const content=await frame.locator("body").innerText({timeout:3000}).catch(()=>"");
        console.log("[calculator]",content.replace(/\s+/g," ").slice(-1750));
        const machine=frame.getByText("Virtual Machines",{exact:true}).first();
        if(await machine.isVisible()){
          await machine.click({timeout:5000});
          await pause(3500);
          console.log("[calculator]",(await frame.locator("body").innerText()).replace(/\s+/g," ").slice(-2600));
          console.log("[calculator] controls",await frame.locator("select, input:visible").evaluateAll(nodes=>JSON.stringify(nodes.slice(-38).map(n=>[n.id,n.getAttribute("aria-label"),(n as HTMLInputElement).value]))));
        }
      }
    }catch(e){console.log("[calculator]",String(e).split("\n")[0]);}finally{await p.close();}
  };
  const probe=calculator();
  let index=0,nextStart=0;
  async function worker(){
    while(index<costModels.length){
      const i=index++;
      const model=costModels[i], id=model.id;
      const start=Math.max(Date.now(),nextStart);
      nextStart=start+1900;
      await pause(start-Date.now());
      const page=await ctx.newPage();
      page.setDefaultTimeout(22000);
      const report:Record<string,unknown>={id};
      const issues:string[]=[];
      const check=(good:boolean,label:string)=>{if(!good) issues.push(label);};
      let phase="navigation";
      page.on("pageerror",()=>issues.push("pageerror"));
      try{
        const watch=(fragment:string)=>page.waitForResponse(r=>r.url().startsWith(origin+fragment),{timeout:40000})
          .then(async r=>({status:r.status(),body:await r.json()})).catch(()=>undefined);
        const batch=watch("/api/cost-models?batch=");
        const menu=watch("/api/cost-models/regions?");
        const res=await page.goto(origin+"/architectures/"+id,{waitUntil:"domcontentloaded",timeout:30000});
        report.http=res?.status();
        if(!res?.ok() || !page.url().startsWith(origin+"/architectures/"+id)) throw Error("landing");
        phase="dropdown";
        const region=page.getByRole("combobox",{name:"Azure region",exact:true});
        await region.waitFor();
        const [data,prices]=await Promise.all([menu,batch]);
        report.api=[data?.status,prices?.status];
        check(data?.status===200 && data.body.id===id,"coverage");
        await page.getByText("Checking regional Azure prices…",{exact:true}).first().waitFor({state:"hidden",timeout:4500}).catch(()=>issues.push("pending"));
        const expected=REGIONS.filter(r=>r.id!=="global" && !excludedServices(id,r.id).length && !data?.body.primary?.[r.id]).map(r=>r.id);
        const options=await region.locator("option:enabled").evaluateAll(nodes=>nodes.map(n=>(n as HTMLOptionElement).value));
        report.regions=options.length;
        report.checks=data?.body.checks?.primary?.length;
        check(await region.inputValue()===model.region,"default");
        check(options.length>0 && new Set(options).size===options.length && options.every(o=>expected.includes(o)) &&
          expected.every(r=>options.includes(r)||r===model.secondaryRegion),"menu options");
        check(await page.getByText("Which region should I choose?",{exact:true}).isVisible(),"guide");
        if(model.secondaryRegion){
          const second=region.locator("xpath=../..").locator("xpath=..").getByRole("combobox").nth(1);
          check(await second.inputValue()===model.secondaryRegion,"standby");
          check(await second.locator('option:enabled[value="'+model.region+'"]').count()===0,"duplicate site");
        }
        phase="cost";
        const dom=async(q?:ModelQuote)=>{
          if(!q){issues.push(phase+" no quote");return;}
          await page.waitForFunction(total=>Math.abs(Number(document.querySelector("[data-live-total]")?.getAttribute("data-live-total"))-total)<0.00001,q.monthly,{timeout:6000});
          const rows=await page.locator("td[data-charge]").evaluateAll(nodes=>nodes.map(n=>Number(n.getAttribute("data-charge"))));
          check(rows.length===q.lines.length && Math.abs(rows.reduce((s,x)=>s+x,0)-q.monthly)<0.00001,phase+" displayed charges");
          check(Math.abs(Number(await page.locator("[data-live-annual]").first().getAttribute("data-live-annual"))-q.annual)<0.00001,phase+" annual");
          check(q.monthly>0 && q.lines.every(l=>l.usageParts && Math.abs(extended(l.usageParts)-l.monthly)<0.00001),phase+" arithmetic");
          check(Date.now()-Date.parse(q.pricedAt)<21660000,phase+" age");
        };
        const found=prices?.body.results?.find((v:{id:string})=>v.id===id);
        report.base=found?.quote?.monthly??found?.error;
        if(found?.quote){
          const q:ModelQuote=found.quote;
          check(matchesQuote(q,model,model.inputs.map(i=>i.initial)),"roles");
          report.lines=q.lines.map(l=>l.monthly);
        }
        await dom(found?.quote);
        phase="relocate";
        const other=["northcentralus","eastus","canadaeast","westeurope","eastus2","westus3",...options].find(r=>
          options.includes(r) && r!==model.region && r!==model.secondaryRegion && !REGIONS.find(x=>x.id===r)?.access);
        if(other){
          report.other=other;
          const post=watch("/api/cost-models");
          await region.selectOption(other);
          const priced=await post;
          report.repriced=priced?.body.quote?.monthly??priced?.body.error;
          check(new URL(page.url()).searchParams.get("region")===other,"link");
          check(await region.inputValue()===other,"selection");
          if(priced?.body.quote) check(matchesQuote(priced.body.quote,{...model,region:other},model.inputs.map(i=>i.initial)),"relocated roles");
          await dom(priced?.body.quote);
        }else issues.push("no alternate");
        await page.setViewportSize({width:390,height:844});
        await pause(120);
        check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"mobile overflow");
      }catch(e){issues.push(phase+" "+String(e).split("\n")[0].slice(0,130));}
      finally{
        console.log("[site]",JSON.stringify({...report,issues}));
        if(issues.length)failures.push(id);
        await page.close();
      }
    }
  }
  try {
    await Promise.all([worker(),worker(),worker(),probe]);
    expect(index).toBe(55);
    expect(failures).toEqual([]);
  }finally{await browser.close();}
},545000);
