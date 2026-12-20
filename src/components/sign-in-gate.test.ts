import { describe, expect, it } from "vitest";
import { gateFor } from "./sign-in-gate";

describe("sign-in gate", () => {
  it("explains the page being opened", () => {
    expect(gateFor("/studio").title).toBe("Sign in to start an Azure estimate");
    expect(gateFor("/studio").points.length).toBeGreaterThan(0);
    expect(gateFor("/overview").kicker).toBe("Customer overview");
    expect(gateFor("/s/abc").kicker).toBe("What-if sheets");
    expect(gateFor("/estimates/e1").kicker).toBe("Calculator estimates");
    expect(gateFor("/admin").title).toBe("Sign in to continue");
  });
});
