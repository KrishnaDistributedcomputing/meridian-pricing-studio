import { describe, expect, it } from "vitest";
import { REGIONS, regionById, regionsByGeography } from "./regions";

describe("public Azure pricing regions", () => {
  it("includes restricted recovery pairs and keeps Global outside the regional scope", () => {
    const groups = regionsByGeography();
    const ids = groups.flatMap(group => group.regions.map(r => r.id));
    expect(new Set(ids).size).toBe(REGIONS.length);
    expect(ids).toHaveLength(REGIONS.length);
    const regional = groups.filter(group => group.geography !== "Global").flatMap(group => group.regions);
    expect(regional.length).toBeGreaterThanOrEqual(62);
    expect(regional.some(r => r.id === "global")).toBe(false);
    expect(groups.find(group => group.geography === "Global")?.regions.map(r => r.id)).toEqual(["global"]);
    for (const region of regional) {
      expect(region.id).toMatch(/^[a-z0-9]+$/);
      expect(regionById(region.id)).toBe(region);
    }
  });

  it.each([
    ["australiacentral2", "Australia Central 2", "Asia Pacific"],
    ["swedensouth", "Sweden South", "Europe"],
    ["taiwannorthwest", "Taiwan Northwest", "Asia Pacific"],
  ])("resolves %s as its own restricted pricing region", (id, name, geography) => {
    const region = regionById(id);
    expect(region).toMatchObject({ name, geography, access: "restricted" });
    expect(region.zones).toBeUndefined();
  });
});
