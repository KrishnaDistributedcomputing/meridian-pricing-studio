export type XY = { x: number; y: number };
export type Surface = { x: number; z: number; width: number; depth: number; height: number };
export type View = { yaw: number; pitch: number; zoom: number };
export type Box = XY & { width: number; height: number };

export const homeView: View = { yaw: -13, pitch: 43, zoom: 1 };
export const bound = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

/** Ground-plane corners of a clipped rectangle. Elevation is applied by the camera. */
export function corners({ x, z, width, depth }: Surface, cut: number) {
  const l = x - width/2, r = x + width/2, f = z + depth/2, b = z - depth/2;
  return [[l+cut,b],[r-cut,b],[r,b+cut],[r,f-cut],[r-cut,f],[l+cut,f],[l,f-cut],[l,b+cut]];
}

/** Orthographic orbit. Uniform scale preserves the engineering drawing's relative distances. */
export function hubCamera(items: Surface[], view: View, width: number, height: number) {
  const yaw = view.yaw * Math.PI / 180;
  const pitch = view.pitch * Math.PI / 180;
  const [s,c,up,front] = [Math.sin(yaw), Math.cos(yaw), Math.sin(pitch), Math.cos(pitch)];
  const depth = (x: number, z: number) => x * s + z * c;
  const raw = (x: number, z: number, h: number) => ({ x: x*c - z*s, y: depth(x,z)*up - h*front });
  const limits = items.flatMap((item) => corners(item,10).flatMap(([x,z]) => [raw(x,z,item.height),raw(x,z,0)]));
  const xs = limits.map((p) => p.x), ys = limits.map((p) => p.y);
  const left = Math.min(...xs), top = Math.min(...ys);
  const w = Math.max(...xs)-left, h = Math.max(...ys)-top;
  const scale = Math.max(.68,Math.min((width-56)/w,(height-44)/h)) * view.zoom;
  const sceneWidth = Math.max(width,Math.ceil(w*scale+56));
  const sceneHeight = Math.max(height,Math.ceil(h*scale+44));
  const project = (x: number, z: number, elevation: number): XY => {
    const point = raw(x,z,elevation);
    return { x: sceneWidth/2 + (point.x-left-w/2)*scale, y: sceneHeight/2 + (point.y-top-h/2)*scale };
  };
  return { depth, project, scale, width: sceneWidth, height: sceneHeight };
}

function overlap(a: Box,b: Box) {
  const x = Math.min(a.x+a.width, b.x+b.width) - Math.max(a.x,b.x);
  const y = Math.min(a.y+a.height,b.y+b.height) - Math.max(a.y,b.y);
  return Math.max(0,x+5)*Math.max(0,y+5);
}

/** Reserve fixed-size screen labels independently from world zoom. Prefer the nearest open edge. */
export function placeTag(candidates: XY[], width: number, height: number, taken: Box[], viewport: { width: number; height: number }) {
  let best = Infinity, chosen: Box | undefined;
  for (const offset of [0,1,-1,2,-2,3,-3]) {
    for (const [i,anchor] of candidates.entries()) {
      const box = {
        x: bound(anchor.x - width/2, 4, viewport.width-width-4),
        y: bound(anchor.y + offset*(height+5) - height/2, 4, viewport.height-height-4),
        width, height,
      };
      const cost = i + Math.abs(offset)*8 + taken.reduce((score,other) => score + overlap(box,other),0);
      if (cost < best) {
        best = cost;
        chosen = box;
        if (!cost) return box;
      }
    }
  }
  return chosen!;
}
