import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DesignMap } from "./design-map";
import { ArchitectureCatalog } from "./architecture-catalog";

describe("architecture component map", () => {
  it("keeps each branch together without reassigning the selected cost index", () => {
    const markup = renderToStaticMarkup(createElement(DesignMap, {
      nodes: [
        { label: "Gateway", icon: "network", parent: -1, monthly: 100 },
        { label: "Application", icon: "app", parent: 0, monthly: 120 },
        { label: "Monitoring", icon: "monitor", parent: 0, monthly: null },
        { label: "Database", icon: "sql", parent: 1, monthly: 0 },
      ],
      selected: 2, onSelect: () => {}, currency: "CAD",
    }));
    const components = markup.split('data-component="').slice(1);
    expect(components.map(part => part[0])).toEqual(["0", "1", "3", "2"]);
    expect(components[2]).toContain("Linked from Application");
    expect(components[2]).toContain("No charge modeled");
    expect(markup).not.toContain("CAD 0.00");
    expect(components[3]).toContain("Needs price");
    expect(components[3]).toContain('aria-pressed="true"');
    expect(markup).toContain("Play flow");
  });

  it("shows a low usage charge and an explicitly unused service separately", () => {
    const markup = renderToStaticMarkup(createElement(DesignMap, {
      nodes: [
        { label: "Calls", icon: "network", parent: -1, monthly: .0001205 },
        { label: "Logs", icon: "monitor", parent: 0, monthly: 0, zeroLabel: "No usage" },
      ],
      selected: null, onSelect: () => {}, currency: "USD",
    }));
    expect(markup).toContain("USD 0.0001205");
    expect(markup).toContain("No usage");
    expect(markup).not.toMatch(/USD 0\.00</);
  });

  it("keeps unassigned, missing, zero and signed workbook amounts distinct", () => {
    const markup = renderToStaticMarkup(createElement(ArchitectureCatalog, {
      workbook: {
        name: "Imported usage", currency: "CAD",
        lines: [null, 0, -.005, .004].map((monthly, i) => ({
          detail: "", id: String(i), name: "Line " + i, monthly,
        })),
      },
    }));
    expect(markup).toContain("No lines assigned");
    const cells = markup.split('aria-label="Tagged costs"')[1];
    expect(cells).toContain("Needs price");
    expect(cells).toContain("No charge modeled");
    expect(cells).toContain("CAD -0.005");
    expect(cells).toContain("CAD 0.004");
  });
});
