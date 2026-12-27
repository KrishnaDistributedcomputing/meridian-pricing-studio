import { describe, expect, it } from "vitest";
import { publicDesign } from "@/lib/architecture/public-design";
import { costModels } from "@/lib/cost-models/catalog";
import { inputOptions } from "@/lib/cost-models/input-options";
import { validInputs } from "@/lib/cost-models/controls";
import { groupedArchitectures } from "@/lib/cost-models/families";
import { demoQuantities, demoUrl, designUrl, exampleCurrency, sampleModel, suggestion, stepAction, walkthroughLink } from "@/lib/cost-models/walkthrough";
import { azureCalculator, workflow } from "@/lib/meridian-workflow";
import { trafficMarker } from "./meridian-topologies";
import { walkthroughs } from "./meridian-library";

describe("architecture costing walkthroughs", () => {
  it("groups the entire public catalog once without reordering the pricing batches", () => {
    const ids = costModels.map(m => m.id);
    const groups = groupedArchitectures(walkthroughs);
    expect(groups.map(g => g.items.length)).toEqual([8, 5, 7, 5, 6, 10, 8, 6]);
    expect(walkthroughs.map(m => m.id)).toEqual(ids);
    expect(groups.flatMap(g => g.items.map(m => m.id)).sort()).toEqual([...ids].sort());
    expect(new Set(ids).size).toEqual(55);
    expect(groupedArchitectures([{id:"future"}, {id:"future"}])).toEqual([
      {id:"other", label:"Other workloads", items:[{id:"future"}]},
    ]);
  });

  it("preserves narrated quantities on the editable side of the comparison", () => {
    const values = (id: string) => demoQuantities(costModels.find(m => m.id === id)!, true).map(Number);
    expect(values("expressroute")[0]).toBe(2);
    expect(values("serverless-api")[1]).toBe(5);
    expect(values("avd").slice(0,2)).toEqual([20,2000]);
    expect(values("aks-prod")).toEqual([6,4,2000]);
    expect(demoUrl("aks-prod")).toContain("region=westeurope");
    expect(values("ai-rag")).toEqual([1,3,4]);
    expect(values("canada-dr")).toEqual([2,4,1000]);
  });

  it("keeps the two ExpressRoute alternatives at the same position before the gateway", () => {
    const { nodes } = walkthroughs.find(item => item.id === "expressroute")!.graph;
    expect(nodes.map((node, i) => [node.id, trafficMarker(node, i)])).toEqual([
      ["site", "1"], ["a", "2A"], ["b", "2B"], ["gateway", "3"], ["hub", "4"],
    ]);
  });

  it.each(costModels)("follows the selected $id billing scope through all seven steps", model => {
    const item = walkthroughs.find(w => w.id === model.id)!;
    const { nodes, supporting = [], connections } = item.graph;
    const markers = nodes.map(trafficMarker);
    expect(markers[0]).toBe("1");
    expect(new Set(markers).size).toBe(nodes.length);
    const positions = [...new Set(markers.map(marker => parseInt(marker, 10)))].sort((a, b) => a - b);
    expect(positions).toEqual(positions.map((_, i) => i + 1));
    expect(item.title).toBe(model.title);
    expect(new Set([...nodes, ...supporting].map(n=>n.id)).size).toBe(nodes.length + supporting.length);
    expect(connections.every(c => c.role && c.cost && c.wide && c.narrow)).toBe(true);
    expect(workflow.every(step => item.notes[step.id].every(s => s.trim()))).toBe(true);
    const links = workflow.map(step=>stepAction(step, item).href);
    expect(links[1]).toBe(designUrl(model.id, exampleCurrency(model.id)));
    if (item.featured) {
      const link = new URL(links[1], "https://example.invalid");
      expect(link.searchParams.get("sample")).toBe("about");
      expect(link.searchParams.get("currency")).toBe(item.location.split(" · ").at(-1));
      const base = sampleModel(model,true);
      const change = suggestion(model.id,true,{name:"",index:-1,value:-1,rationale:""});
      expect(base.inputs[change.index].initial).not.toEqual(change.value);
      expect(inputOptions(base.inputs[change.index]).values).toContain(change.value);
      expect(validInputs(base,base.inputs.map((input,i)=>i===change.index?change.value:input.initial))).toBe(true);
      if (model.id === "aks-prod") {
        expect(link.searchParams.get("region")).toBe("westeurope");
        expect(base.inputs.map(i=>i.initial)).toEqual([6,4,2000]);
        expect(change.value).toBe(8);
      }
    }
    const linked = new URL(walkthroughLink(links[1], model.id, "CAD"),"https://example.invalid");
    expect(linked.searchParams.get("currency")).toBe("CAD");
    expect(walkthroughLink(links[4], model.id, "CAD")).toBe(azureCalculator);
    expect(links[4]).toBe(azureCalculator);
    expect(links[5]).toBe("/estimates");
    expect(demoUrl(model.id)).toMatch(new RegExp("^/demo[?]model=" + model.id + "(&.*)?#costing$"));
    expect(validInputs(model, demoQuantities(model, true).map(Number))).toBe(true);
    expect(demoQuantities(model, false)).toEqual(model.inputs.map(i=>String(i.initial)));
    if (item.featured) return;
    const { route, design } = publicDesign(model);
    expect(links[0]).toBe("/?model=" + model.id + "#cost-models");
    expect(links[2]).toBe("/architectures/" + model.id + "#costs");
    expect(links[3]).toBe(demoUrl(model.id));
    expect(links[6]).toBe("/architectures/" + model.id + "#recovery");
    expect(nodes[0].label).toBe(route.source);
    expect(connections).toHaveLength(route.steps.length);
    expect([...nodes.slice(1), ...supporting].map(n => n.label).sort()).toEqual(design.nodes.map(n => n[0]).sort());
    for (const [i, step] of route.steps.entries()) {
      const caller = step.via === undefined ? nodes[i] :
        step.via === "source" ? nodes[0] : nodes.find(n => n.label === design.nodes[step.via as number][0])!;
      expect(connections[i].from).toBe(caller.id);
      expect(connections[i].to).toBe(nodes[i+1].id);
      expect(nodes[i+1].label).toBe(design.nodes[step.node][0]);
    }
    for (const node of [...nodes, ...supporting]) {
      expect(node.cost).toBeTruthy();
      expect(node.action?.href).toMatch(/^\/(architectures\/|pricing-by-service\?service=)/);
      expect(node.action?.href).not.toContain("undefined");
    }
  });
});
