import { describe, expect, it } from "vitest";
import {
  columnVisibility,
  formatEstimateAmount,
  summarizeConfiguration,
  supportPlanFromLines,
  visibleServiceLines,
} from "./line-display";

const dns = "Zone 1, DNS, Public; 10 hosted DNS zones, 10 DNS queries";
const monitor = `${Array.from({ length: 40 }, () => "0 GB data ingestion").join(", ")}, 0 API calls, 5 GB logs analyzed, 2 metric alerts`;

describe("estimate line display", () => {
  it("formats money, drops support, repairs shifted DNS, and summarizes long configuration", () => {
    expect(formatEstimateAmount("325.87", "USD")).toBe("$325.87");
    expect(formatEstimateAmount("1277.5", "USD")).toBe("$1,277.50");
    expect(formatEstimateAmount("2943.55", "USD")).toBe("$2,943.55");
    expect(formatEstimateAmount("0", "USD")).toBe("$0.00");
    expect(formatEstimateAmount(null, "USD")).toBe("—");

    const lines = visibleServiceLines([
      { service: "Application Gateway", label: "WAF v2", region: "East US", sku: "", quantity: null, term: "" },
      { service: "Support", label: "0", region: "", sku: "", quantity: null, term: "" },
      { service: "Azure DNS", label: "", region: dns, sku: "", quantity: null, term: "" },
      { service: "Azure Monitor", label: monitor, region: "Canada Central", sku: "", quantity: "", term: "" },
    ]);
    expect(lines.map((line) => line.service)).toEqual(["Application Gateway", "Azure DNS", "Azure Monitor"]);
    expect(lines[1]).toMatchObject({ label: dns, region: "Global" });
    expect(supportPlanFromLines([
      { service: "Support", label: "0" },
      { service: "Support", label: "Developer" },
    ], "")).toBe("Developer");
    expect(columnVisibility(lines)).toEqual({ sku: false, quantity: false, term: false });
    expect(columnVisibility([{ sku: "Standard_D4s_v5", quantity: "2", term: "1 Year" }])).toEqual({ sku: true, quantity: true, term: true });

    const summary = summarizeConfiguration(monitor);
    expect(summary.expandable).toBe(true);
    expect(summary.summary).toContain("5 GB logs analyzed");
    expect(summary.summary).not.toContain("0 GB data ingestion");
    expect(summary.full).toContain("0 GB data ingestion");
    expect(summarizeConfiguration("D4s v5").expandable).toBe(false);
  });
});
