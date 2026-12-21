import { describe, expect, it } from "vitest";
import { home, labelPosition, projectScene, trafficSteps, zoneBounds, type Rect } from "./topology";

describe("3D architecture projection", () => {
  const sites = [{ id: "a", x: 0, y: 0 }, { id: "b", x: 300, y: 200 }];

  it("keeps each node's identity and the same projection when the input origin changes", () => {
    const a = projectScene(sites, 960, 420, home);
    const b = projectScene(sites.map((p) => ({ ...p, x: p.x + 510, y: p.y + 80 })), 960, 420, home);
    expect(a.nodes).toEqual(b.nodes);
    expect(a.nodes.map((p) => p.id)).toEqual(["a", "b"]);
    expect(a.project([0,0,1]).y).toBeLessThan(a.project([0,0,0]).y);
  });

  it("changes apparent size with distance and reverses depth when orbiting", () => {
    const a = projectScene(sites, 390, 342, { ...home, yaw: 0 });
    const b = projectScene(sites, 390, 342, { ...home, yaw: 180 });
    expect(a.project([0,1,0]).scale).toBeGreaterThan(a.project([0,-1,0]).scale);
    expect(b.project([0,1,0]).scale).toBeLessThan(b.project([0,-1,0]).scale);
    expect(b.depth(0,1)).toBeLessThan(0);
  });

  it("places colliding labels in separate positions within the stage", () => {
    const box: Rect = { x: 40, y: 80, width: 86, height: 80 };
    const place = (labels: Rect[]) => labelPosition(box, { width: 96, height: 27 }, 320, 342, labels, [box]);
    const first = place([]);
    const second = place([first]);
    expect(first.y + first.height).toBeLessThan(second.y);
    expect(first.x).toBeGreaterThan(0);
    expect(second.x + second.width).toBeLessThan(320);
  });
});

describe("architecture traffic and security boundaries", () => {
  it("orders traffic from the chosen client, isolates telemetry and handles cycles safely", () => {
    const nodes = [
      { id: "edge", kind: "network" }, { id: "web", kind: "app" },
      { id: "laptop", kind: "users" }, { id: "logs", kind: "monitor" },
    ];
    const steps = trafficSteps(nodes, [
      { from: "web", to: "logs" }, { from: "web", to: "edge" }, { from: "laptop", to: "edge" },
      { from: "edge", to: "web" }, { from: "edge", to: "web" }, { from: "web", to: "missing" },
    ]);
    expect(steps.map((step) => step.from.id + "/" + step.to.id)).toEqual(["laptop/edge", "edge/web", "web/edge", "web/logs"]);
    expect(steps.map((step) => step.telemetry)).toEqual([false,false,false,true]);
  });

  it("groups adjacent data services but never draws another zone inside that group", () => {
    const data = [{ x: 0, z: -3, zone: "data" as const }, { x: 0, z: 3, zone: "data" as const }];
    expect(zoneBounds(data)).toHaveLength(1);
    const mixed = zoneBounds([...data, { x: 0, z: 0, zone: "app" }]);
    expect(mixed).toHaveLength(3);
    expect(mixed.filter((box) => box.zone === "data").every((box) => Math.abs(box.z) > box.depth/2)).toBe(true);
  });

  it("leaves imported resources without explicit trust zones individually unassigned", () => {
    const zones = zoneBounds([{ x: 0, z: 0 }, { x: 3, z: 0 }]);
    expect(zones.map((item) => item.zone)).toEqual(["unassigned", "unassigned"]);
  });
});
