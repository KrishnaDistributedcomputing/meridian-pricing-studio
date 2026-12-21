import { describe, expect, it } from "vitest";
import { csvCell, currencyDigits, formatHourly, formatMoney, formatPercent, toCsv } from "./format";

describe("formatMoney", () => {
  it("uses two decimals, and none for yen", () => {
    expect(currencyDigits("USD")).toBe(2);
    expect(currencyDigits("JPY")).toBe(0);
    expect(formatMoney(1234.5, "USD")).toBe("$1,234.50");
    expect(formatMoney(1234.5, "JPY")).toBe("¥1,235");
  });

  it("formats each supported currency with its own symbol", () => {
    expect(formatMoney(10, "EUR")).toBe("€10.00");
    expect(formatMoney(10, "GBP")).toBe("£10.00");
    expect(formatMoney(10, "CAD")).toBe("CA$10.00");
  });

  it("preserves foreign currencies and marks missing prices as unavailable", () => {
    expect(formatMoney(5, "NZD")).toBe("NZ$5.00");
    expect(formatMoney(5, "XYZ")).toContain("XYZ");
    expect(formatMoney(129.67499999999998, "USD")).toBe("$129.68");
    expect(formatMoney(Number.NaN, "USD")).toBe("—");
    expect(formatMoney(Number.POSITIVE_INFINITY, "USD")).toBe("—");
  });

  it("honours explicit digits", () => {
    expect(formatMoney(0.123456, "USD", 4)).toBe("$0.1235");
  });
});

describe("formatPercent", () => {
  it("formats a ratio as a percentage", () => {
    expect(formatPercent(0.1234)).toBe("12.3%");
    expect(formatPercent(-0.05, 0)).toBe("-5%");
    expect(formatPercent(0)).toBe("0.0%");
  });

  it("shows a dash for missing values", () => {
    expect(formatPercent(null)).toBe("—");
    expect(formatPercent(Number.NaN)).toBe("—");
  });
});

describe("formatHourly", () => {
  it("uses four decimals below 1 and three from 1 up", () => {
    expect(formatHourly(0.0961, "USD")).toBe("$0.0961");
    expect(formatHourly(1.5, "USD")).toBe("$1.500");
    expect(formatHourly(null, "USD")).toBe("—");
  });
});

describe("CSV", () => {
  it("quotes commas, quotes and line breaks", () => {
    expect(csvCell("plain")).toBe("plain");
    expect(csvCell(42)).toBe("42");
    expect(csvCell("a,b")).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell("line\nbreak")).toBe('"line\nbreak"');
  });

  it("neutralises spreadsheet formula injection", () => {
    expect(csvCell("=SUM(A1)")).toBe("'=SUM(A1)");
    expect(csvCell("+1")).toBe("'+1");
    expect(csvCell("-1")).toBe("'-1");
    expect(csvCell("@cmd")).toBe("'@cmd");
    expect(csvCell("=HYPERLINK(\"x\",\"y\")")).toBe("\"'=HYPERLINK(\"\"x\"\",\"\"y\"\")\"");
  });

  it("joins rows with CRLF", () => {
    expect(toCsv([["a", 1], ["b,c", 2]])).toBe('a,1\r\n"b,c",2');
  });
});
