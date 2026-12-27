import {it,expect} from "vitest";
import {costModels} from "./catalog";
import {excludedServices} from "./region-guide";
import {REGIONS} from "../azure/regions";
import {CURRENCIES, type CurrencyCode} from "../pricing/types";
import type {ModelQuote} from "./types";
import {matchesQuote} from "../architecture/comparison";

const staging=process.env.MERIDIAN_STAGED_ORIGIN;
const origin=staging && /^http:\/\/127\.0\.0\.1:\d+$/.test(staging) ? staging : "https://pricing.azuretools.wiki";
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

const live=it.runIf(process.env.npm_lifecycle_event==="test:live:architectures");

live("checks all public pages, regional menus, links and USD and CAD quotes using real network responses",async()=>{
  const {chromium}=await import("playwright");
  const launch=()=>chromium.launch({timeout:12000});
  const failures:string[]=[];
  expect(new Set(costModels.map(m=>m.id)).size).toBe(55);
  let index=0,nextStart=0;
  async function worker(){
    while(index<costModels.length){
      const i=index++;
      const model=costModels[i], id=model.id;
      const start=Math.max(Date.now(),nextStart);
      // Leave headroom under both public limits during currency switches
      // and region changes (up to three default reads or two quote POSTs).
      nextStart=start+3700;
      await pause(start-Date.now());
      const isolated=await launch();
      const page=await isolated.newPage({viewport:{width:1360,height:900},reducedMotion:"reduce"});
      page.setDefaultTimeout(7000);
      const report:Record<string,unknown>={id};
      const issues:string[]=[];
      const check=(good:boolean,label:string)=>{if(!good) issues.push(label);};
      let phase="navigation";
      page.on("pageerror",()=>issues.push("pageerror"));
      async function visit(){
        const watch=async(fragment:string,key:string)=>{
          const time=Date.now();
          const reply=await page.waitForResponse(r=>{
            const url=new URL(r.url());
            if(url.origin!==origin || url.pathname!==fragment) return false;
            if(key==="menu") return url.searchParams.get("id")===id;
            if(key==="change") return r.request().method()==="POST";
            if(r.request().method()==="POST") return key==="currency" && r.request().postDataJSON().currency==="CAD";
            return url.searchParams.has("batch") && (url.searchParams.get("currency")??"USD")===(key==="currency" ? "CAD" : "USD");
          },{timeout:30000}).catch(()=>null);
          if(!reply) return;
          report[key]=[reply.status(),Date.now()-time];
          if(!reply.ok()) return {status:reply.status(),body:{}};
          return {status:reply.status(),body:await reply.json().catch(()=>({}))};
        };
        const batch=watch("/api/cost-models","default");
        const menu=watch("/api/cost-models/regions","menu");
        const res=await page.goto(origin+"/architectures/"+id,{waitUntil:"domcontentloaded",timeout:30000});
        report.http=res?.status();
        if(!res?.ok() || !page.url().startsWith(origin+"/architectures/"+id)) throw Error("landing");
        phase="dropdown";
        const region=page.getByRole("combobox",{name:"Azure region",exact:true});
        await region.waitFor();
        phase="responses";
        const [data,prices]=await Promise.all([menu,batch]);
        phase="status";
        report.api=[data?.status,prices?.status];
        check(data?.status===200 && data.body.id===id,"coverage");
        await page.waitForFunction(()=>!document.querySelector("header [role=status]")?.textContent?.includes("Checking regional"),undefined,{timeout:1800,polling:120}).catch(()=>issues.push("pending"));
        const expected=REGIONS.filter(r=>r.id!=="global" && !excludedServices(id,r.id).length && !data?.body.primary?.[r.id]).map(r=>r.id);
        phase="options";
        const options=await region.locator("option:enabled").evaluateAll(nodes=>nodes.map(n=>(n as HTMLOptionElement).value));
        report.regions=options.length;
        report.checks=data?.body.checks?.primary?.length;
        check(await region.inputValue()===model.region,"default");
        check(options.length>0 && new Set(options).size===options.length && options.every(o=>expected.includes(o)) &&
          expected.every(r=>options.includes(r)||r===model.secondaryRegion),"menu options");
        check(await page.evaluate(()=>document.body.textContent?.includes("Which region should I choose?")===true),"guide");
        if(model.secondaryRegion){
          const second=region.locator("xpath=../..").locator("xpath=..").getByRole("combobox").nth(1);
          check(await second.inputValue()===model.secondaryRegion,"standby");
          check(await second.locator('option:enabled[value="'+model.region+'"]').count()===0,"duplicate site");
        }
        phase="cost";
        const currency=page.getByRole("combobox",{name:"Estimate currency",exact:true});
        check(await currency.inputValue()==="USD","initial currency");
        const codes=await currency.locator("option:enabled").evaluateAll(nodes=>nodes.map(n=>(n as HTMLOptionElement).value));
        check(codes.length===CURRENCIES.length && CURRENCIES.every(c=>codes.includes(c)),"currency options");
        const dom=async(q?:ModelQuote,code:CurrencyCode="USD")=>{
          if(!q){issues.push(phase+" no quote");return;}
          check(q.currency===code && await currency.inputValue()===code,phase+" currency");
          await page.waitForFunction(({total,code})=>{
            const node=document.querySelector("[data-live-total]");
            return node?.getAttribute("data-currency")===code && node.textContent?.includes(code) &&
              Math.abs(Number(node.getAttribute("data-live-total"))-total)<0.00001;
          },{total:q.monthly,code},{timeout:10000});
          const rows=await page.locator("td[data-charge]").evaluateAll(nodes=>nodes.map(n=>({
            amount:Number(n.getAttribute("data-charge")),label:n.textContent??"",
          })));
          check(rows.length===q.lines.length && Math.abs(rows.reduce((s,x)=>s+x.amount,0)-q.monthly)<0.00001 &&
            rows.every(r=>r.amount===0 || r.label.includes(code)),phase+" displayed charges");
          check((await page.locator("[data-live-annual]").first().innerText()).includes(code),phase+" annual currency");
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
        phase="CAD pricing";
        const cad=watch("/api/cost-models","currency");
        await currency.selectOption("CAD");
        const result=await cad;
        const entry=result?.body.results?.find((v:{id:string})=>v.id===id)??result?.body;
        const canadian:ModelQuote|undefined=entry?.quote;
        report.cad=canadian?.monthly??entry?.error;
        check(matchesQuote(canadian,model,model.inputs.map(i=>i.initial),undefined,"CAD"),"CAD roles and totals");
        check(!!canadian && canadian.monthly!==found?.quote?.monthly &&
          canadian.lines.every(l=>!l.monthly || l.usage.includes("CAD")),"CAD meter rates");
        await dom(canadian,"CAD");
        check(new URL(page.url()).searchParams.get("currency")==="CAD","CAD link");
        phase="restore USD";
        await currency.selectOption("USD");
        await dom(found?.quote);
        phase="relocate";
        const other=["northcentralus","eastus","canadaeast","westeurope","eastus2","westus3",...options].find(r=>
          options.includes(r) && r!==model.region && r!==model.secondaryRegion && !REGIONS.find(x=>x.id===r)?.access);
        if(other){
          report.other=other;
          const post=watch("/api/cost-models","change");
          await region.selectOption(other);
          phase="regional price";const priced=await post;
          report.repriced=priced?.body.quote?.monthly??priced?.body.error;
          check(new URL(page.url()).searchParams.get("region")===other,"link");
          check(await region.inputValue()===other,"selection");
          if(priced?.body.quote) check(matchesQuote(priced.body.quote,{...model,region:other},model.inputs.map(i=>i.initial)),"relocated roles");
          await dom(priced?.body.quote);
        }else issues.push("no alternate");
        phase="width";
        check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"desktop overflow");
        // Verify the narrow layout without a second round of Azure requests.
        await page.setViewportSize({width:390,height:844});
        await pause(120);
        check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"mobile overflow");
        check(await currency.isVisible() && await region.isVisible(),"mobile controls");
      }
      let timer:ReturnType<typeof setTimeout>|undefined;
      try{
        await Promise.race([visit(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("page deadline")),90000);})]);
      }catch(e){issues.push(phase+" "+String(e).split("\n")[0].slice(0,130));}
      finally{
        console.log("[site]",JSON.stringify({...report,issues}));
        if(issues.length)failures.push(id);
        clearTimeout(timer);
        await Promise.race([isolated.close().catch(()=>{}),pause(900)]);
      }
    }
  }
  await Promise.all(Array.from({length:5},()=>worker()));
  expect(index).toBe(costModels.length);
  expect(failures).toEqual([]);
},545000);

live("keeps the AKS walkthrough in West Europe and isolates the cost of two more application nodes in EUR",async()=>{
  const {chromium}=await import("playwright");
  const browser=await chromium.launch();
  try {
    const page=await browser.newPage({viewport:{width:1360,height:900},reducedMotion:"reduce"});
    page.setDefaultTimeout(15000);
    const click=(name:string)=>page.getByRole("button",{name,exact:true}).click();
    await page.goto(origin+"/demo?model=aks-prod&region=westeurope&sample=about&currency=EUR#costing");
    await click("Choose region →");
    expect(await page.getByRole("combobox",{name:"Azure region",exact:true}).inputValue()).toBe("westeurope");
    await click("Set usage →");
    const input=(name:string)=>page.getByRole("combobox",{name,exact:true}).inputValue();
    expect(await input("AKS application nodes")).toBe("8");
    expect(await input("Internet egress (GB)")).toBe("2000");
    const price=async(nodes:number):Promise<ModelQuote>=>{
      const reply=await page.waitForResponse(r=>r.url()===origin+"/api/cost-models" &&
        r.request().method()==="POST" && r.request().postDataJSON().values[0]===nodes,{timeout:90000});
      expect(reply.ok()).toBe(true);
      const q:ModelQuote=(await reply.json()).quote;
      const model=costModels.find(m=>m.id==="aks-prod")!;
      expect(matchesQuote(q,{...model,region:"westeurope"},[nodes,4,2000],undefined,"EUR")).toBe(true);
      expect(q.lines.every(l=>l.usageParts && Math.abs(extended(l.usageParts)-l.monthly)<0.00001)).toBe(true);
      return q;
    };
    const [baseline,proposal]=await Promise.all([price(6),price(8),click("Calculate and compare →")]);
    const change=proposal.monthly-baseline.monthly;
    expect(change).toBeGreaterThan(0);
    expect(proposal.lines.filter(line=>baseline.lines.find(b=>b.architectureRole===line.architectureRole)?.monthly!==line.monthly)
      .map(line=>line.architectureRole)).toEqual(["AKS user pool"]);
    const comparison=page.getByRole("region",{name:"Monthly comparison"});
    await comparison.waitFor();
    expect(await comparison.getAttribute("data-currency")).toBe("EUR");
    const visible=(await comparison.innerText()).replace(/\s/g,"");
    const amount=(n:number)=>n.toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2});
    for(const n of [baseline.monthly,proposal.monthly,change]) expect(visible).toContain("EUR"+amount(n));
    console.log("[aks-eur]",JSON.stringify({baseline:baseline.monthly,proposal:proposal.monthly,change}));
  } finally {await browser.close();}
},120000);
