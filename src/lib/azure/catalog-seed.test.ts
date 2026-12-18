import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { aliasMatches, GUIDES } from "../pricing-context/guides";

async function seeded(): Promise<{ family: string; name: string }[]> {
  const text = await readFile("db/migrations/011_catalog_services.sql", "utf8");
  return [...text.matchAll(/^\s+\('((?:[^']|'')+)', '((?:[^']|'')+)', 0\)/gm)].map((match) => ({
    family: match[1].replace(/''/g, "'"),
    name: match[2].replace(/''/g, "'"),
  }));
}

describe("catalog seed", () => {
  it("lists every Azure service in the Retail Prices API once, with a family", async () => {
    const rows = await seeded();
    expect(rows.length).toBe(189);
    expect(new Set(rows.map((row) => row.name)).size).toBe(rows.length);
    expect(rows.every((row) => row.family.trim() && row.name.trim())).toBe(true);
    for (const name of ["Virtual Machines", "Azure Kubernetes Service", "Azure Cosmos DB", "Foundry Models", "Windows Virtual Desktop", "Azure DDOS Protection", "Microsoft Fabric", "Bandwidth"]) {
      expect(rows.some((row) => row.name === name), name).toBe(true);
    }
  });

  it("covers every service that has a written cost guide, under one of its names", async () => {
    const names = new Set((await seeded()).map((row) => row.name.toLowerCase()));
    const missing = GUIDES.filter((guide) => !guide.names.some((name) => names.has(name.toLowerCase()))).map((guide) => guide.names[0]);
    expect(missing).toEqual([]);
  });

  it("finds renamed services by their familiar names", () => {
    expect(aliasMatches("Azure OpenAI")).toContain("foundry models");
    expect(aliasMatches("virtual desktop")).toContain("windows virtual desktop");
    expect(aliasMatches("ai search")).toContain("azure cognitive search");
    expect(aliasMatches("x")).toEqual([]);
  });
});
