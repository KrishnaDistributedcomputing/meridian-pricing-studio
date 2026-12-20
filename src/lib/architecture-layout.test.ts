import { describe, expect, it } from "vitest";
import { CARD, connector, dropPosition, fits, gridPoint, nextPosition, PAD, routedConnector, type Point } from "./architecture-layout";

describe("architecture canvas", () => {
  it("fills free slots without hiding manually positioned nodes", () => {
    const nodes = [{ x: 125, y: 50 }, gridPoint(2, 3)];
    const point = nextPosition(nodes);
    expect(point).toEqual(gridPoint(3, 3));
    expect(fits(point, nodes)).toBe(true);
    expect(nextPosition([gridPoint(0, 1)], 1)).toEqual(gridPoint(1, 1));
  });

  it("preserves the grab offset at different zoom levels", () => {
    for (const scale of [.5, 1, 1.5]) {
      const pointer = { x: 180 * scale, y: 145 * scale };
      expect(dropPosition(pointer, { x: 80, y: 45 }, scale, 900, 640)).toEqual({ x: 100, y: 100 });
    }
  });

  it("keeps the full card inside the drawing area", () => {
    const point = dropPosition({ x: -15, y: 650 }, { x: 0, y: 0 }, 1, 850, 500);
    expect(point).toEqual({ x: PAD, y: 500 - CARD.height - PAD });
  });

  it("draws distinct paths in both directions on both axes", () => {
    const a = gridPoint(0, 2);
    for (const b of [gridPoint(1, 2), gridPoint(2, 2)]) {
      const forward = connector(a, b);
      expect(forward).not.toEqual(connector(b, a));
      expect(forward).toMatch(/^M[\d.]+ [\d.]+ C[\d. ]+$/);
    }
  });
});

describe("canvas connector routing", () => {
  function points(path: string): Point[] {
    return [...path.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map(([, x, y]) => ({ x: Number(x), y: Number(y) }));
  }

  it("keeps adjacent links and unobstructed long links unchanged", () => {
    const a = gridPoint(0, 3);
    for (const b of [gridPoint(1, 3), gridPoint(3, 3), gridPoint(5, 3)]) {
      expect(routedConnector(a, b, [a, b])).toBe(connector(a, b));
    }
  });

  it("routes a mobile column around both middle cards, with opposite lanes and clear arrowheads", () => {
    const boxes = Array.from({length: 4}, (_, i) => gridPoint(i, 1));
    const [vm, , , subnet] = boxes;
    const up = points(routedConnector(subnet, vm, boxes));
    const down = points(routedConnector(vm, subnet, boxes));
    expect(up.slice(1, -1).every(p => p.x > 0 && p.x < vm.x)).toBe(true);
    expect(down.slice(1, -1).every(p => p.x > vm.x + CARD.width && p.x < vm.x + CARD.width + PAD)).toBe(true);
    expect(up.at(-1)!.x).toBe(vm.x - 3);
    expect(down.at(-1)!.x).toBe(subnet.x + CARD.width + 3);
  });

  it("bypasses intervening horizontal cards in the narrowest valid row gap", () => {
    const row = [0, 1, 2].map(i => gridPoint(i, 3));
    const boxes = [...row, ...row.map(p => ({ ...p, y: p.y + CARD.height + 16 }))];
    const path = routedConnector(row[0], row[2], boxes);
    expect(path).toContain(" Q");
    const y = PAD + CARD.height;
    expect(points(path).slice(1, -1).every(p => p.y > y && p.y < y + 16)).toBe(true);
    expect(points(path).at(-1)!.y).toBe(y + 3);
    expect(routedConnector(row[0], row[2], boxes.reverse())).toBe(path);
  });

  it("turns through clear gaps in a filled grid", () => {
    const boxes = Array.from({length: 16}, (_, i) => gridPoint(i, 4));
    const path = points(routedConnector(boxes[0], boxes[15], boxes));
    expect(path.length).toBeGreaterThan(4);
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i];
      for (const box of boxes) {
        expect(Math.max(a.x,b.x) <= box.x || Math.min(a.x,b.x) >= box.x + CARD.width ||
          Math.max(a.y,b.y) <= box.y || Math.min(a.y,b.y) >= box.y + CARD.height).toBe(true);
      }
    }
  });
});
