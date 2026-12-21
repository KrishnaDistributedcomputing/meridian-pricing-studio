import { expect, it } from "vitest";
import { sampleEdges, sampleNodes, withSource } from "./blueprint";
import { trafficSteps } from "../topology";

it("traces the example from the external source through the edge and distinguishes telemetry", () => {
  const steps = trafficSteps(sampleNodes, sampleEdges);
  expect(steps.map(({ from, to }) => [from.id, to.id])).toEqual([
    ["users", "edge"], ["edge", "web"], ["web", "sql"], ["web", "blob"], ["web", "logs"],
  ]);
  expect(steps.map((step) => step.telemetry)).toEqual([false, false, false, false, true]);
  expect(sampleNodes.map((node) => node.zone)).toEqual(["external", "edge", "app", "data", "data", "ops"]);
});

it("uses only the selected entry point and leaves the priced resources and edges alone", () => {
  const nodes = [{ id: "a", x: 40, y: 13 }, { id: "b", x: 340, y: 210, origin: "office" as const }];
  const edges = [{ from: "b", to: "a" }];
  const scene = withSource(nodes, edges);
  expect(scene.nodes[0]).toMatchObject({ kind: "users", zone: "external", name: "On-premises client", y: 210, price: "" });
  expect(scene.edges[0]).toEqual({ from: "users", to: "b" });
  expect(nodes).toHaveLength(2);
  expect(edges).toHaveLength(1);
  expect(withSource(nodes.slice(0, 1), [])).toEqual({ nodes: nodes.slice(0, 1), edges: [] });
});
