import { REGIONS } from "@/lib/azure/regions";
import { CURRENCIES } from "@/lib/pricing/types";
import type { Architecture, Customer, Draft, Model } from "./workflow";

/** Deliberately limited to planning. Only the template and typed numeric inputs
 * go to the price engine. A sentence cannot be a tool name or a permission. */
export type Scenario = {
  model: Model; region: string; currency: string; secondaryRegion?: string;
  environment: string; task: string; requirements: string; quantities: Record<string,number>;
  rtoMinutes?: number; rpoMinutes?: number;
};
const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
const contains = (words: string, s: string) => (" " + words + " ").includes(" " + s + " ");

const aliases: Record<string,string[]> = {
  avd: ["virtual desktop", "azure virtual desktop", "virtual desktops", "session hosts", "windows desktops"],
  expressroute: ["express route", "er circuit", "er circuits"],
  "serverless-api": ["serverless", "azure functions", "function app"],
  "tenant-gateway": ["ai gateway","saas gateway"], "site-vpn": ["site to site vpn","s2s vpn"],
  "branch-firewall": ["vpn and firewall","branch vpn"], "domain-services": ["active directory","entra sync"],
  "landing-zone": ["landing zone","landing zones"], "ai-rag": ["rag","retrieval augmented generation"],
  "ai-agents": ["agent routing","multi agent"], "ai-copilot": ["copilot"],
  "ai-search": ["ai search"], "ai-training": ["gpu training"], ai: ["document chat"],
  "sql-ag": ["sql always on","sql server always on"], "private-dns": ["private dns","hybrid dns"],
  "web-postgres": ["postgresql","postgres"], "data-warehouse": ["synapse"],
  "aks-prod": ["production aks","aks with redis","aks production"],
  aks: ["aks with elasticsearch","elasticsearch"], "vm-scale-set":["vmss","scale set"],
  "central-monitoring": ["azure monitor","siem"], "private-app": ["private backend"],
  "web-active-active":["active active"], "queue-workers": ["service bus"],
  "canada-dr":["warm standby","canadian dr","canada disaster recovery"], "ai-ptu":["ptu","ptus"], "secure-egress":["nat gateway"],
  "three-tier":["three tier","3 tier"], "file-services":["file shares","file services"],
  "data-factory":["data factory"], "ai-mlops":["mlops"], "sftp-ingestion":["sftp"],
  "iot-streaming": ["iot"], "backup-archive":["cold archive"], "sap-hana":["sap","hana"],
  "ecommerce":["e commerce"], "ai-contact-center":["contact center","contact centre"],
};

// Prefer exact supported names. Never pick the first result for a broad query.
export function chooseArchitecture(raw: string, library: Architecture[], current?: string) {
  const words = normalize(raw);
  const exact = library.filter(a => words === normalize(a.title) || words === normalize(a.architectureId) && !["ai","aks"].includes(words));
  if (exact.length===1) return {chosen:exact[0],choices:[]};
  const direct = library.filter(a => {
    const id=a.architectureId;
    const names = [normalize(a.title),...(aliases[id]??[])];
    if (!["ai","aks"].includes(id)) names.push(normalize(id));
    return names.some(name => contains(words,name));
  });
  if (direct.length) return {chosen:direct.length===1 ? direct[0] : undefined,choices:direct};
  const topic=words.match(/\b(aks|kubernetes|ai|sql|vpn|api|web app|app service|backup|gpu)\b/)?.[0];
  const previous = library.find(a=>a.architectureId===current);
  if (previous && (!topic || contains(normalize(previous.title+" "+previous.architectureId),topic))) return {chosen:previous,choices:[]};
  const terms = [...new Set(words.split(" ").filter(t=>t.length>2 && !/^(?:with|design|build|price|plan|cost|costing|azure|region|the|and|for|our|how|many|what|using|need|canada|east|west|central|monthly|user|deployment|production|estimate|give|from|please|use|add|change|per)$/.test(t)))];
  const ranked = library.map(a=>{
    const title=normalize(a.title+" "+a.architectureId);
    const index=normalize(a.purpose);
    const score=terms.reduce((n,t)=>n+(contains(title,t)?4:contains(index,t)?1:0),0) +
      (topic && contains(title,topic==="kubernetes"?"aks":topic)?5:0);
    return {a,score};
  }).filter(x=>x.score>0).sort((a,b)=>b.score-a.score);
  return {chosen:undefined,choices:ranked.slice(0,5).map(x=>x.a)};
}

const regions=REGIONS.filter(r=>r.id!=="global");
const locations = new Map<string,string>();
for(const r of regions) {
  locations.set(r.id,r.id);
  locations.set(r.name.toLowerCase(),r.id);
}
const regionToken = new RegExp("\\b("+[...locations.keys()].sort((a,b)=>b.length-a.length).join("|")+")\\b","gi");
const currencyToken = new RegExp("\\b("+CURRENCIES.join("|")+")\\b","gi");
const synonyms: Record<string,string[]> = {
  circuits:["circuits?","express ?route circuits?"], sessionHosts:["hosts?","session hosts?","avd hosts?"],
  profileGB:["profiles?","profile storage","fslogix profiles?","fslogix storage"], logGB:["logs?","logging","log ingestion"],
  inboundGB:["inbound","ingress","blob writes"], outboundGB:["outbound","egress","blob reads"],
  egressGB:["egress","outbound"], storageGB:["storage","blob storage"], billingZone:["billing zone","zone"],
  callsMillions:["api calls?","calls?","requests?"], throughputUnits:["throughput units?"],
  applicationNodes:["app nodes?","application nodes?"],aksAppNodes:["app nodes?","aks nodes?","application nodes?","aks application nodes?"],
  p30Volumes:["p30 volumes?","p30 persistent volumes?"], orchestrationVMs:["orchestration vms?"],
  t4VMs:["t4 vms?","t4 inference vms?"], documentTB:["documents?","document storage"],
  standbyServers:["standby servers?"],primaryServers:["primary servers?"],replicationGB:["replication","replication traffic"],
  appServers:["app servers?","application servers?"],cosmosGB:["cosmos storage","cosmos db storage"],
  firewallTB:["firewall traffic"], protectedServers:["protected servers?"],
};
const count:Record<string,number>={one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10};
type Field=Model["fields"][number];
function quantity(words:string,f:Field) {
  const key = f.key.replace(/([a-z])([A-Z])/g,"$1 $2").toLowerCase();
  const label=normalize(f.label.split("(")[0]);
  const names = [label,normalize(key),...(synonyms[f.key]??[])].filter(Boolean).sort((a,b)=>b.length-a.length).join("|");
  const value="(-?\\d+(?:\\.\\d+)?)\\s*(thousand|million|tb|gb|m|k)?";
  const match = words.match(new RegExp("(?:^|[\\s,(])"+value+"\\s+(?:of )?(?:"+names+")\\b")) ??
    words.match(new RegExp("\\b(?:"+names+")(?:\\s*[:=]\\s*|\\s+(?:(?:to|of|is)\\s+)?)"+value+"\\b"));
  if(!match)return;
  const unit=match[2]||"";
  const n=Number(match[1]);
  if(unit==="tb" || unit==="gb") {
    if(!/(GB|TB)$/.test(f.key))return;
    return {amount:n*(unit==="tb"?1000:1)/(f.key.endsWith("TB")?1000:1),matched:match[0]};
  }
  const quantity=n*(["m","million"].includes(unit)?1e6:["k","thousand"].includes(unit)?1e3:1);
  const scale=/millions/i.test(f.label)?1e6:/thousands/i.test(f.label)?1e3:1;
  return {amount:quantity/scale,matched:match[0]};
}
function minutes(words:string,token:string) {
  const m=words.match(new RegExp("\\b(?:"+token+")\\s*(?:of|=|is|:|to)?\\s*(-?\\d+(?:\\.\\d+)?)(?:\\s*(hours?|hrs?|h|days?|d|minutes?|mins?|m|seconds?|secs?|s))?\\b"));
  if(!m)return;
  return {amount:Number(m[1])*(m[2]?.startsWith("h")?60:m[2]?.startsWith("d")?1440:m[2]?.startsWith("s")?1/60:1),matched:m[0]};
}
const validQuantity=(f:Field,q:number)=>Number.isSafeInteger(q) && q>=f.minimum && q<=f.maximum && (q-f.minimum)%f.step===0;
const validTarget=(t?:number)=>t==null || Number.isInteger(t) && t>=0 && t<=1e9;
/** Confirmation can acknowledge assumptions. It must never submit an invalid field. */
export function validInputs(scenario:Scenario) {
  return scenario.region!==scenario.secondaryRegion && validTarget(scenario.rtoMinutes) && validTarget(scenario.rpoMinutes) &&
    scenario.model.fields.every(f=>validQuantity(f,scenario.quantities[f.key]));
}
export function resolveScenario(raw:string,model:Model,customer:Customer,last?:Scenario) {
  const previous=last?.model.architectureId===model.architectureId ? last : undefined;
  const words=raw.toLowerCase().replace(/(\d),(?=\d{3}\b)/g,"$1").replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten)\b/g,w=>String(count[w])).replace(/\s+/g," ");
  const warnings:string[]=[];
  const matched=Array.from(words.matchAll(regionToken));
  const places=[...new Set(matched.map(m=>locations.get(m[0])!))];
  // A recovery site can be named first. Respect an explicit label before
  // falling back to the order of locations in the request.
  const role=matched.map(m=>words.slice(0,m.index).match(/\b(primary|secondary|dr|recovery|failover|standby|replica)(?: (?:site|region|location))?(?: (?:is|in|to|at))?[\s:=]*$/)?.[1]);
  if (places.length===2 && matched.length===2 &&
      (role[1]==="primary" || (role[0] && role[0]!=="primary"))) places.reverse();
  const currencies=[...new Set((words.match(currencyToken)??[]).map(c=>c.toUpperCase()))];
  const env=words.match(/\b(production|prod|pilot|development|dev|test)\b/)?.[1];
  const task=/\b(?:estimate|cost|costing|price|pricing|quote) only\b/.test(words)?"estimate":
    /\bdesign only\b/.test(words)?"design":/\b(?:full plan|deployment plan|runbook)\b/.test(words)?"plan":undefined;
  const rto=minutes(words,"rto|recovery time"),rpo=minutes(words,"rpo|recovery point");
  const recoveryOnly=places.length===1 && Boolean(role[0] && role[0]!=="primary");
  const region=(!recoveryOnly && places.length>0?places[0]:undefined) ?? previous?.region ?? (regions.some(r=>r.id===customer.region)?customer.region!:model.primaryRegion);
  const sameSite=places.length===1 && role.includes("primary") && role.some(r=>r && r!=="primary");
  const secondaryRegion=(recoveryOnly||sameSite?places[0]:places[1])??previous?.secondaryRegion??model.secondaryRegion??undefined;
  const currency=currencies[0]??previous?.currency??customer.currency;
  if (places.length>2 || (places.length===2 && !/\b(?:primary|secondary|dr|recovery|failover|standby|replica)\b/.test(words))) warnings.push("Choose one primary region. Label the other location as the recovery region, or run each region separately.");
  if ((!places.length || recoveryOnly) && !previous) warnings.push("Which Azure region should I use? Review the suggested primary region below.");
  if (currency && currencies.length>1) warnings.push("Choose one currency for this estimate.");
  if (region===secondaryRegion) warnings.push("Choose a recovery region different from the primary region.");
  if (secondaryRegion && !model.secondaryRegion) warnings.push("The recovery region is a design target. Its additional infrastructure needs a separate estimate.");
  if (model.architectureId==="avd" && /\b\d+\s*[- ]?users?\b/.test(words)) warnings.push("AVD here is sized by session hosts. Confirm concurrency and host density in AVD costing before setting the host count.");
  if (/\b(?:baseline|compare|comparison|saved|workbook|upload|calculator export)\b/.test(words)) warnings.push("Use Enter manually to select the saved baseline for a comparison. The values below describe a standalone estimate.");
  if (/\b(?:fabric|power bi)\b/.test(words)) warnings.push("For Fabric capacity and licence coverage, use the dedicated Fabric costing engine.");
  const quantities:Record<string,number>={};
  // Account for each numeric input, including requests mixing a supported
  // field and an unsupported quantity. Never guess the price of the latter.
  let stripped=words.replace(regionToken," ");
  if(rto)stripped=stripped.replace(rto.matched," ");
  if(rpo)stripped=stripped.replace(rpo.matched," ");
  const overrides:string[]=[];
  for (const field of model.fields) {
    const candidate=quantity(stripped,field);
    quantities[field.key]=candidate?.amount??previous?.quantities[field.key]??field.default;
    if (candidate) {
      overrides.push(field.key);
      stripped=stripped.replace(candidate.matched," ");
    }
    const q=quantities[field.key];
    if (!validQuantity(field,q)) warnings.push("Check "+field.label+" ("+field.minimum+"–"+field.maximum+" in steps of "+field.step+").");
  }
  const scenario:Scenario={
    model,region,secondaryRegion,currency,quantities,environment:env==="prod"?"production":env==="dev"?"development":env??previous?.environment??"pilot",
    task:task??previous?.task??"plan",rtoMinutes:rto?.amount??previous?.rtoMinutes,rpoMinutes:rpo?.amount??previous?.rpoMinutes,
    requirements:previous ? (raw+"\nEarlier requests follow. The selected inputs and latest request take precedence.\n"+previous.requirements).slice(0,1200) : raw,
  };
  if (!validTarget(scenario.rtoMinutes) || !validTarget(scenario.rpoMinutes)) warnings.push("Enter valid whole minutes for the recovery objectives.");
  if(/\b\d+(?:\.\d+)?\s*(?:gbps|mbps|tbps|vcpu|vcpus)\b/.test(stripped))
    warnings.push("Confirm the network bandwidth and VM sizes separately. Only the listed quantities affect this estimate.");
  else if (/\b\d/.test(stripped)) warnings.push("Some numbers did not match a price field or recovery target. Check the displayed quantities before calculating.");
  const parsed=Boolean(places.length || currencies.length || overrides.length || env || task || rto!=null || rpo!=null);
  if(previous && !parsed) warnings.push("I couldn't identify a change. Try a region, currency, quantity or recovery target.");
  return {scenario,warnings,overrides};
}
export function guidance(draft:Draft,query:string) {
  // A question that also changes the quote needs another run.
  if (query.match(regionToken) || query.match(currencyToken) || /\d|\b(?:one|two|three|four|five|six|seven|eight|nine|ten)\b/i.test(query)) return;
  if (/\b(?:what|show|how much|give|tell|summarize)\b/i.test(query) &&
      /\b(?:total|price|budget|monthly cost|how much)\b/i.test(query) &&
      !/\b(?:missing|blocked|incomplete|largest|highest|most|unpriced)\b/i.test(query)) {
    const e=draft.estimate;
    const complete=e.coverage==="complete";
    const value=complete?e.totals.monthly:e.pricedSubtotal;
    if(!value || Number(value)<=0) return "There is no verified positive monthly amount. Check missing prices and exclusions.";
    const amount=e.currency+" "+value;
    return complete?"The planning estimate is "+amount+" per month. Validate it in Azure Pricing Calculator.":
      "The priced subtotal is "+amount+" per month. A complete total is unavailable. Check missing charges.";
  }
  if (draft.plan && /\b(?:next step|where do (?:we|i) start|what(?:'s| is) next|first step)\b/i.test(query)) {
    const step=draft.plan.steps[0];
    if (step) return [draft.plan.blockers[0],step.phase+" · "+step.ownerRole+".",step.task,step.acceptance].filter(Boolean).join(" ");
  }
  if (/\b(?:why|what|which|explain|show)\b/i.test(query) && /\b(?:blocked|blockers?|missing|incomplete|readiness|unpriced)\b/i.test(query)) {
    const gaps=[...draft.estimate.warnings,...(draft.plan?.blockers??[]),...(draft.design?.openQuestions??[])];
    return gaps.length?gaps.slice(0,3).join(" "):"No open pricing gaps were reported for this scope. Check the exclusions before using the estimate.";
  }
  if (/\b(?:cost driver|costs? the most|largest|biggest|expensive|highest)\b/i.test(query)) {
    const top=draft.estimate.lines.filter(l=>l.monthly!=null && Number(l.monthly)>0).sort((a,b)=>Number(b.monthly)-Number(a.monthly))[0];
    return top?"The largest priced monthly line is "+top.service+" · "+top.sku+" at "+draft.estimate.currency+" "+top.monthly+". "+top.formula:
      "I don't have a verified positive monthly line to rank. Check the pricing warnings in the estimate.";
  }
}

