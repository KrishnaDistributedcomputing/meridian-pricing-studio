import { describe, expect, it } from "vitest";
import { avdChoice, avdGuidance, avdOptions, type AvdFieldKey } from "./inputs";
import { defaults, MONTH } from "./model";

describe("AVD guided cost inputs", () => {
  it("offers the complete guide, with worked examples, without requiring custom entries", () => {
    const { internal, external, plan: _plan, v2: _v2, ...costs } = defaults;
    const limits: Partial<Record<AvdFieldKey, number>> = {
      users: 1000, peak: 100, density: 100, spare: 500, business: MONTH, baseline: 10,
      profile: 100, licensed: 100, active: 100, desktops: 100, reserve: 100,
    };
    const fields = [...Object.entries(internal), ...Object.entries(external), ...Object.entries(costs)];
    expect(fields).toHaveLength(31);
    for (const [key, amount] of fields) {
      const field = key as AvdFieldKey;
      const max = limits[field] ?? 1000000;
      const options = avdOptions(field, max);
      expect(options).toContain(amount);
      expect(avdGuidance(field).example).toMatch(/\d/);
      expect(avdGuidance(field).meaning.length).toBeGreaterThan(20);
      for (const n of options) {
        expect(avdChoice(field, n, max, "en-CA")).not.toMatch(/undefined|NaN|CAD 0\b/);
      }
    }
    expect(avdGuidance("users", true).example).toContain("profiles");
    expect(avdGuidance("users", false).example).toContain("contractors");
  });

  it("limits suggestions to attainable whole counts when pools shrink or shut down", () => {
    for (const field of ["peak", "licensed", "desktops", "active", "baseline", "spare"] as const) {
      for (const max of [0, 1, 2, 3, 7, 19, 55, 100, 947]) {
        const options = avdOptions(field, max);
        expect(options[0]).toBe(0);
        expect(options).toEqual([...new Set(options)].sort((a, b) => a - b));
        expect(options.every(n => Number.isInteger(n) && n >= 0 && n <= max)).toBe(true);
        if (field !== "spare") expect(options.at(-1)).toBe(max);
      }
    }
    expect(avdChoice("peak", 2, 3, "en-CA")).toBe("2 of 3");
    expect(avdChoice("peak", 35, 50, "en-CA")).toBe("35 · 70% of 50");
    expect(avdChoice("desktops", 0, 50, "en-CA")).toMatch(/RemoteApp/);
  });

  it("separates monthly, one-time, percentage and omitted amounts", () => {
    expect(avdChoice("business", 176, MONTH, "en-CA")).toContain("8 h × 22 days");
    expect(avdChoice("business", MONTH, MONTH, "en-CA")).toContain("24/7");
    expect(avdChoice("setup", 5000, 1000000, "en-CA")).toContain("once");
    expect(avdChoice("audit", 150, 1000000, "en-CA")).toBe("CAD 150 / month");
    expect(avdChoice("reserve", 15, 100, "en-CA")).toBe("15%");
    expect(avdChoice("licence", 0, 1000000, "en-CA")).toBe("Price omitted");
    expect(avdChoice("users", 0, 1000, "en-CA")).toContain("Pool off");
  });
});
