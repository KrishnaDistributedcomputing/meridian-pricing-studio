export type Point = { x: number; y: number };
export const CARD = { width: 236, height: 150 };
export const GAP = 48;
export const PAD = 18;

export function gridPoint(index: number, columns: number): Point {
  return {
    x: PAD + (index % columns) * (CARD.width + GAP),
    y: PAD + Math.floor(index / columns) * (CARD.height + GAP),
  };
}

export function fits(point: Point, nodes: Point[]) {
  return nodes.every((node) => Math.abs(point.x - node.x) >= CARD.width + 16 || Math.abs(point.y - node.y) >= CARD.height + 16);
}

/** A free slot for a click, a duplicate, or a drop on top of an existing node. */
export function nextPosition(nodes: Point[], columns = 3): Point {
  let index = 0;
  while (!fits(gridPoint(index, columns), nodes)) index++;
  return gridPoint(index, columns);
}

/** Convert pointer coordinates in the viewport to unscaled canvas coordinates. */
export function dropPosition(pointer: Point, offset: Point, scale: number, width: number, height: number): Point {
  function clamp(value: number, limit: number) {
    return Math.max(PAD, Math.min(Math.round(value / scale), Math.floor(limit / scale) - PAD));
  }
  return {
    x: clamp(pointer.x - offset.x * scale, width - CARD.width * scale),
    y: clamp(pointer.y - offset.y * scale, height - CARD.height * scale),
  };
}

/** Keep arrowheads clear of the target card. Opposite directions use separate lanes. */
export function connector(from: Point, to: Point): string {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const horizontal = Math.abs(dx) >= CARD.width && Math.abs(dx) * CARD.height >= Math.abs(dy) * CARD.width;
  const sign = Math.sign(horizontal ? dx : dy);
  const half = horizontal ? CARD.width / 2 : CARD.height / 2;
  const x = CARD.width / 2 + (horizontal ? 0 : sign * 10);
  const y = CARD.height / 2 + (horizontal ? sign * 10 : 0);
  const a = from.x + x + (horizontal ? half * sign : 0);
  const b = from.y + y + (horizontal ? 0 : half * sign);
  const c = to.x + x - (horizontal ? (half + 3) * sign : 0);
  const d = to.y + y - (horizontal ? 0 : (half + 3) * sign);
  const mid = horizontal ? (a + c) / 2 : (b + d) / 2;
  return horizontal
    ? `M${a} ${b} C${mid} ${b} ${mid} ${d} ${c} ${d}`
    : `M${a} ${b} C${a} ${mid} ${c} ${mid} ${c} ${d}`;
}
