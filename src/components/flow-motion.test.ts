import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { gridPoint } from "@/lib/architecture-layout";
import { calculatorLine, newDraft, SERVICES } from "@/lib/calculator-builder";
import { sampleEdges, sampleNodes } from "@/lib/calculator/blueprint";
import { paths } from "@/lib/calculator/hub";
import { Architecture } from "./calculator/architecture";
import { HubScene } from "./calculator/hub-scene";
import { Topology } from "./calculator/topology";

const dots = (html: string) => html.match(/<circle [^>]*data-flow-dot[^>]*>/g) ?? [];
const directed = (html: string) => [...html.matchAll(/data-flow-from="([^"]+)" data-flow-to="([^"]+)"/g)].map(m => m[1] + ">" + m[2]);
const noop = () => {};

describe("architecture motion", () => {
  it("draws only real canvas links, keeps opposite lanes separate and identifies telemetry", () => {
    const nodes = ["app", "monitor"].map((id, index) => {
      const draft = newDraft(SERVICES.find(service => service.id === id)!, "canadacentral");
      return { id, ...gridPoint(index, 2), draft, line: calculatorLine(draft), price: "Unpriced" };
    });
    const draw = (edges: typeof sampleEdges) => renderToStaticMarkup(createElement(Architecture, {
      nodes, edges, networks:[], onFile:noop, onNetwork:noop, onAdd: noop, onEdit: noop, onDuplicate: noop, onRemove: noop, onMove: noop, onEdges: noop,
    }));
    const empty = draw([]);
    expect(empty).not.toContain("Play flow");
    expect(dots(empty)).toHaveLength(0);
    const html = draw([{ from: "app", to: "monitor" }, { from: "monitor", to: "app" }]);
    expect(dots(html)).toHaveLength(2);
    expect(directed(html)).toEqual(["app>monitor", "monitor>app"]);
    expect(html).toContain('orient="auto"');
    expect(html).toContain('stroke-dasharray="5 4"');
    const curves = [...html.matchAll(/<path d="(M[^"]+)" marker-end/g)].map(match => match[1]);
    expect(new Set(curves).size).toBe(2);
    curves.forEach((curve, index) => expect(dots(html)[index]).toContain(curve));
  });

  it("starts still before hydration and keeps one dot per valid 3D hop", () => {
    const html = renderToStaticMarkup(createElement(Topology, {
      nodes: sampleNodes, edges: [...sampleEdges, sampleEdges[0], { from: "users", to: "missing" }], currency: "",
    }));
    expect(html).toContain("Play flow");
    expect(dots(html)).toHaveLength(sampleEdges.length);
    for (const dot of dots(html)) expect(dot).toContain("animation-play-state:paused");
  });

  it("keeps arrows and dots on separate, forward-facing 3D lanes even for close nodes", () => {
    const nodes = [{ ...sampleNodes[1], x: 0, y: 0 }, { ...sampleNodes[2], x: 80, y: 0 }];
    const html = renderToStaticMarkup(createElement(Topology, {
      nodes, edges: [{ from: "edge", to: "web" }, { from: "web", to: "edge" }], currency: "",
    }));
    expect(directed(html)).toEqual(["edge>web","web>edge"]);
    const groups = [...html.matchAll(/<g fill="none" data-flow-from="(.*?)"[^>]*>(.*?)<\/g>/g)];
    expect(groups).toHaveLength(2);
    const midpoints = groups.map(([, source, lines]) => {
      const [, d, startX, startY, endX, endY] = lines.match(/d="(M([\d.-]+),([\d.-]+)L([\d.-]+),([\d.-]+))"/)!;
      expect(dots(lines)[0]).toContain(d);
      const dx = Number(endX) - Number(startX), dy = Number(endY) - Number(startY);
      expect(Math.sign(dx)).toBe(source === "edge" ? 1 : -1);
      const angle = Number(lines.match(/rotate\(([\d.-]+)\)/)![1]) * Math.PI / 180;
      expect((dx * Math.cos(angle) + dy * Math.sin(angle)) / Math.hypot(dx,dy)).toBeCloseTo(1, 5);
      return (Number(startY) + Number(endY)) / 2;
    });
    expect(Math.abs(midpoints[0] - midpoints[1])).toBeGreaterThan(10);
  });

  it("isolates hub routes in either direction and keeps the remaining links static", () => {
    const draw = (path: typeof paths[number]["nodes"]) => renderToStaticMarkup(createElement(HubScene, {
      selected: "firewall", onSelect: noop, prices: {}, path,
    }));
    const overview = draw([]);
    expect(directed(overview)).toEqual(["site>vpn", "vpn>firewall", "firewall>vm", "vm>firewall",
      "firewall>sqlPe", "sqlPe>sql", "firewall>blobPe", "blobPe>blob"]);
    expect(dots(overview)).toHaveLength(8);
    for (const { nodes } of paths) {
      const outbound = draw(nodes);
      const reply = draw([...nodes].reverse());
      const hops = nodes.slice(1).map((to,i) => nodes[i]+">"+to);
      expect(directed(outbound)).toEqual(hops);
      expect(directed(reply)).toEqual(hops.reverse().map(hop => hop.split(">").reverse().join(">")));
      expect(dots(outbound)).toHaveLength(nodes.length - 1);
      expect(dots(reply)).toHaveLength(nodes.length - 1);
      const transforms = (html: string) => [...html.matchAll(/<g transform="(translate\([^)]+\) rotate\([^)]+\))" fill="none" opacity="1"/g)].map(m => m[1]);
      expect(transforms(outbound)).toHaveLength(nodes.length - 1);
      expect(transforms(reply)).toHaveLength(nodes.length - 1);
      expect(transforms(reply).every(transform => !transforms(outbound).includes(transform))).toBe(true);
    }
  });
});
