import { describe, expect, it } from "vitest";
import { limits, pilot, scenarios } from "./engine";
import { fabricField, type FabricQuantity } from "./inputs";

describe("Fabric cost field guidance", () => {
  it("provides a worked example and valid presets for every numeric input in all scenarios", () => {
    for (const { input } of scenarios) {
      for (const key of Object.keys(limits) as FabricQuantity[]) {
        const { presets, max, step, help, example } = fabricField(key, input);
        const values = presets.map(option => typeof option === "number" ? option : option.value);
        expect(values).toContain(input[key]);
        expect(values).toEqual([...new Set(values)].sort((a, b) => a - b));
        expect(values.every(v => v >= 0 && v <= max)).toBe(true);
        expect(step).toBe(["pro", "extra"].includes(key) ? 0.01 : 1);
        expect(help.length).toBeGreaterThan(20);
        expect(example).toMatch(/\d/);
      }
    }
  });

  it("offers only existing seats up to the corresponding population", () => {
    for (const total of [0, 1, 2, 9, 13, 475, 32100, 50000]) {
      const authors = fabricField("coveredAuthors", { ...pilot, authors: total });
      const viewers = fabricField("coveredViewers", { ...pilot, viewers: total });
      expect(authors.presets).toEqual(viewers.presets);
      expect(authors.max).toBe(total);
      expect(authors.presets[0]).toBe(0);
      expect(authors.presets.at(-1)).toBe(total);
    }
    expect(fabricField("coveredAuthors", { ...pilot, authors: NaN }).max).toBe(limits.coveredAuthors);
    expect(fabricField("coveredViewers", { ...pilot, viewers: 50001 }).max).toBe(limits.coveredViewers);
  });
});
