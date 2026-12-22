import { randomUUID } from "node:crypto";
import { sql } from "../db";
import { rateLimit } from "../auth";
import { checkPermission } from "../rbac";
import { type Actor, type Data, authorize, checked, InputError, deny, isObject } from "./contract";
import { costList, customer, resolveCustomer, source } from "./sources";
import { compare } from "./compare";
import { priceTool } from "./pricing";
import { designTool } from "./design";

// Optional private storage follows the separate deployment of the canvas module.
// Do not enable writes or remote clients unless every required relation and grant is available.
export async function installed() {
  const [r]=await sql<{ready:boolean}>(`select count(*)=5 and bool_and(
    has_table_privilege(c.oid,'select') and has_table_privilege(c.oid,'insert')
    and (relname not in ('agent_jobs','agent_artifacts') or has_table_privilege(c.oid,'delete'))
    and (case when relname in ('agent_jobs','agent_reviews') then has_column_privilege(c.oid,'status','update') else true end)
    and (case when relname='agent_reviews' then has_column_privilege(c.oid,'decided_at','update') and
      has_column_privilege(c.oid,'reason','update') else true end)
    and (case when relname='agent_jobs' then has_column_privilege(c.oid,'args','update') and
      has_column_privilege(c.oid,'result_ref','update') and has_column_privilege(c.oid,'lease','update') and
      has_column_privilege(c.oid,'lease_until','update') else true end)
    and (case when relname='agent_artifacts' then has_column_privilege(c.oid,'expires_at','update') else true end)
  ) as ready from pg_class c where c.relnamespace='public'::regnamespace and relkind='r' and
    relname in ('agent_artifacts','agent_jobs','agent_reviews','agent_runs','agent_revisions')`);
  return !!r?.ready;
}

export async function preview(p:Actor,name:string,a:Data) {
  if (p.client!=="portal" || !await rateLimit("preview:"+p.org+":"+p.user,60,60)) throw deny();
  if (name!=="preview_package") {
    authorize(p,name,a);
    if (name==="workspace_context") return {workspaceId:p.org,name:p.name,defaultCurrency:p.currency,defaultRegion:null,temporary:true};
    if (name==="customer_resolve") return checked(name,await resolveCustomer(p,a));
    if (name==="costs_list") return checked(name,await costList(p,a));
    if (name==="architecture_search" || name==="architecture_get") return checked(name,await priceTool(name,a,""));
    throw new InputError("Private planning storage is unavailable. Open a new temporary draft.",503);
  }
  if (!isObject(a.estimate) || !["estimate","design","plan"].includes(a.task) || !await checkPermission(p.user,"sheets:create")) throw deny();
  const e=a.estimate;
  authorize(p,"estimate_calculate",e);
  await customer(p,e.customerId);
  const base={customerId:e.customerId,workspaceId:p.org};
  const record=randomUUID();
  const estimate=checked("estimate_calculate",await priceTool("estimate_calculate",e,record));
  const result:Data={estimate,temporary:true,artifactRefs:[]};
  const {estimateRef}=estimate;
  if (a.beforeRef) {
    authorize(p,"estimate_compare",{...base,beforeRef:a.beforeRef,afterRef:estimateRef});
    const before=await source(p,e.customerId,a.beforeRef);
    result.comparison=checked("estimate_compare",compare(before.result,estimate));
  }
  if (a.task==="estimate") return result;
  const d={...base,estimateRef,architectureId:e.architectureId,requirements:a.requirements,
    ...((a.secondaryRegion ?? e.secondaryRegion) && {secondaryRegion:a.secondaryRegion ?? e.secondaryRegion}),
    ...(a.rtoMinutes!=null && {rtoMinutes:a.rtoMinutes}),...(a.rpoMinutes!=null && {rpoMinutes:a.rpoMinutes})};
  authorize(p,"design_compose",d);
  const design=designTool("design_compose",d,estimate,undefined,undefined,record);
  result.design=checked("design_compose",design.result);
  result.narrative=design.sections.narrative;
  if (a.task==="design") return result;
  const context={...base,estimateRef,designRef:result.design.designRef};
  const args={...context,environment:a.environment,...(a.changeWindow && {changeWindow:a.changeWindow})};
  authorize(p,"plan_compose",args);
  const full={...result.design,topologyData:JSON.parse(design.sections.topology)};
  const plan=designTool("plan_compose",args,estimate,full,undefined,record);
  result.plan=checked("plan_compose",plan.result);
  result.runbook=plan.sections.runbook;
  const verify={...context,planRef:result.plan.planRef};
  authorize(p,"readiness_check",verify);
  result.readiness=checked("readiness_check",designTool("readiness_check",verify,estimate,full,result.plan,record).result);
  return result;
}
