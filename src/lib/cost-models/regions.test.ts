import { describe, expect, it } from "vitest";
import { REGIONS, regionLabel } from "@/lib/azure/regions";
import { costModels, modelDrafts } from "./catalog";
import { locate, locationQuery, placeDrafts } from "./regions";
import { addControls } from "./control-drafts";
import { validInputs } from "./controls";
import { runbook } from "@/lib/architecture/runbooks";
import { assessDrill } from "@/lib/architecture/drill";

describe("regional architecture pricing", () => {
  it("allows only Azure deployments and distinct second sites", () => {
    const model = costModels.find(item=>item.id==="canada-dr")!;
    for (const id of ["", "unknown", "global", "Global", "constructor", null, {}, 3]) {
      expect(locate(model, id)).toBeUndefined();
      expect(locate(model, "westus", id)).toBeUndefined();
    }
    expect(locate(model,"eastus","eastus")).toBeUndefined();
    expect(locate(costModels[0],"westus","eastus")).toBeUndefined();
    const swapped = locate(model,"canadaeast")!;
    expect(swapped.secondaryRegion).toBe("canadacentral");
    expect(swapped.purpose).toContain("primary in Canada East with a warm standby in Canada Central");
    expect(locationQuery(model,swapped)).toBe("?region=canadaeast&secondaryRegion=canadacentral");
    expect(locationQuery(model,model)).toBe("");
  });
  it("places all services and transfers without changing templates or moving Global meters", () => {
    for (const model of costModels) {
      const values = model.inputs.map(i=>i.initial);
      const original = modelDrafts(model.id,values);
      for (const r of REGIONS.filter(r=>r.id!=="global")) {
        const regional = locate(model,r.id)!;
        const {drafts,labels} = modelDrafts(model.id,values);
        placeDrafts(model,regional,drafts);
        addControls(r.id,[1,5,10,100],drafts,labels);
        for (const d of drafts) {
          if (d.egress) expect(d.egress).toMatchObject({mode:"inter-region",destination:regionLabel(regional.secondaryRegion!)});
          if (d.kind==="bandwidth" && d.mode==="inter-region") {
            expect(d.destination).toBe(regionLabel(regional.secondaryRegion!));
            expect(d.destination).not.toBe(regionLabel(r.id));
          }
          if (d.lockRegion && model.meterSites[String(d.role)] === "zone") {
            expect(d.region).toBe("zone1");
            continue;
          }
          if (![regional.region,regional.secondaryRegion,"global"].includes(String(d.region).toLowerCase())) {
            throw new Error(model.id+" unexpected "+d.region+" for "+r.id);
          }
        }
        if (!drafts.some(d=>d.region===r.id) || drafts.at(-1)?.region !== r.id) throw new Error("Missing regional meter");
      }
      expect(modelDrafts(model.id,values)).toEqual(original);
    }
  });
  it("gives each design a valid cost change, operational tests and recovery steps", () => {
    for (const model of costModels) {
      const b = runbook(model.id), values = model.inputs.map(i=>i.initial);
      expect(b.audit).toHaveLength(3);
      expect(b.security).toHaveLength(3);
      expect(b.governance.length).toBeGreaterThanOrEqual(2);
      expect(b.availability).toHaveLength(3);
      expect(b.recovery).toHaveLength(4);
      expect(values[b.scenario.index]).not.toBe(b.scenario.value);
      values[b.scenario.index] = b.scenario.value;
      expect(validInputs(model, values),model.id).toBe(true);
    }
    expect(assessDrill(["10","0","10","0"])?.passed).toBe(true);
    expect(assessDrill(["10","0","11","1"])).toEqual({downtime:1,dataLoss:1,passed:false});
    expect(assessDrill(["10","0","5",""])).toBeUndefined();
  });
});
