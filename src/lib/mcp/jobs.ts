import { randomUUID } from "node:crypto";
import { sql } from "../db";
import { type Actor, type Data, authorize, deny } from "./contract";
import { owner } from "./artifacts";

// Poll-driven queue. A lease protects against concurrent calls and permits recovery after a host restart.
// Only private draft generation can run here. Approval, commit and resource mutation are never queued.
const where="org_id=$1 and actor=$2 and client=$3 and customer=$4 and id=$5";
export async function enqueue(p:Actor,name:string,a:Data) {
  const id=randomUUID();
  await sql(`insert into agent_jobs(org_id,actor,client,customer,id,name,args)
    values ($1,$2,$3,$4,$5,$6,$7::jsonb)`,[...owner(p,a.customerId),id,name,JSON.stringify({...a,defer:false})]);
  return {status:"queued",jobId:id,pollAfterSeconds:2};
}
export async function job(p:Actor,a:Data,cancel:boolean,execute:(name:string,args:Data)=>Promise<Data>) {
  const params=[...owner(p,a.customerId),a.jobId];
  const [r]=await sql<Data>(`select *, expires_at<=now() as expired from agent_jobs where ${where}`,params);
  if (!r) throw deny();
  if (cancel) {
    const [changed]=await sql<Data>(`update agent_jobs set status='cancelled',args=null where ${where}
      and status in ('queued','running') and expires_at>now() returning status`,params);
    return {status:changed?.status??(r.expired?"expired":r.status),jobId:r.id,accepted:!!changed};
  }
  if (!r.expired && ["running","queued"].includes(r.status)) {
    authorize(p,r.name,r.args);
    const lease=randomUUID();
    const [claim]=await sql(`update agent_jobs set status='running',lease=$6,lease_until=now()+interval '100 seconds'
      where ${where} and (status='queued' or status='running' and lease_until<now()) and expires_at>now() returning id`,
      [...params,lease]);
    if (claim) {
      let ref=null;
      try {
        const result=await execute(r.name,r.args);
        ref=result.estimateRef;
        if (r.name==="design_compose") ref=result.designRef;
        if (r.name==="plan_compose") ref=result.planRef;
      } catch { /* Keep raw service errors out of the job and logs. */ }
      await sql(`update agent_jobs set args=null,status=$7,result_ref=$8::jsonb where ${where}
        and lease=$6 and status='running' and expires_at>now()`,[...params,lease,ref?"succeeded":"failed",JSON.stringify(ref??null)]);
    }
  }
  const [row]=await sql<Data>(`select status,result_ref,expires_at<=now() as expired from agent_jobs where ${where}`,params);
  if (!row) throw deny();
  const status=row.expired?"expired":row.status;
  return {jobId:a.jobId,status,resultRef:status==="succeeded"?row.result_ref:null,
    pollAfterSeconds:["running","queued"].includes(status)?3:null,
    failure:status==="failed"?{code:"JOB_FAILED",message:"Check permissions, rates and inputs, then request another draft.",retryable:true}:null};
}
