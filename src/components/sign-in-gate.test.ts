import { describe, expect, it } from "vitest";
import { gateFor } from "./sign-in-gate";

describe("sign-in gate", () => {
  it("explains the page being opened", () => {
    expect(gateFor("/studio").title).toBe("Sign in to start an Azure estimate");
    expect(gateFor("/studio").points.length).toBeGreaterThan(0);
    expect(gateFor("/overview").kicker).toBe("Customer overview");
    expect(gateFor("/overview").detail).toContain("Choose a customer");
    expect(gateFor("/overview").points).toContain("Open saved customer sheets");
    expect(gateFor("/s/abc").kicker).toBe("Saved quotes");
    expect(gateFor("/estimates/e1").kicker).toBe("Calculator estimates");
    expect(gateFor("/admin").title).toBe("Sign in to continue");
  });

  it("distinguishes versioned imports from updates to a quote", () => {
    const estimates = gateFor("/estimates/one").points.join(" ");
    expect(estimates).toContain("export again in Azure Pricing Calculator");
    expect(estimates).toContain("Upload new version");
    expect(estimates).toContain("under Versions");
    expect(estimates).not.toContain("Preview current retail prices");
    expect(gateFor("/s/quote-id").points.join(" ")).toContain("before updating the quote");
  });
});
