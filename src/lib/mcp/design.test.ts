import { describe, it } from "vitest";
import assert from "node:assert/strict";
import { publicDesign } from "@/lib/architecture/public-design";
import { costModels } from "@/lib/cost-models/catalog";
import { checked, type Data } from "./contract";
import { designTool } from "./design";

const estimateRef = {kind:"estimate", id:"test", version:1};
const base = {estimateRef, architectureId:"expressroute", rtoMinutes:120, rpoMinutes:15};
const record = "record";
function fixture(id: string): Data {
  const nodes = id === "fabric" ? Array(5).fill([]) : publicDesign(costModels.find(m => m.id === id)!).design.nodes;
  return {
    estimateRef, architectureId:id, recordId:record, region:"eastus", currency:"USD", coverage:"complete",
    engine:id === "fabric" ? "fabric" : "architecture", inputs:[],
    lines:nodes.map((_:unknown,i:number) => ({componentId:"node-"+i,lineId:"row-"+i,status:"priced",monthly:"5.00",upfront:"0"})),
  };
}
function compose(id: string, estimate=fixture(id)) {
  const args = {...base,architectureId:id};
  const {result,sections} = designTool("design_compose",args,estimate,undefined,undefined,record);
  checked("design_compose",result);
  const design:Data = {...result,topologyData:JSON.parse(sections.topology)};
  const p = {...args,designRef:design.designRef,environment:"production"};
  const plan = designTool("plan_compose",p,estimate,design,undefined,record);
  checked("plan_compose",plan.result);
  const readiness = (candidate:Data) => designTool("readiness_check",{...p,planRef:plan.result.planRef},estimate,design,candidate,record).result;
  return {design,sections,estimate,plan,readiness};
}

describe("Design and deployment planning",() => {
  it("keeps complete topology and non-executing, versioned plans across all 55 designs and Fabric",() => {
    assert.equal(costModels.length,55);
    for (const id of [...costModels.map(m => m.id),"fabric"]) {
      const {design,sections,estimate,plan,readiness} = compose(id);
      assert.match(sections.narrative,/flowchart TD/);
      assert.match(sections.narrative,/DES-10/);
      assert.match(plan.sections.runbook,/RTO 120/);
      assert.equal(plan.result.steps.length,8);
      assert.equal(plan.result.executionEnabled,false);
      assert.equal(plan.result.steps[7].dependsOn[0],plan.result.steps[6].stepId);
      assert.deepEqual(design.costMapping.flatMap((c:Data)=>c.lineIds),estimate.lines.map((l:Data)=>l.lineId));
      const report=readiness(plan.result);
      checked("readiness_check",report);
      assert.equal(report.status,"blocked");
      assert.equal(report.checks.find((c:Data)=>c.checkId==="paths").status,"pass");
      assert.equal(report.checks.find((c:Data)=>c.checkId==="sequence").status,"pass");
      assert.equal(report.checks.find((c:Data)=>c.checkId==="capacity").status,"unknown");
    }
  });

  it("preserves reverse connect, private mounts and optional hybrid identity",() => {
    const {design} = compose("avd");
    const gateway = design.components.find((n:Data) => n.name === "AVD gateway").componentId;
    assert.ok(design.flows.some((f:Data) => f.from === "node-0" && f.to === gateway && f.protocol === "TLS 443"));
    assert.ok(!design.flows.some((f:Data) => f.from === gateway && f.to === "node-0"));
    assert.ok(design.flows.some((f:Data) => f.from === "node-0" && f.to === "node-1" && f.protocol === "SMB 445"));
    assert.ok(design.topologyData.edges.some((f:Data) => f.protocol === "Directory synchronization" && f.proposed));
    const blob = compose("blob-delivery").design.topologyData.edges.find((e:Data)=>e.protocol.includes("reply"));
    assert.equal(blob.initiator,blob.to);
  });

  it("does not treat two same-site carrier quotes as proof of multi-region protection",() => {
    const e=fixture("expressroute");
    e.inputs=[{field:"circuits",value:2}];
    for (const n of [1,2]) e.lines.push({componentId:"carrier-"+n,lineId:"carrier-"+n,monthly:"600.00",status:"manual",meter:"Toronto"});
    const {design,sections,plan}=compose("expressroute",e);
    assert.match(design.openQuestions.join(" "),/same peering location/);
    assert.match(design.openQuestions.join(" "),/secondary gateway/);
    assert.match(sections.recovery,/Site Recovery/);
    assert.match(plan.sections.rollback,/reprotect/);
  });

  it("rejects inconsistent versions, destination, market and time windows and flags a cycle",() => {
    const {design,plan,readiness,estimate}=compose("expressroute");
    const p={...base,environment:"pilot", designRef:design.designRef};
    assert.throws(()=>designTool("plan_compose",{...p,estimateRef:{...estimateRef,version:2}},estimate,design,undefined,record));
    assert.throws(()=>designTool("plan_compose",p,estimate,design,undefined,"other"));
    assert.throws(()=>designTool("design_compose",{...base,architectureId:"avd"},estimate,undefined,undefined,record));
    assert.throws(()=>designTool("design_compose",{...base,secondaryRegion:estimate.region},estimate,undefined,undefined,record));
    assert.throws(()=>designTool("plan_compose",{...p,changeWindow:{start:"2028-01-02T00:00:00Z",end:"2028-01-01T00:00:00Z"}},estimate,design,undefined,record));
    plan.result.steps[0].dependsOn=[plan.result.steps[7].stepId];
    assert.equal(readiness(plan.result).checks.find((c:Data)=>c.checkId==="sequence").status,"blocked");
  });

  it("keeps workbook rows unmapped, treats labels as data and omits redacted source values",() => {
    const snapshot={...estimateRef,kind:"workbook"};
    const e={estimateRef:snapshot,lines:[{lineId:"r1",componentId:"node-0",service:"<img src=x>",monthly:"4.90"},{lineId:"r2",status:"redacted",monthly:"7777.99"}]};
    const result=designTool("design_compose",{...base,estimateRef:snapshot,requirements:["<script>\n### Test"]},e,undefined,undefined,record);
    assert.equal(result.result.costMapping[0].coverage,"unpriced");
    assert.doesNotMatch(JSON.stringify(result),/7777\.99|<script>/);
    assert.doesNotMatch(result.sections.narrative,/<img/);
    assert.match(result.sections.narrative,/4\.90/);
  });
});
