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
  expect(hops(createElement(AvdDiagram,{internal,external,regionName:"Canada Central",monthly:null}))).toEqual([...expected,...expected]);
  expect(hops(createElement(AvdPreview))).toEqual(expected);
  expect(hops(createElement(AvdTopology,{regionName:"Canada Central"}))).toEqual([
    "client→entra", "client→gateway", "gateway→broker", "staff→gateway", "commercial→gateway",
    "staff→staffFiles", "commercial→customerFiles",
  ]);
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
