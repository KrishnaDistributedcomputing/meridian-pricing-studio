import { afterEach, describe, expect, it, vi } from "vitest";
import { generate, readPackage, type Artifact, type Ref } from "./workflow";

const ref = (kind: string): Ref => ({kind, id: kind + "_001", version: 1});
const model = {
  architectureId: "expressroute", primaryRegion: "eastus", secondaryRegion: null, catalogVersion: "v1",
  fields: [], assumptions: [], exclusions: [],
};
const request = {
  context: {workspaceId: "ws", customerId: "cust"}, model, region: "eastus", currency: "CAD",
  quantities: { circuits: 2, outboundGB: 2000, logGB: 20, inboundGB: 100, storageGB: 1000, billingZone: 1 },
  task: "plan", requirements: "Two independent links", environment: "pilot",
};
const result = {
  estimate_calculate: { estimateRef: ref("estimate"), recordId: "rec", coverage: "partial", basis: "planning", status: "ready" },
  estimate_compare: { comparisonRef: ref("comparison") },
  design_compose: { designRef: ref("design"), estimateRef: ref("estimate") },
  plan_compose: { planRef: ref("plan"), designRef: ref("design") },
  readiness_check: { readinessRef: ref("readiness"), status: "blocked" },
};

function fake() {
  const calls: {name: string; arguments: Record<string, unknown>}[] = [];
  vi.stubGlobal("fetch", async (path: string, init: RequestInit) => {
    const request = JSON.parse(String(init.body));
    expect(path).toBe("/api/assistant");
    expect(init.method).toBe("POST");
    calls.push(request);
    const {name, arguments: args} = request;
    const value = name === "artifact_get"
      ? args.cursor ? {content: " part two", nextCursor: null} : {content: args.section, nextCursor: "first"}
      : result[name as keyof typeof result];
    return Response.json({result: value});
  });
  return calls;
}

afterEach(() => { vi.unstubAllGlobals(); });

describe("Ask Meridian portal workflow", () => {
  it("uses fixed references and never grants approval, saves or provisions while generating a draft", async () => {
    const calls = fake();
    const baseline = {title:"Snapshot",ref:ref("workbook"),visibility:"visible",currency:"USD"};
    const draft = await generate({...request, baseline, secondaryRegion:"westus"}, new AbortController().signal, () => {});
    expect(calls.map(c => c.name)).toEqual([
      "estimate_calculate", "estimate_compare", "design_compose", "artifact_get", "artifact_get",
      "plan_compose", "artifact_get", "artifact_get", "readiness_check",
    ]);
    for (const c of calls) expect(c.arguments).toMatchObject(request.context);
    expect(calls[0].arguments).toMatchObject({currency: "CAD", catalogVersion: "v1", quantities: request.quantities});
    expect(calls[0].arguments).not.toHaveProperty("secondaryRegion");
    expect(calls[2].arguments.secondaryRegion).toBe("westus");
    expect(calls[1].arguments).toMatchObject({beforeRef: baseline.ref, afterRef: ref("estimate")});
    expect(calls[5].arguments).toMatchObject({designRef:ref("design"),estimateRef:ref("estimate"),environment:"pilot"});
    expect(draft.artifactRefs).toEqual(["estimate", "comparison", "design", "plan", "readiness"].map(ref));
    expect(draft.readiness?.status).toBe("blocked");
    expect(draft.narrative).toBe("narrative part two");
    expect(draft.runbook).toBe("runbook part two");
  });

  it("runs an estimate only with a personal scope", async () => {
    const calls = fake();
    const draft = await generate({...request, task:"estimate", context:{workspaceId:"ws",customerId:"personal"}}, new AbortController().signal, () => {});
    expect(draft.artifactRefs).toEqual([ref("estimate")]);
    expect(calls).toHaveLength(1);
    expect(calls[0].arguments.customerId).toBe("personal");
  });

  it("rejects hidden baseline prices and duplicate regions before any lookup", async () => {
    const calls = fake();
    const signal = new AbortController().signal;
    const baseline = {title: "Hidden",ref:ref("workbook"),visibility:"hidden",currency:null};
    await expect(generate({...request, baseline},signal,() => {})).rejects.toThrow("baseline");
    await expect(generate({...request, secondaryRegion:"eastus"},signal,() => {})).rejects.toThrow("region");
    expect(calls).toHaveLength(0);
  });

  it("stops after a failed lookup without inventing a cost", async () => {
    const post = vi.fn(async () => Response.json({error: "Access denied"}, {status:403}));
    vi.stubGlobal("fetch", post);
    await expect(generate(request, new AbortController().signal, () => {})).rejects.toThrow("Access denied");
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("cancels between stages even if a pending request has already returned", async () => {
    const controller = new AbortController();
    const calls = fake();
    await expect(generate(request, controller.signal, stage => {
      if (stage.includes("design")) controller.abort(new Error("Stopped"));
    })).rejects.toThrow("Stopped");
    expect(calls.map(c => c.name)).toEqual(["estimate_calculate"]);
  });

  it("reopens saved package data and omits a combined preview for mismatched evidence", () => {
    const artifact = (kind:string, content:object): Artifact => ({
      ref:ref(kind),title:kind,summary:kind, sections:{summary:JSON.stringify(content)},
    });
    const estimate = artifact("estimate",result.estimate_calculate);
    const design = artifact("design",result.design_compose);
    expect(readPackage([estimate,design])?.design?.designRef).toEqual(ref("design"));
    expect(readPackage([estimate,artifact("design",{estimateRef:ref("other")})])).toBeUndefined();
    expect(readPackage([estimate,artifact("design",{estimateRef:{...ref("estimate"),version:2}})])).toBeUndefined();
    expect(readPackage([])).toBeUndefined();
  });
});
