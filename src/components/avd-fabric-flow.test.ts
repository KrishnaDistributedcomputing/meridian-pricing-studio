import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { defaults, GUIDE, priceAvd } from "@/lib/avd/model";
import { AvdDiagram, AvdPreview } from "./avd-diagram";
import { AvdTopology } from "./avd-topology";
import { FabricDiagram, FabricPreview } from "./fabric-diagram";
import { FabricControls } from "./fabric-controls";

function hops(component: ReactElement) {
  const html = renderToStaticMarkup(component);
  const pairs = [...html.matchAll(/data-flow-from="([^"]+)" data-flow-to="([^"]+)"/g)];
  const paths = [...html.matchAll(/<path d="([^"]+)" marker-end="url\(#([^)]+)\)"[^>]*>/g)];
  expect(paths).toHaveLength(pairs.length);
  expect(new Set(paths.map(match => match[2])).size).toBe(paths.length);
  for (const [path, d] of paths) {
    if (!path.includes("stroke-dasharray")) expect(html).toContain(`offset-path:path(&quot;${d}&quot;)`);
  }
  return pairs.map(([,from,to]) => from+"→"+to);
}

it("shows AVD reverse connect and each host's profile mount on both layouts and the preview", () => {
  const expected = [
    "internal-users→service", "external-users→service", "internal-hosts→service", "external-hosts→service",
    "internal-hosts→internal-files", "external-hosts→external-files",
  ];
  const { internal, external } = priceAvd(defaults,GUIDE);
  expect(hops(createElement(AvdDiagram,{internal,external,regionName:"Canada Central",monthly:null}))).toEqual([
    "ad→sync", "sync→entra", "entra→policy", "policy→grant", ...expected, ...expected,
  ]);
  expect(hops(createElement(AvdPreview))).toEqual(expected);
  expect(hops(createElement(AvdTopology,{regionName:"Canada Central"}))).toEqual([
    "client→entra", "client→gateway", "gateway→broker", "staff→gateway", "commercial→gateway",
    "staff→staffFiles", "commercial→customerFiles",
  ]);
});

it("separates the on-premises sync boundary from staff application publication", () => {
  const html = renderToStaticMarkup(createElement(AvdTopology, { regionName: "Canada Central" }));
  expect(html).toContain("Identity sync");
  for (const key of ["site", "sync", "entra", "staffGroup", "appGroup", "workspace"]) {
    expect(html.match(new RegExp('data-topology-part="' + key + '"', "g"))).toHaveLength(1);
  }
  for (const label of ["On-premises AD", "Entra Connect Sync", "Microsoft Entra ID", "Azure AD", "Staff access boundary"]) {
    expect(html).toContain(label);
  }
});

it("shows idle AVD host connections without user or FSLogix traffic on both layouts", () => {
  const { internal, external, sum } = priceAvd({ ...defaults, active: 0 }, GUIDE);
  const html = renderToStaticMarkup(createElement(AvdDiagram, { internal, external, monthly: sum("budget"), regionName: "Canada Central" }));
  const arrows = Array.from(html.matchAll(/<g data-flow-from="([^"]+)" data-flow-to="([^"]+)"[^>]*>(.*?)<\/g>/g));
  expect(arrows).toHaveLength(12);
  for (const [, from, to, path] of arrows) {
    const idle = from === "external-users" || to === "external-files";
    expect(path.includes("data-flow-dot")).toBe(!idle);
  }
});

it("keeps separate Fabric read and write paths and points governance at the governed resources", () => {
  const board = createElement(FabricDiagram,{sku:"F4",region:"Canada Central",monthly:null,
    capacity:null,storage:null,licenses:null,dr:null,extra:null});
  expect(hops(board)).toEqual([
    "capacity→factory", "capacity→model", "governance→warehouse", "governance→model",
    "sources→factory", "factory→lake", "lake→spark", "spark→lake", "lake→warehouse", "warehouse→model", "model→bi",
  ]);
  expect(hops(createElement(FabricPreview))).toEqual(["factory→lake", "lake→spark", "spark→lake", "lake→warehouse", "warehouse→bi"]);
  expect(hops(createElement(FabricControls,{}))).toEqual(["0→1", "1→2", "2→3"]);
});
