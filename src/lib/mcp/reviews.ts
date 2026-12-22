import { randomUUID } from "node:crypto";
import { sql, withTransaction } from "../db";
import { checkPermission } from "../rbac";
import { customer } from "./sources";
import { type Actor, type Data, type Ref, checked, deny, InputError, same, idOK } from "./contract";
import { type Artifact, describe, load, owner, packageDigest } from "./artifacts";

const policy="meridian-private-v1";
const stale=()=>new InputError("The review is no longer current. Request a new review.",409);
function state(r:Data) {
  if (["pending","approved"].includes(r.status)) {
    if (new Date(r.expires_at).getTime() <= Date.now()) return "expired";
    if (r.policy!==policy || r.base!==r.latest) return "invalidated";
  }
  return r.status;
}
function summary(r:Data) {
  return {reviewId:r.id,recordId:r.record_id,expectedVersion:r.base,artifactRefs:r.refs,bundleDigest:r.bundle_hash,
    status:state(r),expiresAt:new Date(r.expires_at).toISOString()};
}

async function bundle(p:Actor,c:string,id:string,base:number,refs:Ref[]) {
  const subject=await customer(p,c);
  const arts:Artifact[]=[];
  for (const r of refs) arts.push(await load(p,c,r));
  const targets=arts.filter(a=>a.recordId);
  if (!targets.length || targets.some(a=>a.recordId!==id)) throw new InputError("Choose documents for one private destination.");
  const contains=(ref:Ref)=>refs.some(r=>same(ref,r));
  for (const a of arts) {
    if (a.ref.kind==="comparison") {
      if (!a.dependencies.some(contains)) throw new InputError("Include the estimate being compared.");
    } else if (!a.dependencies.every(contains)) throw new InputError("Include all source revisions for the plan and design.");
    if (a.ref.kind==="estimate" && a.recordId && Date.now()-Date.parse(a.createdAt)>6*3600000)
      throw new InputError("Refresh the planning estimate before requesting approval.");
  }
  const hash=packageDigest(p,c,id,base,policy,arts,subject.updatedAt);
  return {arts,hash};
}

export async function prepare(p:Actor,a:Data) {
  const {customerId:c,recordId:id,expectedVersion:base,artifactRefs:refs}=a;
  const {hash}=await bundle(p,c,id,base,refs);
  const [r]=await sql<Data>(`insert into agent_reviews(org_id,actor,client,customer,id,record_id,base,refs,bundle_hash,policy)
    select $1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10
    where $7::integer=(select coalesce(max(version),0) from agent_revisions where org_id=$1 and actor=$2 and client=$3 and customer=$4 and record_id=$6)
    returning *,base as latest`,[...owner(p,c),randomUUID(),id,base,JSON.stringify(refs),hash,policy]);
  if (!r) throw stale();
  return {...summary(r),reviewPath:"/reviews/"+r.id,policyVersion:policy};
}

async function find(p:Actor,a:Data,portal=false) {
  if (!idOK(a.reviewId) || (portal && p.client!=="portal")) throw deny();
  const [r]=await sql<Data>(`select r.*,(select coalesce(max(version),0) from agent_revisions v
    where v.record_id=r.record_id) as latest from agent_reviews r where r.org_id=$1 and r.actor=$2 and r.id=$3`,
    [p.org,p.user,a.reviewId]);
  if (!r || !portal && (p.client!==r.client || a.customerId!==r.customer)) throw deny();
  return r;
}
export async function status(p:Actor,a:Data) {
  const r=await find(p,a);
  return {...summary(r),decidedAt:r.decided_at?new Date(r.decided_at).toISOString():null,reason:r.reason};
}

export async function portalReview(p:Actor,a:Data,decide:boolean) {
  const r=await find(p,a,true);
  const scoped={...p,client:r.client};
  if (decide && (state(r)!=="pending" || !["approved","rejected"].includes(a.decision) ||
    !(await checkPermission(p.user,"sheets:create")))) throw stale();
  if (!decide || a.decision==="approved") {
    const {hash,arts}=await bundle(scoped,r.customer,r.record_id,r.base,r.refs);
    if (hash!==r.bundle_hash) throw stale();
    if (!decide) return {...summary(r),customerId:r.customer,customerName:(await customer(p,r.customer)).name,artifacts:arts.map(describe),canCommit:r.client==="portal",client:r.client};
  }
  const [changed]=await sql(`update agent_reviews set status=$1,decided_at=now(),reason=$2
    where id=$3 and org_id=$4 and actor=$5 and status='pending' and expires_at>now() and bundle_hash=$6 returning id`,
    [a.decision,typeof a.comment==="string"?a.comment.trim().slice(0,400)||null:null,r.id,p.org,p.user,r.bundle_hash]);
  if (!changed) throw stale();
  return {status:a.decision};
}

export async function commit(p:Actor,a:Data) {
  const r=await find(p,a);
  if (r.base!==a.expectedVersion || !["approved","committed"].includes(state(r))) throw stale();
  if (!await checkPermission(p.user,"sheets:create")) throw deny();
  if (r.status!=="committed") {
    const {hash}=await bundle(p,r.customer,r.record_id,r.base,r.refs);
    if (hash!==r.bundle_hash) throw stale();
  }
  return withTransaction(async q=>{
    const [locked]=await q<Data>(`select * from agent_reviews where org_id=$1 and actor=$2 and client=$3
      and customer=$4 and id=$5 for update`,[...owner(p,r.customer),r.id]);
    if (!locked || locked.bundle_hash!==r.bundle_hash || locked.policy!==policy) throw stale();
    if (locked.status==="committed") {
      const [prior]=await q<Data>("select receipt from agent_revisions where review_id=$1 and request_key=$2",[r.id,a.idempotencyKey]);
      if (!prior) throw stale();
      return prior.receipt;
    }
    const [changed]=await q(`update agent_reviews set status='committed'
      where id=$1 and status='approved' and expires_at>now()
      and base=(select coalesce(max(version),0) from agent_revisions where record_id=$2)
      and exists (select 1 from memberships m join organizations o on o.id=m.org_id
        where m.user_id=$3 and m.org_id=$4 and o.status='active') returning id`,[r.id,r.record_id,p.user,p.org]);
    if (!changed) throw stale();
    const receipt=checked("revision_commit",{reviewId:r.id,status:"committed",recordId:r.record_id,version:r.base+1,
      artifactRefs:r.refs,visibility:"private",committedAt:new Date().toISOString(),auditId:randomUUID()});
    const [inserted]=await q(`insert into agent_revisions(org_id,actor,client,customer,record_id,version,review_id,request_key,receipt)
      values($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb) on conflict do nothing returning version`,
      [...owner(p,r.customer),r.record_id,receipt.version,r.id,a.idempotencyKey,JSON.stringify(receipt)]);
    if (!inserted) throw stale();
    await q(`update agent_artifacts set expires_at=null where org_id=$1 and actor=$2 and client=$3 and customer=$4
      and id=any($5::text[]) and (expires_at is null or expires_at>now())`,[...owner(p,r.customer),r.refs.map((x:Ref)=>x.id)]);
    await q(`insert into agent_runs(org_id,actor,client,customer,id,name,status,duration_ms,review_id,record_id,version)
      values ($1,$2,$3,$4,$5,'revision_commit','committed',0,$6,$7,$8)`,
      [...owner(p,r.customer),receipt.auditId,r.id,r.record_id,receipt.version]);
    return receipt;
  });
}

export async function revision(p:Actor,a:Data) {
  if (p.client!=="portal" || !idOK(a.recordId) || !Number.isSafeInteger(a.version)) throw deny();
  const [r]=await sql<Data>(`select customer,client,receipt from agent_revisions where org_id=$1 and actor=$2
    and record_id=$3 and version=$4`,[p.org,p.user,a.recordId,a.version]);
  if (!r) throw deny();
  await customer(p,r.customer);
  const arts=[];
  for (const ref of r.receipt.artifactRefs) arts.push(describe(await load({...p,client:r.client},r.customer,ref)));
  return {artifacts:arts,receipt:r.receipt};
}
