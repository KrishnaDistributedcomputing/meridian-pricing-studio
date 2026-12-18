import { describe, expect, it } from "vitest";
import { capacityTips, vcpusOf } from "./vm-capacity";

describe("VM capacity advice", () => {
  it("reads vCPUs from the size name", () => {
    expect(vcpusOf("Standard_D4s_v5")).toBe(4);
    expect(vcpusOf("Standard_NC24ads_A100_v4")).toBe(24);
    expect(vcpusOf("custom")).toBeNull();
  });

  it("picks advice that fits the line", () => {
    const reserved = capacityTips({ sku: "Standard_D4s_v5", quantity: 200, model: "ri-3", hoursPerMonth: 730 }).map((tip) => tip.title);
    expect(reserved).toContain("Reservations and savings plans lower price, not risk");
    expect(reserved).toContain("Provision in phases");
    const gpu = capacityTips({ sku: "Standard_NC24ads_A100_v4", quantity: 2, model: "payg", hoursPerMonth: 730 }).map((tip) => tip.title);
    expect(gpu).toContain("GPU sizes are often constrained");
    expect(gpu).toContain("Always-on: commit and secure");
    expect(gpu).not.toContain("Provision in phases");
  });
});
