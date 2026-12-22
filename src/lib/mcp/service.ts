import { randomUUID } from "node:crypto";
import { sql } from "../db";
import { checkPermission } from "../rbac";
import { rateLimit } from "../auth";
import { orgId } from "../tenant";
import { type Actor, type Data, InputError, authorize, checked, deny, isObject, scope } from "./contract";
import { artifactPage, costSections, destination, load, write } from "./artifacts";
import { customer, resolveCustomer, costList, previewWorkbook } from "./sources";
import { commit, portalReview, prepare, revision, status } from "./reviews";
import { priceTool } from "./pricing";
import { designTool } from "./design";
import { compare } from "./compare";
import { enqueue, job } from "./jobs";

async function draft(p:Actor,name:string,a:Data):Promise<Data> {
  const c=a.customerId;
  if (!await checkPermission(p.user,"sheets:create")) throw new InputError("You need permission to create estimates.",403);
  if (name==="estimate_calculate") {
    const recordId=await destination(p,c,a.recordId);
    const result=await priceTool(name,a,recordId);
    return write(p,c,name,{recordId,result,architectureId:a.architectureId,grant:scope[name],parents:[],
      ref:result.estimateRef,title:"Planning estimate · "+(a.architectureId??a.engine),
      summary:[result.region,result.currency,result.coverage].join(" · "),sections:costSections(result)});
  }
  if (name==="estimate_compare") {
    const before=await load(p,c,a.beforeRef), after=await load(p,c,a.afterRef);
    const result=compare(before.result,after.result);
    return write(p,c,name,{recordId:after.recordId||before.recordId||randomUUID(),result,ref:result.comparisonRef,
      parents:[before,after],grant:scope[name],title:"Cost comparison",summary:result.comparable?"Comparable totals":"Check comparison basis",
      sections:{findings:JSON.stringify(result)}});
  }
  const e=await load(p,c,a.estimateRef);
  const d=a.designRef?await load(p,c,a.designRef):undefined;
  const plan=a.planRef?await load(p,c,a.planRef):undefined;
  const parents=[e]; if (d) parents.push(d); if (plan) parents.push(plan);
  const recordId=e.recordId||d?.recordId||randomUUID();
  const {result,sections}=await designTool(name,a,{...e.result,architectureId:e.architectureId},
    d?{...d.result,topologyData:JSON.parse(d.sections.topology)}:undefined,plan?.result,recordId);
  const ref=result.readinessRef??result.planRef??result.designRef;
  const title=result.readinessRef?"Readiness checks":result.planRef?"Deployment plan":"Architecture design";
  return write(p,c,name,{recordId,result,ref,parents,sections,grant:scope[name],title,
    summary:result.readinessRef?result.status:"Planning only · "+(a.architectureId??d?.result.architectureId??"Private draft")});
}

async function execute(p:Actor,name:string,a:Data):Promise<Data> {
  if (a.customerId) await customer(p,a.customerId);
  switch (name) {
    case "workspace_context": return {workspaceId:p.org,name:p.name,defaultCurrency:p.currency,defaultRegion:null,
      scopes:p.grants,engines:["architecture","services","fabric","avd","ai"]};
    case "customer_resolve": return resolveCustomer(p,a);
    case "costs_list": return costList(p,a);
    case "workbook_preview": return previewWorkbook(p,a);
    case "architecture_get": case "architecture_search": case "rates_lookup": return priceTool(name,a,"");
    case "estimate_calculate": case "design_compose": case "plan_compose":
      if (a.defer) {
        if (!p.grants.includes("jobs.read") || !await checkPermission(p.user,"sheets:create")) throw deny();
        return enqueue(p,name,a);
      }
      return draft(p,name,a);
    case "estimate_compare": case "readiness_check": return draft(p,name,a);
    case "artifact_get": return artifactPage(await load(p,a.customerId,a.artifactRef),a);
    case "review_prepare": return prepare(p,a);
    case "review_status": return status(p,a);
    case "revision_commit": return commit(p,a);
    case "job_cancel": case "job_status": return job(p,a,name==="job_cancel",(op,args)=>draft(p,op,args));
    default: throw deny();
  }
}

async function portal(p:Actor,name:string,a:Data) {
  if (p.client!=="portal") throw deny();
  if (name==="review_decide" || name==="review_read") return portalReview(p,a,name==="review_decide");
  if (name==="revision_read") return revision(p,a);
  if (name==="activity_list") {
    const runs=await sql(`select id as "runId", name, created_at as "createdAt", client,status,duration_ms as "durationMs",
      customer as "customerId",review_id as "reviewId",record_id as "recordId",version from agent_runs
      where org_id=$1 and actor=$2 order by created_at desc limit 100`,[p.org,p.user]);
    return {runs};
  }
  throw deny();
}

const privateActions=["review_decide","review_read","activity_list","revision_read"];
export async function invoke(p:Actor,name:string,a:Data,fromPortal=false):Promise<Data> {
  if (p.org!==orgId() || !isObject(a)) throw deny();
  const interactive=fromPortal && p.client==="portal" && privateActions.includes(name);
  if (!interactive) authorize(p,name,a);
  if (!await rateLimit("planning:"+p.org+":"+p.user,100,60)) throw new InputError("Too many requests. Try again shortly.",429);
  const start=Date.now();
  let result:Data|undefined;
  try {
    if (name==="workspace_context") {
      await sql("delete from agent_artifacts where expires_at<=now()");
      await sql("delete from agent_jobs where expires_at<=now()");
    }
    result=interactive?await portal(p,name,a):checked(name,await execute(p,name,a));
    if (!result) throw new InputError("No result returned.",503);
    return result;
  } finally {
    if (!(name==="revision_commit" && result) && name!=="activity_list") {
      await sql(`insert into agent_runs(org_id,actor,client,customer,id,name,status,duration_ms,review_id,record_id)
        values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,[p.org,p.user,p.client,interactive?null:a.customerId??null,
        randomUUID(),name,result?name==="review_decide"?result.status:"ok":"failed",Date.now()-start,
        result?.reviewId??null,result?.recordId??null]);
    }
  }
}
