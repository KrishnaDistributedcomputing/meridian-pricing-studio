import type { Connection, Service, Topology } from "./meridian-topologies";

type Point = [number, number];

// Each key lists the caller's position for successive stops, with source at 0.
// Keep the order of the transaction, even when a service calls several peers.
const layouts: Record<string, { wide: Point[]; narrow: Point[] }> = {
  "01": {
    wide: [[120, 200], [400, 200], [680, 200]],
    narrow: [[100, 90], [300, 90], [200, 270]],
  },
  "012": {
    wide: [[100, 200], [300, 200], [500, 200], [700, 200]],
    narrow: [[100, 90], [300, 90], [300, 270], [100, 270]],
  },
  "0123": {
    wide: [[120, 92], [400, 92], [680, 92], [560, 308], [240, 308]],
    narrow: [[100, 90], [300, 90], [300, 270], [100, 270], [200, 450]],
  },
  "01234": {
    wide: [[120, 92], [400, 92], [680, 92], [680, 308], [400, 308], [120, 308]],
    narrow: [[100, 90], [300, 90], [300, 270], [100, 270], [100, 450], [300, 450]],
  },
  // The original client makes both requests (file services and data export).
  "00": {
    wide: [[200, 200], [600, 92], [600, 308]],
    narrow: [[200, 90], [100, 270], [300, 270]],
  },
  // One app coordinates both operations, such as retrieval and inference.
  "011": {
    wide: [[120, 200], [400, 200], [680, 92], [680, 308]],
    narrow: [[200, 90], [200, 270], [100, 450], [300, 450]],
  },
  // Private DNS resolution and the subsequent client connection are separate.
  "0103": {
    wide: [[120, 200], [400, 92], [680, 92], [400, 308], [680, 308]],
    narrow: [[200, 90], [100, 270], [100, 450], [300, 270], [300, 450]],
  },
  // A function writes state before it publishes the event.
  "0122": {
    wide: [[100, 200], [300, 200], [500, 200], [700, 92], [700, 308]],
    narrow: [[100, 90], [300, 90], [200, 270], [100, 450], [300, 450]],
  },
  // The document processor initiates extraction, normalization and storage.
  "01222": {
    wide: [[120, 92], [120, 308], [400, 308], [400, 92], [680, 92], [680, 308]],
    narrow: [[300, 90], [100, 90], [100, 270], [300, 270], [300, 450], [100, 450]],
  },
};

// Match the CSS card edges in the SVG coordinate system. Offset diagonal
// branches at the source and leave room for the arrow tip at the destination.
function path([x, y]: Point, [u, v]: Point, compact: boolean) {
  const dx = Math.sign(u - x);
  const dy = Math.sign(v - y);
  if (dy === 0 || (!compact && Math.abs(u - x) >= 200)) {
    const half = compact ? 84 : 82;
    const start = x + dx * half, end = u - dx * (half + 6);
    const port = y + dy * 36, mid = (start + end) / 2;
    return dy === 0 ? `M${start} ${y} H${end}`
      : `M${start} ${port} C${mid} ${port} ${mid} ${v} ${end} ${v}`;
  }
  const half = compact ? 70 : 72;
  const start = y + dy * half, end = v - dy * (half + 6);
  const port = x + dx * 44, mid = (start + end) / 2;
  return dx === 0 ? `M${x} ${start} V${end}`
    : `M${port} ${start} C${port} ${mid} ${u} ${mid} ${u} ${end}`;
}

export function layoutRoute(
  nodes: Omit<Service, "wide" | "narrow">[],
  connections: Omit<Connection, "wide" | "narrow">[],
): Pick<Topology, "nodes" | "connections" | "mobileRows"> {
  const ids = nodes.map(node => node.id);
  const key = nodes.slice(1).map(node => {
    const edge = connections.find(c => c.to === node.id);
    return edge ? ids.indexOf(edge.from) : -1;
  }).join("");
  const layout = layouts[key];
  if (!layout || connections.length !== nodes.length - 1) throw new Error("Unsupported demo route " + key);
  const { wide, narrow } = layout;
  return {
    mobileRows: Math.ceil(Math.max(...narrow.map(([, y]) => y)) / 180),
    nodes: nodes.map((node, i) => ({ ...node, wide: wide[i], narrow: narrow[i] })),
    connections: connections.map(edge => {
      const a = ids.indexOf(edge.from), b = ids.indexOf(edge.to);
      return { ...edge, wide: path(wide[a], wide[b], false), narrow: path(narrow[a], narrow[b], true) };
    }),
  };
}
