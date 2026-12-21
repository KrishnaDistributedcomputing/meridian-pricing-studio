import { describe, expect, it } from "vitest";
import { costModels } from "./catalog";
import { controlInputs } from "./controls";
import { inputHelp } from "./input-help";

describe("cost model quantity guidance", () => {
  it("provides concise instructions for every workload field and optional control", () => {
    for (const input of [...costModels.flatMap(model => model.inputs), ...controlInputs]) {
      const text = inputHelp(input);
      expect(text.trim().length, input.label).toBeGreaterThan(20);
      expect(text.length, input.label).toBeLessThanOrEqual(125);
      expect(text, input.label).not.toEqual(input.label);
    }
  });

  it("distinguishes circuit count, read and write directions, and the peering site's zone", () => {
    const er = costModels.find(model => model.id === "expressroute")!;
    const [circuits, reads, , writes, , zone] = er.inputs.map(inputHelp);
    expect(circuits).toContain("two links");
    expect(reads).toContain("from Blob to your network");
    expect(writes).toContain("from your network to Blob");
    expect(zone).toContain("peering city");
    expect(zone).toContain("same billing zone");
  });

  it("explains scaled units without changing the pricing input", () => {
    const operations = controlInputs.find(input => input.label.startsWith("Key Vault"))!;
    expect(inputHelp(operations)).toContain("10 for 100,000 operations");
    const { inputs } = costModels.find(model => model.id === "sftp-ingestion")!;
    expect(inputHelp(inputs[1])).toContain("10 for one million files");
  });
});
