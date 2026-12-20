import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DesignMap } from "./design-map";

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
    expect(components[2]).toContain("CAD 0.00");
    expect(components[3]).toContain("Needs price");
    expect(components[3]).toContain('aria-pressed="true"');
    expect(markup).toContain("Play flow");
  });
});
