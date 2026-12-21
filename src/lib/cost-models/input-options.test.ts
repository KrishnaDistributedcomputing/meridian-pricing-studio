import { describe, it, expect } from "vitest";
import { costModels } from "./catalog";
import { controlInputs, validQuantity } from "./controls";
import { choiceLabel, inputOptions, zoneExamples } from "./input-options";
import { locationsByName } from "./provider-directory";

describe("guided workload quantities", () => {
  it("keeps the starting value and provides a route to every valid quantity", () => {
    for (const input of [...costModels.flatMap(m => m.inputs), ...controlInputs]) {
      const { values, custom } = inputOptions(input);
      expect(values, input.label).toContain(input.initial);
      expect(values.length).toBeGreaterThan(1);
      expect(values.length).toBeLessThanOrEqual(12);
      expect(values).toEqual([...new Set(values)].sort((a,b) => a-b));
      expect(values.every(n => validQuantity(input, n)), input.label).toBe(true);
      if (!custom) expect(values.length).toBe(1 + Math.floor((input.max-input.min)/input.step));
    }
  });
  it("keeps circuit and zone choices exhaustive and uses real examples from the directory", () => {
    const { inputs } = costModels.find(m => m.id === "expressroute")!;
    expect(inputOptions(inputs[0])).toEqual({values:[1,2],custom:false});
    expect(inputOptions(inputs[5])).toEqual({values:[1,2,3,4],custom:false});
    for (const [index, examples] of zoneExamples.entries()) {
      for (const name of examples.split(", ")) {
        const key = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
        expect(locationsByName.get(key)?.zone, name).toBe(index+1);
      }
    }
    expect(choiceLabel(controlInputs[1],10,"en-US")).toBe("10 · 100,000 operations");
  });
});
