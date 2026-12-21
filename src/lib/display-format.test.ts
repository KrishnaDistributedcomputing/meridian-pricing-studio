import { describe, expect, it } from "vitest";
import { createDisplayFormat, defaultDisplay, parseDisplay } from "./display-format";

describe("display preferences", () => {
  it("groups imported amounts and uses each currency's default precision", () => {
    const { money } = createDisplayFormat();
    expect(money("5571.12034", "USD")).toBe("USD 5,571.12");
    expect(money("5,571.12034", "cad")).toBe("CAD 5,571.12");
    expect(money(-5571.99, "JPY")).toBe("JPY -5,572");
    expect(money("125.9986", "KWD")).toBe("KWD 125.999");
    expect(money(0, "EUR")).toBe("EUR 0.00");
    expect(money("9007199254740993.12", "USD")).toBe("USD 9,007,199,254,740,993.12");
  });

  it("corrects binary noise at half cents without changing imported decimals or tiny rates", () => {
    const { money } = createDisplayFormat();
    expect(money(2 * 324 * 0.20 + 3 * 0.025, "USD")).toBe("USD 129.68");
    expect(money(-129.67499999999998, "USD")).toBe("USD -129.68");
    expect(money(129.67499999, "USD")).toBe("USD 129.67");
    expect(money("129.67499999999998", "USD")).toBe("USD 129.67");
    expect(money(0.00000000156, "USD", 11)).toBe("USD 0.00000000156");
  });

  it("keeps small unit rates legible when monthly totals use fewer decimal places", () => {
    const whole = createDisplayFormat({ ...defaultDisplay, precision: "0" });
    expect(whole.money(155.75, "CAD")).toBe("CAD 156");
    expect(whole.rate(0.0000012, "USD", 4)).toBe("USD 0.0000012");
    expect(whole.rate(0.0012, "CAD", 4)).toBe("CAD 0.0012");
    expect(createDisplayFormat({ ...defaultDisplay, precision: "6" }).rate(0.001234, "CAD", 4)).toBe("CAD 0.001234");
  });

  it("changes symbols, separators and display decimals independently of the price", () => {
    const sample = "5571.12034";
    const { money } = createDisplayFormat({ ...defaultDisplay, locale: "de-DE", precision: "4" });
    expect(money(sample, "USD")).toBe("USD 5.571,1203");
    expect(money(sample, "USD", 0)).toBe("USD 5.571");
    expect(createDisplayFormat({ ...defaultDisplay, notation: "symbol" }).money(sample, "USD")).toBe("$5,571.12");
    expect(createDisplayFormat({ ...defaultDisplay, locale: "en-IN" }).money(1234567.89, "INR")).toBe("INR 12,34,567.89");
    expect(createDisplayFormat().money(sample, "USD", 5)).toBe("USD 5,571.12034");
  });

  it("does not invent zeros or default invalid currency codes to USD", () => {
    const { money } = createDisplayFormat();
    for (const value of [NaN, Infinity, null, undefined, "", " ", "USD", "1,20", "0x20", "1e999"]) {
      expect(money(value, "CAD")).toBe("—");
    }
    expect(money("5571.12", "")).toBe("5,571.12");
    expect(money("5571.12", "INVALID")).toBe("INVALID 5,571.12");
  });

  it("ignores damaged browser settings without discarding other valid choices", () => {
    expect(parseDisplay(null)).toEqual(defaultDisplay);
    expect(parseDisplay("{")).toEqual(defaultDisplay);
    expect(parseDisplay("null")).toEqual(defaultDisplay);
    expect(parseDisplay(JSON.stringify({
      notation: "wrong", precision: "99", timeZone: "not/real", locale: "toString", dateFormat: "__proto__", clock: "24",
    }))).toEqual({ ...defaultDisplay, clock: "24" });
    const valid = { notation: "symbol", precision: "0", locale: "fr-FR", dateFormat: "iso", clock: "24", timeZone: "America/Toronto" };
    expect(parseDisplay(JSON.stringify(valid))).toEqual({ ...valid, currency: "USD" });
    expect(parseDisplay('{"currency":"CAD"}').currency).toBe("CAD");
    expect(parseDisplay('{"currency":"USDX"}').currency).toBe("USD");
  });

  it("converts instants with the selected zone and preserves date-only values", () => {
    const instant = "2026-09-01T02:05:00Z";
    const { date, dateTime, time } = createDisplayFormat({ ...defaultDisplay, dateFormat: "iso", clock: "24", timeZone: "America/Toronto" });
    expect(date(instant)).toBe("2026-08-31");
    expect(dateTime(instant)).toMatch(/^2026-08-31 · 22:05 /);
    expect(date("2026-09-01")).toBe("2026-09-01");
    expect(dateTime("2026-09-01")).toBe("2026-09-01");
    expect(time("2026-09-01")).toBe("—");
    expect(time("2026-12-01T02:05:00Z")).toMatch(/^21:05 /);
    expect(time("2026-12-01T05:05:00Z")).toMatch(/^00:05 /);
  });

  it("honours browser or explicit zone, date pattern and 12-hour time", () => {
    const instant = new Date("2026-12-20T08:05:00Z");
    const local = createDisplayFormat(defaultDisplay, "America/Toronto");
    expect(local.dateTime(instant)).toMatch(/^Dec 20, 2026 · 3:05 AM /);
    expect(createDisplayFormat({ ...defaultDisplay, timeZone: "UTC" }, "America/Toronto").time(instant.getTime())).toBe("8:05 AM UTC");
    expect(createDisplayFormat({ ...defaultDisplay, dateFormat: "dmy" }).date(instant)).toBe("20/12/2026");
    expect(createDisplayFormat({ ...defaultDisplay, dateFormat: "mdy" }).date(instant)).toBe("12/20/2026");
    expect(createDisplayFormat({ ...defaultDisplay, dateFormat: "long" }).date(instant)).toBe("20 December 2026");
    expect(local.date("2026-02-31")).toBe("—");
    expect(local.dateTime("invalid")).toBe("—");
    expect(local.time(null)).toBe("—");
  });
});
