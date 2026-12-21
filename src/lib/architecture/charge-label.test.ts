import { describe, expect, it } from "vitest";
import { createDisplayFormat, defaultDisplay } from "@/lib/display-format";
import { chargeLabel, zeroMeterLabel } from "./charge-label";

const { money } = createDisplayFormat();

describe("architecture charge labels", () => {
  it("distinguishes missing prices, known zero amounts and explicit meter status", () => {
    for (const amount of [null, undefined, NaN, Infinity]) {
      expect(chargeLabel(amount, "USD", money, "Included")).toBe("Needs price");
    }
    expect(chargeLabel(0, "USD", money)).toBe("No charge modeled");
    expect(chargeLabel(0, "USD", money, "Paused")).toBe("Paused");
    expect(zeroMeterLabel(["0 units"])).toBe("No usage");
    expect(zeroMeterLabel([0, " × ", {rate: 12}])).toBe("No usage");
    expect(zeroMeterLabel([5, " × ", {rate: 0}])).toBe("No charge at this usage");
    expect(zeroMeterLabel([5, " × ", {rate: 0}, " + ", 10, " × ", {rate: 2}])).toBeUndefined();
    expect(zeroMeterLabel(undefined)).toBeUndefined();
  });

  it("keeps positive and negative charges visible even with whole-currency settings", () => {
    const whole = createDisplayFormat({...defaultDisplay, precision: "0", locale: "de-DE"}).money;
    expect(chargeLabel(.04, "CAD", whole)).toBe("CAD 0,04");
    expect(chargeLabel(-.04, "CAD", whole)).toBe("CAD -0,04");
    expect(chargeLabel(-.00203, "CAD", whole)).toBe("CAD -0,00203");
    expect(chargeLabel(.0000000003, "CAD", whole)).toBe("< CAD 0,01");
    expect(chargeLabel(-.0000000003, "CAD", whole)).toBe("> CAD -0,01");
    expect(chargeLabel(103.8, "CAD", whole)).toBe(whole(103.8, "CAD"));
  });
});
