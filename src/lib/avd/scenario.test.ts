import { describe, expect, it } from "vitest";
import { defaults, GUIDE, plans, priceAvd, type Configuration, type Plan } from "./model";
import { avdSettingsUrl, decodeAvdSettings, encodeAvdSettings } from "./scenario";

const settings = {
  internal: { users: 990, peak: 894, density: 1, spare: 500, business: 730, baseline: 1394, profile: 100 },
  external: { users: 140, peak: 76, density: 12, spare: 0, business: 176, baseline: 2, profile: 25 },
  licensed: 23, active: 110, desktops: 57, licence: 12.34, network: 3, logs: 999999.99, security: 4,
  backup: 5, identity: 6, support: 7, setup: 1000000, extraNetwork: 0.01, extraSecurity: 25,
  audit: 150.01, governance: 21.24, recovery: 90, reserve: 8.25, plan: "savings", v2: true,
} satisfies Configuration;

describe("AVD settings links and tab recovery", () => {
  it("round trips every setting independently and preserves a temporarily disabled pool", () => {
    for (const plan of Object.keys(plans) as Plan[]) {
      for (const input of [defaults, settings, { ...settings, internal: { ...settings.internal, users: 0 } }]) {
        const c = { ...input, plan };
        expect(decodeAvdSettings(encodeAvdSettings(c))).toEqual(c);
      }
    }
    const original = { ...settings, v2: false };
    const restored = decodeAvdSettings(encodeAvdSettings(original))!;
    const budget = priceAvd(restored, GUIDE).sum("budget");
    expect(budget).toBe(priceAvd(original, GUIDE).sum("budget"));
    expect(priceAvd(restored, { ...GUIDE, disk: 30 }).sum("budget")).toBeGreaterThan(budget);
  });

  it("builds an explicit public URL without account data, incoming query strings, or rate cards", () => {
    const extra = { ...settings, email: "example@test.invalid", rates: GUIDE };
    const hash = encodeAvdSettings(extra);
    const url = new URL(avdSettingsUrl("https://example.test/avd?client=secret#avd-pools", "eastus", hash)!);
    expect(url.href).toBe("https://example.test/avd?region=eastus" + encodeAvdSettings(settings));
    expect(decodeAvdSettings(url.hash)).toEqual(settings);
    for (const region of ["global", "", "eastus&client=secret"]) {
      expect(avdSettingsUrl(url.origin, region, hash)).toBeNull();
    }
    expect(avdSettingsUrl(url.origin, "eastus", "#avd-pools")).toBeNull();
  });

  it("rejects invalid links as a whole, including unexpected values and unsupported versions", () => {
    const hash = encodeAvdSettings(settings);
    const parts = hash.split(",");
    const invalid = ["#avd-pools", "", hash + ",", hash + ",0", hash.slice(0, hash.lastIndexOf(",")), hash + "0".repeat(301)];
    for (const [index, raw] of [
      [0, "#avd=2"], [1, "constructor"], [2, "true"], [3, "1001"], [4, "80.1"], [5, "0"],
      [6, "501"], [7, "731"], [8, "1501"], [9, "101"], [10, "-1"], [16, "0"], [17, "1001"],
      [18, "1e3"], [19, ""], [20, "Infinity"], [21, "NaN"], [22, "1000000.01"], [31, "0.001"], [33, "100.01"],
    ] as const) {
      const bad = [...parts];
      bad[index] = raw;
      invalid.push(bad.join(","));
    }
    for (const value of invalid) expect(decodeAvdSettings(value), value).toBeNull();
  });
});
