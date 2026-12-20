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

function anchors(from: Point, to: Point) {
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
  return { a, b, c, d, horizontal, sign };
}

/** Keep arrowheads clear of the target card. Opposite directions use separate lanes. */
export function connector(from: Point, to: Point): string {
  const { a, b, c, d, horizontal } = anchors(from, to);
  const mid = horizontal ? (a + c) / 2 : (b + d) / 2;
  return horizontal
    ? `M${a} ${b} C${mid} ${b} ${mid} ${d} ${c} ${d}`
    : `M${a} ${b} C${a} ${mid} ${c} ${mid} ${c} ${d}`;
}

/** Round orthogonal bends without overshooting a short segment or changing arrow direction. */
function rounded(points: Point[]) {
  const near = (p: number, q: number) => p + Math.sign(q - p) * Math.min(4, Math.abs(q - p) / 2);
  let path = `M${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length - 1; i++) {
    const { x, y } = points[i], prev = points[i - 1], next = points[i + 1];
    path += ` L${near(x, prev.x)} ${near(y, prev.y)} Q${x} ${y} ${near(x, next.x)} ${near(y, next.y)}`;
  }
  const end = points[points.length - 1];
  return path + ` L${end.x} ${end.y}`;
}

/** Prefer the original curve. For longer links, use the gaps between and around cards. */
export function routedConnector(from: Point, to: Point, boxes: Point[]): string {
  const { a, b, c, d, horizontal, sign } = anchors(from, to);
  const blocked = (p: Point, q: Point) => {
    const left = Math.min(p.x, q.x), right = Math.max(p.x, q.x);
    const top = Math.min(p.y, q.y), bottom = Math.max(p.y, q.y);
    return boxes.some(box => box.x < right + 2 && box.x + CARD.width > left - 2 &&
      box.y < bottom + 2 && box.y + CARD.height > top - 2 &&
      !(box.x === from.x && box.y === from.y || box.x === to.x && box.y === to.y));
  };
  if (!sign || !blocked({ x: a, y: b }, { x: c, y: d })) return connector(from, to);

  // Work left-to-right or right-to-left, swapping axes for a vertical stack.
  const swap = (p: Point) => horizontal ? p : { x: p.y, y: p.x };
  const start = swap(from), end = swap(to);
  const w = horizontal ? CARD.width : CARD.height, h = horizontal ? CARD.height : CARD.width;
  const x1 = start.x + w / 2 + sign * 10, x2 = end.x + w / 2 + sign * 10;
  const clear = (path: Point[]) => path.every((p, i) => !i || !blocked(path[i - 1], p));
  // A 13px lane fits even in the minimum 16px gap and leaves room for the marker.
  for (const side of [sign, -sign]) {
    const y1 = start.y + (side > 0 ? h : 0), y2 = end.y + (side > 0 ? h : 0);
    const local = side > 0 ? Math.max(y1, y2) : Math.min(y1, y2);
    const outer = boxes.reduce((n, box) => side > 0 ? Math.max(n, swap(box).y + h) : Math.min(n, swap(box).y), local);
    for (const edge of [local, outer]) {
      const y = edge + side * 13;
      const path = [{ x: x1, y: y1 }, { x: x1, y }, { x: x2, y }, { x: x2, y: y2 + side * 3 }].map(swap);
      if (clear(path)) return rounded(path);
    }
  }
  // Diagonal links in dense grids can turn from a row gap into a column gap.
  for (const side of [sign, -sign]) {
    const y1 = start.y + (side > 0 ? h : 0), y = y1 + side * 13;
    const x2 = end.x + (sign > 0 ? 0 : w), x = x2 - sign * 13;
    const y2 = end.y + h / 2 + sign * 10;
    const path = [{ x: x1, y: y1 }, { x: x1, y }, { x, y }, { x, y: y2 }, { x: x2 - sign * 3, y: y2 }].map(swap);
    if (clear(path)) return rounded(path);
  }
  return connector(from, to);
}
