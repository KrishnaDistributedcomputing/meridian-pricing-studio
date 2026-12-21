import { describe, expect, it } from "vitest";
import { corners, homeView, hubCamera, placeTag, type Box } from "./hub-geometry";

describe("Hub and spoke 3D geometry", () => {
  const floor = { x: 150, z: 80, width: 300, depth: 160, height: 20 };

  it("projects elevation upwards and keeps every corner in the scrollable world", () => {
    for (const yaw of [-160, -45, 60, 180]) {
      const camera = hubCamera([floor], { ...homeView, yaw, zoom: 1.9 }, 360, 380);
      for (const [x,z] of corners(floor,12)) {
        const point = camera.project(x,z,floor.height);
        expect(point.y).toBeLessThan(camera.project(x,z,0).y);
        expect(point.x).toBeGreaterThanOrEqual(0);
        expect(point.x).toBeLessThan(camera.width);
        expect(point.y).toBeGreaterThanOrEqual(0);
        expect(point.y).toBeLessThan(camera.height);
      }
    }
  });

  it("preserves relative distances on the same plane when zooming", () => {
    const width = (zoom: number) => {
      const camera = hubCamera([floor], { ...homeView, zoom }, 960, 520);
      return camera.project(120,50,0).x - camera.project(20,50,0).x;
    };
    expect(width(1.4)).toBeCloseTo(width(1)*1.4);
  });

  it("places labels clear of a nearby site and clamps them to the viewport", () => {
    const viewport = { width: 350, height: 260 };
    const occupied: Box[] = [{ x: 20, y: 20, width: 120, height: 55 }];
    const tag = placeTag([{ x: 56, y: 45 }, { x: 305, y: 145 }], 140, 40, occupied, viewport);
    expect(tag.y).toBeGreaterThan(75);
    expect(tag.x + tag.width).toBeLessThan(350);
  });
});
