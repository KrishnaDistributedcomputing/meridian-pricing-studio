import { randomUUID } from "node:crypto";
import { sql } from "../db";
import { type Actor, type Data, type Ref, InputError, checked, deny, digest, same } from "./contract";
import { source, offset } from "./sources";

export type Artifact = {
  ref: Ref; title: string; createdAt: string; summary: string; recordId: string;
  result: Data; sections: Record<string,string>; dependencies: Ref[]; scopes: string[];
  architectureId?: string; stamps: Record<string,string>;
};
export function describe(a:Artifact) {
  const {ref,title,summary,createdAt,sections}=a;
  return {ref,title,summary,createdAt,sections};
}
export function owner(p:Actor,c:string) { return [p.org,p.user,p.client,c]; }
export function key(r:Ref) {return r.kind+":"+r.id+":"+r.version;}

export async function load(p:Actor,c:string,r:Ref):Promise<Artifact> {
  const [row]=await sql<{payload:Artifact}>(`select payload from agent_artifacts
    where org_id=$1 and actor=$2 and client=$3 and customer=$4 and id=$5 and kind=$6
    and (expires_at is null or expires_at>now())`,[...owner(p,c),r.id,r.kind]);
  if (!row) {
    if (!["estimate","workbook","sheet"].includes(r.kind)) throw deny();
    const raw=await source(p,c,r);
    const {result,title,createdAt}=raw;
    return {ref:r,result,recordId:"",title:title.slice(0,160),createdAt,summary:"Saved "+result.basis+" · "+result.currency,
      sections:{...costSections(result),summary:JSON.stringify({basis:result.basis,currency:result.currency,coverage:result.coverage,totals:result.totals})},dependencies:[],scopes:["estimates.read"],stamps:{[key(r)]:raw.stamp}};
  }
  const a=row.payload;
  if (!same(a.ref,r) || !a.scopes.every(s=>p.grants.includes(s))) throw deny();
  // A derived document must never outlive the right to read its source.
  for (const name of Object.keys(a.stamps)) {
    const [kind,id,v]=name.split(":");
    if ((await source(p,c,{kind,id,version:Number(v)})).stamp!==a.stamps[name]) throw deny();
  }
  return a;
}

export function costSections(result:Data):Record<string,string> {
  return {lines:JSON.stringify(result.lines), evidence:JSON.stringify(result),
    gaps:JSON.stringify({coverage:result.coverage, warnings:result.warnings,exclusions:result.exclusions,
      missing:result.lines.filter((l:Data)=>l.monthly==null)})};
}

export async function write(p:Actor,c:string,name:string,metadata:{
  result:Data; ref:Ref; recordId:string; title:string; summary:string; sections:Record<string,string>;
  parents:Artifact[]; grant:string; architectureId?:string;
}) {
  const {parents,grant,...rest}=metadata;
  const result=checked(name,metadata.result);
  const a:Artifact={...rest,result,createdAt:new Date().toISOString(),dependencies:parents.map(x=>x.ref),
    scopes:[...new Set([grant,...parents.flatMap(x=>x.scopes)])],
    stamps:Object.assign({},...parents.map(x=>x.stamps))};
  a.sections.summary=JSON.stringify(result);
  const body=JSON.stringify(a);
  if (Buffer.byteLength(body)>4_000_000) throw new InputError("The document exceeds 4 MB. Split the scenario.");
  await sql(`insert into agent_artifacts(org_id,actor,client,customer,id,kind,record_id,payload)
    values ($1,$2,$3,$4,$5,$6,$7,$8::jsonb)`,[...owner(p,c),a.ref.id,a.ref.kind,a.recordId,body]);
  return result;
}

export function artifactPage(a:Artifact,args:Data) {
  const {ref,title,createdAt,summary}=a, section=args.section??"summary";
  if (!Object.hasOwn(a.sections,section)) throw new InputError("Available sections include "+Object.keys(a.sections).join(", ")+".");
  const value=a.sections[section], start=offset(args.cursor);
  let end=Math.min(value.length,start+(args.maxCharacters??18000));
  if (start>value.length) throw new InputError("Invalid document cursor.");
  if (end<value.length && /[\uD800-\uDBFF]/.test(value[end-1])) end--;
  return {artifact:{ref,title,createdAt,summary},section,
    format:/^[\[{]/.test(value.trim())?"json":"markdown",content:value.slice(start,end),
    nextCursor:end<value.length?String(end):null,redacted:false};
}

export async function destination(p:Actor,c:string,recordId?:string) {
  if (!recordId) return randomUUID();
  const [existing]=await sql(`select 1 from agent_revisions where org_id=$1 and actor=$2 and client=$3
    and customer=$4 and record_id=$5`,[...owner(p,c),recordId]);
  if (!existing) throw deny();
  return recordId;
}

export function packageDigest(p:Actor,c:string,recordId:string,base:number,policy:string,artifacts:Artifact[],customerStamp:string) {
  return digest({owner:owner(p,c),recordId,base,policy,artifacts,customerStamp});
}
