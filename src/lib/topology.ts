export type Site = { id: string; x: number; y: number };
export type Point3 = [number, number, number]; // horizontal, ground depth, elevation
export type Pixel = { x: number; y: number };
export type Camera = { yaw: number; pitch: number; zoom: number };
export const home: Camera = { yaw: -22, pitch: 32, zoom: 1 };

export const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(v, max));
export const radians = (d: number) => d * Math.PI / 180;

/** Pinhole camera. Preserve the proportions of the 2D layout, with world Y mapped to depth. */
export function projectScene(sites: Site[], width: number, height: number, camera: Camera) {
  const xs = sites.map((p) => p.x);
  const ys = sites.map((p) => p.y);
  const dx = sites.length ? (Math.max(...xs) + Math.min(...xs)) / 2 : 0;
  const dy = sites.length ? (Math.max(...ys) + Math.min(...ys)) / 2 : 0;
  const yaw = radians(camera.yaw);
  const pitch = radians(camera.pitch);
  const [s, c, sp, cp] = [Math.sin(yaw), Math.cos(yaw), Math.sin(pitch), Math.cos(pitch)];
  const nodes = sites.map((p) => ({ id: p.id, x: (p.x - dx) / 86, z: (p.y - dy) / 86 }));
  const a = Math.max(0, ...nodes.map((p) => Math.abs(p.x))) + 1.25;
  const b = Math.max(0, ...nodes.map((p) => Math.abs(p.z))) + 1.25;
  const distance = Math.max(14, Math.hypot(a, b) * 3);
  const depth = (x: number, z: number) => x * s + z * c;
  function raw([x, z, h]: Point3) {
    const d = depth(x, z);
    const magnification = distance / (distance - d * cp - h * sp);
    return { x: (x * c - z * s) * magnification, y: (d * sp - h * cp) * magnification, magnification };
  }
  // Fit the occupied corners, not unoccupied extremes of a sparse floor.
  const bounds = nodes.flatMap(({ x, z }) => [-.98, .98].flatMap((u) =>
    [-.98, .98].flatMap((v) => [raw([x + u, z + v, 0]), raw([x + u, z + v, 1.93])])));
  const xx = bounds.map((p) => p.x), yy = bounds.map((p) => p.y);
  const left = Math.min(0, ...xx), right = Math.max(0, ...xx);
  const top = Math.min(0, ...yy), bottom = Math.max(0, ...yy);
  const floor = [-a, a].flatMap((x) => [-b, b].map((z) => raw([x, z, -.18])));
  const front = Math.max(bottom, ...floor.map((p) => p.y));
  const extent = Math.max(...floor.map((p) => Math.abs(p.x - (left + right) / 2)));
  const fit = Math.min((width - 32) / (right - left || 1), (height - 84) / (bottom - top || 1),
    (height - 52) / (front - top || 1), (width - 8) / (2 * extent), 103);
  const center = Math.min(height / 2 + 7, height - 5 - fit * (front - (top + bottom) / 2));
  const scale = fit * camera.zoom;
  function project(p: Point3) {
    const q = raw(p);
    return {
      x: width / 2 + scale * (q.x - (left + right) / 2),
      y: center + scale * (q.y - (top + bottom) / 2),
      scale: q.magnification * scale,
    };
  }
  return { project, depth, a, b, scale, nodes };
}

export type Rect = Pixel & { width: number; height: number };
function overlap(a: Rect, b: Rect) {
  return Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) *
    Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
}

/** Place the label nearest its model without covering a nearer label or another model. */
export function labelPosition(model: Rect, size: { width: number; height: number }, width: number, height: number, labels: Rect[], models: Rect[]) {
  const midX = model.x + (model.width - size.width) / 2;
  const midY = model.y + (model.height - size.height) / 2;
  const candidates = [
    { x: midX, y: model.y - size.height - 7 }, { x: midX, y: model.y + model.height + 7 },
    { x: model.x + model.width + 8, y: midY }, { x: model.x - size.width - 8, y: midY },
  ];
  for (let row = 1; row <= 3; row++) {
    for (const dy of [row, -row]) candidates.push({ x: midX, y: midY + dy * (size.height + 5) });
  }
  let best = Infinity, result: Rect | undefined;
  for (const pos of candidates) {
    const rect = { ...size, x: clamp(pos.x, 5, width - size.width - 5), y: clamp(pos.y, 5, height - size.height - 5) };
    const padded = { x: rect.x - 3, y: rect.y - 3, width: size.width + 6, height: size.height + 6 };
    const crowding = labels.reduce((cost, prior) => cost + overlap(prior, padded), 0);
    const overlapArea = models.reduce((cost, other) => cost + overlap(other, rect), 0);
    const score = crowding * 100 + overlapArea + .05 * Math.hypot(rect.x - midX, rect.y - midY);
    if (score < best) { best = score; result = rect; }
  }
  return result!;
}

export type Zone = "external" | "edge" | "app" | "data" | "ops" | "unassigned";
export const zoneLabels: Record<Zone, string> = {
  external: "External", edge: "Edge", app: "Application", data: "Data", ops: "Operations", unassigned: "Unassigned",
};

type Endpoint = { id: string; kind: string; zone?: Zone };
type Link = { from: string; to: string };

/** Order the links from an explicit source, including disconnected components and cycles once. */
export function trafficSteps<T extends Endpoint>(nodes: T[], edges: Link[]) {
  const byId = new Map(nodes.map((item) => [item.id, item]));
  const outgoing = new Map<string,T[]>();
  const incoming = new Set<string>();
  for (const { from, to } of edges) {
    const node = byId.get(to);
    if (from === to || !node || !byId.has(from)) continue;
    const list = outgoing.get(from) ?? [];
    if (!list.includes(node)) list.push(node);
    outgoing.set(from, list);
    incoming.add(to);
  }
  const result: { from: T; to: T; telemetry: boolean }[] = [];
  const visited = new Set<string>();
  const queue = [...nodes.filter((n) => n.kind === "users"), ...nodes.filter((n) => !incoming.has(n.id))];
  function walk() {
    for (const from of queue) {
      if (visited.has(from.id)) continue;
      visited.add(from.id);
      for (const to of outgoing.get(from.id) ?? []) {
        result.push({ from, to, telemetry: to.kind === "monitor" });
        queue.push(to);
      }
    }
    queue.length = 0;
  }
  walk();
  queue.push(...nodes);
  walk();
  return result.sort((a,b) => Number(a.telemetry) - Number(b.telemetry));
}

/** Group same-zone sites only if the resulting rectangle excludes every other logical boundary. */
export function zoneBounds(sites: { x: number; z: number; zone?: Zone }[]) {
  function bounds(group: typeof sites, zone: Zone) {
    const xs = group.map((n) => n.x), zs = group.map((n) => n.z);
    const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...zs), bottom = Math.max(...zs);
    return {
      zone, x: (left + right) / 2, z: (top + bottom) / 2,
      width: right - left + 2.16, depth: bottom - top + 2.16,
    };
  }
  const zones = [...new Set(sites.map((n) => n.zone ?? "unassigned"))];
  const groups = zones.map((zone) => sites.filter((n) => (n.zone ?? "unassigned") === zone));
  const boxes = groups.map((group, i) => bounds(group, zones[i]));
  return boxes.flatMap((box,i) => {
    const overlaps = boxes.some((other,j) => j !== i && Math.abs(box.x - other.x) * 2 < box.width + other.width
      && Math.abs(box.z - other.z) * 2 < box.depth + other.depth);
    if (overlaps || box.zone === "unassigned") return groups[i].map((n) => bounds([n], box.zone));
    return [box];
  });
}
