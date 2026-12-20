import { describe, expect, it } from "vitest";
import { growthProjection } from "./growth";

describe("growthProjection", () => {
  it("is flat with no growth", () => {
    const [one, three, five] = growthProjection(1000, 0, 500);
    expect(one).toMatchObject({ year: 1, monthlyAtEnd: 1000, yearSpend: 12000, cumulative: 12500 });
    expect(three.cumulative).toBe(36500);
    expect(five.cumulative).toBe(60500);
  });

  it("compounds yearly growth monthly", () => {
    const rows = growthProjection(1000, 20);
    expect(rows[0].monthlyAtEnd).toBeCloseTo(1000 * Math.pow(1.2, 11 / 12), 6);
    expect(rows[1].yearSpend).toBeGreaterThan(rows[0].yearSpend * 1.4);
    expect(rows[1].monthlyAtEnd).toBeCloseTo(1000 * Math.pow(1.2, 35 / 12), 6);
    expect(rows[2].monthlyAtEnd).toBeCloseTo(1000 * Math.pow(1.2, 59 / 12), 6);
  });
});
