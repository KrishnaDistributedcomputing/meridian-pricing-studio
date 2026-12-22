import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { SqlQuery } from "../db";
import { runInOrg } from "../tenant";
import { allScopes, type Actor, type Data } from "./contract";
import { installed, preview } from "./preview";
import { invoke } from "./service";

// Use a real isolated database and the production migration. The seams here
// only replace external dependencies: identity, permission, customer and price.
let db: PGlite;
vi.mock("../db", () => ({
  sql: async (text:string, params:unknown[] = []) => (await db.query(text,params)).rows,
  withTransaction: <T,>(fn:(query:SqlQuery)=>Promise<T>) => db.transaction(async tx =>
    fn(async <Row,>(text:string, params:unknown[] = []) => (await tx.query<Row>(text,params)).rows as Row[])),
}));
vi.mock("../auth", () => ({rateLimit:async () => true}));
vi.mock("../rbac", () => ({checkPermission:async () => true}));
vi.mock("./sources", () => ({
  customer:async (_:Actor,id:string) => ({id,name:"Fixture customer",updatedAt:"2026-01-01T00:00:00Z"}),
  source:async () => { throw new Error("No external records in this fixture."); },
  offset:(cursor:string|undefined) => Number(cursor ?? 0),
}));
vi.mock("./pricing", () => ({
  priceTool:async (_:string, args:Data, recordId:string) => {
    const source = {source:"engine_rule",sourceId:"synthetic",asOf:"2026-01-01T00:00:00Z",version:"fixture"};
    return {
      recordId,status:"ready",basis:"planning",engine:args.engine,currency:args.currency,region:args.region,
      estimateRef:{kind:"estimate",id:randomUUID(),version:1},
      coverage:"partial",totals:{monthly:null,annual:null,upfront:null},pricedSubtotal:"200",
      lines:[{componentId:"node-0",lineId:"circuits",service:"ExpressRoute",sku:"Standard",meter:"Circuit",
        region:args.region,quantity:"2",unit:"month",unitPrice:"100",monthly:"200",upfront:"0",status:"priced",
        source,formula:"Synthetic quantity × rate"}],
      inputs:[{field:"circuits",value:args.quantities.circuits,origin:source}],assumptions:[],
      exclusions:["Provider quotes outstanding."],warnings:["Unit test data."],
    };
  },
}));

const remote:Actor = {org:"w1",user:"u1",name:"Test",currency:"USD",grants:allScopes,client:"oauth:approved-client"};
const portal:Actor = {...remote, client:"portal"};
const quote = {architectureId:"expressroute",engine:"architecture",region:"eastus",currency:"USD",
  quantities:{circuits:2,outboundGB:2000,logGB:20,inboundGB:100,storageGB:1000,billingZone:1}};
const call = (actor:Actor, name:string, data:Data={}, interactive=false) =>
  runInOrg(actor.org, () => invoke(actor,name,{workspaceId:actor.org,customerId:"customer1",...data},interactive));

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create table organizations (id text primary key, status text);
    create table memberships (org_id text, user_id text);
    insert into organizations values ('w1','active'), ('w2','active');
    insert into memberships values ('w1','u1'), ('w2','u1');`);
  expect(await installed()).toBe(false);
  await db.exec(await readFile("db/planning-migrations/20261222_agent_planning.sql","utf8"));
});
afterAll(async () => { await db?.close(); });

async function run(actor:Actor) {
  const estimate = await call(actor,"estimate_calculate",quote);
  const {estimateRef,recordId} = estimate;
  const {designRef} = await call(actor,"design_compose",{estimateRef,architectureId:"expressroute",rtoMinutes:120,rpoMinutes:15});
  const {planRef,executionEnabled} = await call(actor,"plan_compose",{estimateRef,designRef,environment:"production"});
  expect(executionEnabled).toBe(false);
  const check = await call(actor,"readiness_check",{estimateRef,designRef,planRef});
  expect(check.status).toBe("blocked");
  const refs = [estimateRef,designRef,planRef,check.readinessRef];
  const request = {artifactRefs:refs,recordId,expectedVersion:0};
  const review = await call(actor,"review_prepare",request);
  expect(review.status).toBe("pending");
  return {request,reviewId:review.reviewId,designRef,recordId};
}

describe("Private planning and review", () => {
  it("supports a one-request portal preview without storing artifacts or accepting remote approval",async ()=>{
    expect(await installed()).toBe(true);
    const input={estimate:{workspaceId:"w1",customerId:"personal",...quote},task:"plan",environment:"test",secondaryRegion:"westus",requirements:["Two paths"]};
    const result:Data=await runInOrg(portal.org,()=>preview(portal,"preview_package",input));
    expect(result.temporary).toBe(true);
    expect(result.plan.executionEnabled).toBe(false);
    expect(result.runbook).toMatch(/rollback/i);
    expect(result.narrative).toContain("westus");
    expect((await db.query("select id from agent_artifacts where customer='personal'")).rows).toHaveLength(0);
    await expect(preview(remote,"preview_package",input)).rejects.toThrow();
    await expect(preview(portal,"review_decide",{decision:"approved"})).rejects.toThrow();
  });

  it("previews an incomplete package, waits for a portal decision and commits the exact private draft once",async () => {
    const {reviewId,recordId,designRef,request}=await run(remote);
    const action = {reviewId,decision:"approved",comment:"Keep as an incomplete draft."};
    const save = {reviewId,expectedVersion:0,idempotencyKey:randomUUID()};
    await expect(call(remote,"review_decide",action)).rejects.toThrow();
    await expect(call(remote,"review_decide",action,true)).rejects.toThrow();
    await expect(call(portal,"review_decide",action)).rejects.toThrow();
    await expect(call(remote,"revision_commit",save)).rejects.toThrow();
    await expect(call(remote,"review_prepare",{...request,artifactRefs:[designRef]})).rejects.toThrow();
    const page=await call(remote,"artifact_get",{artifactRef:designRef,section:"topology",maxCharacters:50000});
    expect(JSON.parse(page.content).targets.rpoMinutes).toBe(15);
    const details=await call(portal,"review_read",{reviewId},true);
    expect(details.artifacts).toHaveLength(4);
    expect(details.artifacts[2].sections.runbook).toContain("RTO 120");
    await call(portal,"review_decide",action,true);
    expect((await call(remote,"review_status",{reviewId})).status).toBe("approved");
    const [first,replay]=await Promise.all([call(remote,"revision_commit",save),call(remote,"revision_commit",save)]);
    expect(first).toEqual(replay);
    expect(first).toMatchObject({visibility:"private",status:"committed",version:1,recordId});
    expect((await call(remote,"review_status",{reviewId})).status).toBe("committed");
    await expect(call(remote,"revision_commit",{...save,idempotencyKey:randomUUID()})).rejects.toThrow();
    const saved=await call(portal,"revision_read",{recordId,version:1},true);
    expect(saved.receipt).toEqual(first);
    expect((await db.query("select id from agent_runs where name='revision_commit' and status='committed' and record_id=$1",[recordId])).rows).toHaveLength(1);
    expect((await db.query("select version from agent_revisions where record_id=$1",[recordId])).rows).toHaveLength(1);
  });

  it("isolates organization, user, client, customer and inherited grants even with the right IDs",async () => {
    const {reviewId,designRef}=await run(remote);
    for (const actor of [{...remote,org:"w2"},{...remote,user:"u2"},{...remote,client:"other-client"}]) {
      await expect(call(actor,"artifact_get",{artifactRef:designRef})).rejects.toThrow();
      await expect(call(actor,"review_status",{reviewId})).rejects.toThrow();
    }
    await expect(call(remote,"artifact_get",{artifactRef:designRef,customerId:"other"})).rejects.toThrow();
    await expect(call({...remote,grants:["artifacts.read"]},"artifact_get",{artifactRef:designRef})).rejects.toThrow();
    await expect(call({...portal,org:"w2"},"review_decide",{reviewId,decision:"approved"},true)).rejects.toThrow();
    await call(portal,"review_decide",{reviewId,decision:"rejected",comment:"Re-price first."},true);
    await expect(call(remote,"revision_commit",{reviewId,expectedVersion:0,idempotencyKey:randomUUID()})).rejects.toThrow();
  });

  it("permits the portal workflow but invalidates expired or modified packages",async () => {
    const a=await run(portal);
    await call(portal,"review_decide",{reviewId:a.reviewId,decision:"approved"},true);
    await db.query("update agent_reviews set expires_at=now()-interval '1 second' where id=$1",[a.reviewId]);
    await expect(call(portal,"revision_commit",{reviewId:a.reviewId,expectedVersion:0,idempotencyKey:randomUUID()})).rejects.toThrow();
    const b=await run(portal);
    await call(portal,"review_decide",{reviewId:b.reviewId,decision:"approved"},true);
    await db.query("update agent_artifacts set payload=jsonb_set(payload,'{title}',to_jsonb('changed'::text)) where id=$1",[b.designRef.id]);
    await expect(call(portal,"revision_commit",{reviewId:b.reviewId,expectedVersion:0,idempotencyKey:randomUUID()})).rejects.toThrow();
  });

  it("defers work until authorized polling and never processes a cancelled job",async () => {
    const task = await call(remote,"estimate_calculate",{...quote,defer:true});
    expect(task.status).toBe("queued");
    const job = {jobId:task.jobId};
    await expect(call({...remote,org:"w2"},"job_status",job)).rejects.toThrow();
    await expect(call({...remote,grants:["jobs.read"]},"job_status",job)).rejects.toThrow();
    const completed = await call(remote,"job_status",job);
    expect(completed.status).toBe("succeeded");
    expect((await call(remote,"job_status",job)).resultRef).toEqual(completed.resultRef);
    const {jobId}=await call(remote,"design_compose",{estimateRef:completed.resultRef,architectureId:"expressroute",defer:true});
    expect((await call(remote,"job_cancel",{jobId})).accepted).toBe(true);
    expect(await call(remote,"job_status",{jobId})).toMatchObject({status:"cancelled",resultRef:null});
  });
});
