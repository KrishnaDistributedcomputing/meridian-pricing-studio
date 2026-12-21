import { describe, expect, it } from "vitest";
import { defaults, GUIDE, avdCsv, extraKeys, ledger, priceAvd } from "./model";

describe("AVD dual-pool guide", () => {
  it("matches the 4 Nov 2026 CAD example including both access populations and monthly overhead", () => {
    const { internal, external, sum, perUser, cost } = priceAvd(defaults, GUIDE);
    expect(internal).toMatchObject({ peak: 70, hosts: 10, demand: 9, spare: 1, hours: 2710, access: 800, newLicences: 20 });
    expect(external).toMatchObject({ active: 100, desktops: 100, access: 1403.75 });
    expect(sum("hours")).toBe(5420);
    expect(sum("profiles")).toBe(6000);
    expect(sum("compute")).toBeCloseTo(3256.336, 5);
    expect(sum("disks")).toBeCloseTo(553.414, 5);
    expect(sum("storage")).toBeCloseTo(2036.014, 5);
    expect(sum("services")).toBe(600);
    expect(sum("extras")).toBe(0);
    expect(sum("infrastructure")).toBeCloseTo(5892.35, 5);
    expect(sum("recurring")).toBeCloseTo(8496.10, 5);
    expect(sum("reserve")).toBeCloseTo(883.8525, 5);
    expect(sum("budget")).toBeCloseTo(9379.9525, 5);
    expect(sum("annual")).toBeCloseTo(112559.43, 5);
    expect(sum("firstYear")).toBeCloseTo(122559.43, 5);
    expect(perUser).toBeCloseTo(42.48);
    expect(cost("baseline")).toBeCloseTo(2920.31);
    expect(cost("fleet")).toBeCloseTo(5411.46);
    expect(cost("savings")).toBeCloseTo(2976.17);
    expect(avdCsv(defaults, GUIDE, "guide")).toContain('"First-year budget","First-year budget"');
  });
  it("adds shared costs once to infrastructure, the reserve, user costs and budgets", () => {
    const config = { ...defaults, extraNetwork: 50, extraSecurity: 75, audit: 100.01, governance: 20, recovery: 160 };
    const before = priceAvd(defaults, GUIDE);
    const { internal, external, sum, perUser } = priceAvd(config, GUIDE);
    const increment = 405.01;
    expect(internal.audit).toBe(50.01);
    expect(external.audit).toBe(50);
    expect(sum("services")).toBe(600);
    for (const key of ["network", "logs", "security", "backup", "identity", "access", "support", "setup"] as const) {
      expect(sum(key)).toBe(before.sum(key));
    }
    for (const key of extraKeys) expect(sum(key)).toBeCloseTo(config[key], 5);
    expect(sum("extras")).toBeCloseTo(increment, 5);
    for (const key of ["infrastructure", "recurring", "reserve", "budget", "annual", "firstYear"] as const) {
      const factor = { infrastructure: 1, recurring: 1, reserve: .15, budget: 1.15, annual: 13.8, firstYear: 13.8 };
      expect(sum(key) - before.sum(key)).toBeCloseTo(increment * factor[key], 5);
    }
    expect(perUser).toBeCloseTo(before.perUser + increment / 200, 5);
    const rows = ledger.filter(([group, key]) => group === "A" && key !== "infrastructure");
    expect(rows.reduce((n, [, key]) => n + sum(key), 0)).toBeCloseTo(sum("infrastructure"), 5);
    const csv = avdCsv(config, GUIDE, "guide");
    expect(csv).toContain('"A · Extra · Auditing and log retention","50.01","50.00","100.01"');
    expect(csv).toContain('"A · Extra · Disaster recovery","80.00","80.00","160.00"');
    expect(csv).toContain('"Governance","20"');
  });
  it("charges shared costs only to enabled pools without losing the configured amounts", () => {
    const config = { ...defaults, audit: 19.99, governance: .01, reserve: 0 };
    const off = { ...defaults.internal, users: 0 };
    for (const side of ["internal", "external"] as const) {
      const result = priceAvd({ ...config, [side]: off }, GUIDE);
      expect(result[side].extras).toBe(0);
      expect(result[side].firstYear).toBe(0);
      expect(result.sum("extras")).toBeCloseTo(20, 5);
      expect(result.sum("services")).toBe(300);
      expect(result.sum("budget")).toBe(result.sum("recurring"));
    }
    const none = priceAvd({ ...config, internal: off, external: off }, GUIDE);
    expect(none.sum("extras")).toBe(0);
    expect(none.sum("firstYear")).toBe(0);
  });
  it("keeps user access distinct from concurrency and bills each active customer once", () => {
    const { internal, external } = priceAvd({ ...defaults, active: 50, desktops: 20, licensed: 120 }, GUIDE);
    expect(internal.access).toBe(0);
    expect(external.peak).toBe(50);
    expect(external.profiles).toBe(3000);
    expect(external.access).toBeCloseTo(30 * GUIDE.apps + 20 * GUIDE.desktop);
    expect(priceAvd({ ...defaults, desktops: 0 }, GUIDE).external.access).toBeCloseTo(772.06);
  });
  it("needs no access meters for idle customers but retains provisioned infrastructure", () => {
    const rates = { ...GUIDE, apps: undefined, desktop: undefined };
    const config = { ...defaults, active: 0, plan: "baseline" as const };
    const { external } = priceAvd(config, rates);
    expect(external).toMatchObject({ users: 100, profiles: 3000, active: 0, desktops: 0, peak: 0, access: 0,
      hours: 730, demand: 0, hosts: 1, services: 300 });
    expect(external.compute).toBeCloseTo(730 * GUIDE.reserved);
    expect(external.storage).toBeCloseTo(GUIDE.disk + 3000 * GUIDE.files);
    expect(external.budget).toBe(priceAvd(config, GUIDE).external.budget);
    expect(() => priceAvd({ ...config, active: 1 }, rates)).toThrow(/access/);
  });
  it("omits all pool costs for zero users and includes only baseline hosts outside business hours", () => {
    const config = { ...defaults, internal: { ...defaults.internal, users: 0 }, external: { ...defaults.external, business: 0 } };
    const a = priceAvd(config, GUIDE);
    expect(a.internal.firstYear).toBe(0);
    expect(a.sum("hours")).toBe(730);
    expect(a.external.disks).toBeCloseTo(10 * GUIDE.disk);
    expect(a.external.profiles).toBe(3000);
    expect(a.sum("services")).toBe(300);
    expect(priceAvd({ ...config, external: config.internal }, GUIDE).perUser).toBe(0);
  });
  it("bills full committed hours, keeping the uncovered portion on PAYG", () => {
    const { internal } = priceAvd({ ...defaults, plan: "baseline" }, GUIDE);
    expect(internal.compute).toBeCloseTo(730 * GUIDE.reserved + 1980 * GUIDE.payg, 5);
    expect(internal.choices.fleet).toBeGreaterThan(internal.choices.payg);
  });
  it("prices SSD v2 per share and applies the included performance once", () => {
    const config = { ...defaults, v2: true };
    expect(() => priceAvd(config, GUIDE)).toThrow();
    const rates = { ...GUIDE, v2: { storage: .000235, iops: .000063, throughput: .000093 } };
    const { internal } = priceAvd(config, rates);
    expect(internal).toMatchObject({ iops: 6000, throughput: 400 });
    expect(internal.storage).toBeCloseTo(10 * GUIDE.disk + 730 * (3000 * .000235 + 3000 * .000063 + 300 * .000093));
  });
});
