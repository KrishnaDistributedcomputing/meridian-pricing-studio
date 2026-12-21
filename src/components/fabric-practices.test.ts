import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { pilot } from "@/lib/fabric/engine";
import { FabricControls } from "./fabric-controls";
import { FabricDiagram } from "./fabric-diagram";
import { FabricPractices, FabricRegionNote } from "./fabric-practices";

it("numbers the data path through both visits to OneLake and keeps controls separate", () => {
  const diagram = renderToStaticMarkup(createElement(FabricDiagram, {
    sku: "F4", region: "Canada Central", monthly: null, capacity: null, storage: null,
    licenses: null, dr: null, extra: null,
  }));
  const stages = [...diagram.matchAll(/data-stage="([^"]+)">([^<]+)</g)];
  expect(stages).toHaveLength(7);
  expect(Object.fromEntries(stages.map(([,node,label]) => [node,label]))).toEqual({
    sources: "1 · Start", factory: "2", lake: "3 / 5", spark: "4", warehouse: "6", model: "7", bi: "8 · End",
  });
  for (const [,node,label] of stages) expect(diagram).toContain(`data-node="${node}" aria-label="${label} · `);
  const controls = renderToStaticMarkup(createElement(FabricControls, {}));
  expect(controls).toContain("1 · Start · Tenant");
  expect(controls).toContain("4 · End · Data");
});

function regionalReview(region: string) {
  const input = { ...pilot, region, cu: 8192, bcdr: true };
  return [
    renderToStaticMarkup(createElement(FabricRegionNote, {region, cu:input.cu})),
    renderToStaticMarkup(createElement(FabricPractices, {input, valid:true})),
    renderToStaticMarkup(createElement(FabricControls, {region})),
  ];
}

it("aligns the Canada Central notice, network map, audit guidance and replica target", () => {
  const [notice, review, controls] = regionalReview("canadacentral");
  expect(notice).toContain("Workspace monitoring is unavailable");
  expect(notice).toContain("F8192 supply");
  expect(review.match(/data-net-hop=/g)).toHaveLength(6);
  expect(review).toContain("Restricted audit table");
  expect(review).toContain("Scheduled failure email");
  expect(review).not.toContain("Monitoring Eventhouse · KQL");
  expect(review).toContain("Check replication to Canada East");
  expect(controls).toContain("Check monitoring in Canada Central");
});

it("checks tenant monitoring for eligible regions and treats an unpaired rate as comparison only", () => {
  const [notice, review, controls] = regionalReview("malaysiawest");
  expect(notice).toContain("Confirm workspace monitoring");
  expect(review).toContain("Monitoring Eventhouse · KQL");
  expect(review).toContain("Activator or failure email");
  expect(review).not.toContain("Restricted audit table");
  expect(review).toContain("Treat BCDR pricing as a comparison only");
  expect(controls).not.toContain("Check monitoring in Malaysia West");
});
