import { describe, expect, it } from "vitest";
import { CARD, connector, dropPosition, fits, gridPoint, nextPosition, PAD } from "./architecture-layout";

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
