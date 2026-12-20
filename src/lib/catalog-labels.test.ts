import { describe, expect, it } from "vitest";
import { layoutRates, meterLabel } from "./catalog-labels";

describe("catalog rate labels", () => {
  it("drops the SKU repeated at the start of the meter name", () => {
    expect(meterLabel("Cloud", "Cloud Data Movement")).toBe("Data Movement");
    expect(meterLabel("On Premises", "On Premises Low Frequency Activity")).toBe("Low Frequency Activity");
    expect(meterLabel("Standard", "Standard")).toBe("Standard");
    expect(meterLabel("Cloud", "Inactive Pipeline")).toBe("Inactive Pipeline");
  });

  it("groups a SKU's meters under one heading", () => {
    const rows = layoutRates([
      { skuName: "Cloud", meterName: "Cloud Data Movement" },
      { skuName: "Cloud", meterName: "Inactive Pipeline" },
      { skuName: "Basic", meterName: "Basic Gateway" },
    ]);
    expect(rows.map((row) => (row.kind === "heading" ? `# ${row.sku}` : `${row.title}|${row.detail}`))).toEqual([
      "# Cloud",
      "Data Movement|",
      "Inactive Pipeline|",
      "Basic|Gateway",
    ]);
  });
});
