import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { workloads } from "@/lib/architecture/workloads";
import { DesignMap } from "./design-map";
import { branchPath, FlowArrow } from "./flow-motion";
import { LandingDiagram } from "./landing-diagram";

const parent = { offsetLeft: 10, offsetTop: 20, offsetWidth: 100, offsetHeight: 60 };
const child = { offsetLeft: 180, offsetTop: 110, offsetWidth: 100, offsetHeight: 70 };

describe("directional architecture arrows", () => {
  it("reverses the full desktop curve and its tangent without moving either card", () => {
    expect(branchPath(parent, child, 1, 3)).toBe("M113 50 C145 50 145 145 177 145");
    expect(branchPath(parent, child, 1, 3, true)).toBe("M177 145 C145 145 145 50 113 50");
  });

  it("points up into the parent for a reversed stacked branch and right for an outbound branch", () => {
    const stacked = { ...child, offsetLeft: 49 };
    expect(branchPath(parent, stacked, 0, 3)).toBe("M33 83 V140 Q33 145 38 145 H46");
    expect(branchPath(parent, stacked, 0, 3, true)).toBe("M46 145 H38 Q33 145 33 140 V83");
    expect(branchPath(parent, stacked, 2, 3, true)).toMatch(/ 15 140 V83$/);
  });

  it("uses one path for motion and a tip aligned with its final tangent", () => {
    const props = { d: "M135 12L40 12", index: 1, color: "#216486", playing: true };
    const html = renderToStaticMarkup(createElement("svg", {}, createElement(FlowArrow, props),
      createElement(FlowArrow, { ...props, d: "M40 12L135 12", playing: false })));
    const ids = [...html.matchAll(/<marker id="([^"]+)"/g)].map(m => m[1]);
    expect(new Set(ids).size).toBe(2);
    expect(html.match(/orient="auto"/g)).toHaveLength(2);
    expect(html.match(/refX="10" refY="5"/g)).toHaveLength(2);
    for (const id of ids) expect(html).toContain('marker-end="url(#' + id + ')"');
    expect(html.split(props.d)).toHaveLength(3);
    expect(html.match(/visibility="hidden"/g)).toHaveLength(1);
    const plain = renderToStaticMarkup(createElement(FlowArrow, { ...props, showDot: false }));
    expect(plain).toContain("marker-end");
    expect(plain).not.toContain("data-flow-dot");
  });

  it("exposes the true source of a reversed dependency to screen readers", () => {
    const html = renderToStaticMarkup(createElement(DesignMap, {
      nodes: [
        { label: "Central logs", icon: "monitor", parent: -1, monthly: 10 },
        { label: "Firewall", icon: "network", parent: 0, reverse: true, monthly: 100 },
      ], selected: null, onSelect: () => {}, currency: "USD",
    }));
    expect(html).toContain("Linked to Central logs");
    expect(html).not.toContain("Linked from Central logs");
  });

  it("marks all serverless routes even when motion is paused", () => {
    const { title, nodes } = workloads["serverless-api"];
    const html = renderToStaticMarkup(createElement(LandingDiagram, { title, nodes, order: [] }));
    expect(html.match(/marker-end=/g)).toHaveLength(5);
    expect(html.match(/data-flow-dot/g)).toHaveLength(5);
    expect(html).toContain('data-flow-from="0" data-flow-to="1"');
    for (const i of [2, 3, 4, 5]) expect(html).toContain('data-flow-from="1" data-flow-to="' + i + '"');
  });
});
