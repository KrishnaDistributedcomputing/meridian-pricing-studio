import { describe, expect, it } from "vitest";
import { commitmentPlan } from "./commitment-plan";

const rates = { payg: 0.2, sp1: 0.15, sp3: 0.11, ri1: 1000, ri3: 2200 };

describe("commitmentPlan", () => {
  it("groups by size and region and picks the cheapest commitment the term allows", () => {
    const plan = commitmentPlan([
      { sku: "Standard_D4s_v5", region: "eastus", quantity: 2, termMonths: 36, rates },
      { sku: "Standard_D4s_v5", region: "eastus", quantity: 2, termMonths: 48, rates },
      { sku: "Standard_D4s_v5", region: "westus3", quantity: 1, termMonths: 6, rates },
    ]);
    const east = plan.rows.find((row) => row.region === "eastus")!;
    expect(east.quantity).toBe(4);
    expect(east.best).toBe("ri-3"); // 2200/36 = 61.1 a VM vs payg 146
    expect(east.breakEvenMonths).toBe(Math.ceil(2200 / (0.2 * 730)));
    const west = plan.rows.find((row) => row.region === "westus3")!;
    expect(west.best).toBe("payg"); // six months: no commitment fits
    expect(plan.planned).toBeLessThan(plan.payg);
  });

  it("skips requests without prices", () => {
    expect(commitmentPlan([{ sku: "x", region: "y", quantity: 1, termMonths: 12, rates: null }]).rows).toEqual([]);
  });
});
