import { describe, expect, it } from "vitest";
import { costModels } from "../../cost-models/catalog";
import { validInputs, withControls } from "../../cost-models/controls";
import { networkPlans } from "../network";
import { componentFor } from "../catalog";
import { publicDesign } from "../public-design";
import { currentRole } from "../roles";
import { updates } from "./index";

describe("Microsoft reference designs", () => {
  it("covers the existing catalog with a distinct pattern and a valid proposal for each workload", () => {
    const ids = costModels.map(m => m.id).sort();
    expect(Object.keys(updates).sort()).toEqual(ids);
    expect(Object.keys(networkPlans).sort()).toEqual(ids);
    expect(new Set(Object.values(updates).map(u => u.title)).size).toBe(ids.length);
    for (const model of costModels) {
      const update = updates[model.id];
      const plan = networkPlans[model.id];
      expect(new URL(update.reference[1]).origin).toBe("https://learn.microsoft.com");
      expect(plan.paths.slice(-update.paths.length), model.id).toEqual(update.paths);
      expect(update.controls.some(value => value > 0), model.id).toBe(true);
      const values = [...model.inputs.map(input => input.initial), ...update.controls];
      expect(validInputs(withControls(model), values), model.id).toBe(true);
    }
  });

  it("retains old gateway tags and assigns the zone-capable SKU only to the affected designs", () => {
    const legacy = "VPN Gateway VpnGw2";
    for (const model of costModels) {
      const role = currentRole(model.id, legacy);
      if (model.id === "landing-zone" || model.id === "branch-firewall") {
        expect(role).toBe("VPN Gateway VpnGw2AZ");
        expect(publicDesign(model).design.lines.find(line => line.role === role)?.monthly).toBeCloseTo(0.54 * 730);
      } else {
        expect(role).toBe(legacy);
      }
    }
    expect(componentFor("landing-zone", legacy)).toBeDefined();
    expect(componentFor("landing-zone", legacy)).toEqual(componentFor("landing-zone", legacy + "AZ"));
  });
});
