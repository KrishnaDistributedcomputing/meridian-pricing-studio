"use client";

import { useId, useRef, useState, useEffect, type PointerEvent, type ReactNode } from "react";
import { clamp, home, labelPosition, projectScene, trafficSteps, zoneBounds, zoneLabels, type Zone, type Camera, type Point3, type Pixel, type Rect } from "../../lib/topology";
import { FlowDot, useFlowMotion } from "../flow-motion";
import s from "./topology.module.css";

type Node3 = { zone?: Zone; id: string; name: string; kind: string; region: string; sku: string; price: string; x: number; y: number };
type Props = {
  nodes: Node3[];
  edges: { from: string; to: string }[];
  currency: string;
  selectedId?: string;
  onSelect?: (id: string) => void;
};
type Scene = ReturnType<typeof projectScene>;
type Site = Scene["nodes"][number];
type Footprint = [number, number][];
const zoneColors: Record<Zone,string> = {
  external: "#e4eaf6", edge: "#ffb46a", app: "#62ccff", data: "#5bf2bf", ops: "#cdabff", unassigned: "#91a6be",
};
const colors: Record<string, string> = {
  users: "#d6e9ff",
  network: "#83deff", app: "#4acaff", vm: "#73aaff", sql: "#b094ff", disk: "#48e8cd",
  blob: "#51e4c1", monitor: "#ffc46f", aks: "#928fff", catalog: "#9bc3ee",
};
const kinds: Record<string, string> = {
  users: "Source",
  network: "Network", app: "App Service", vm: "Virtual Machines", sql: "SQL Database", disk: "Managed Disks",
  blob: "Blob Storage", monitor: "Log Analytics", aks: "Kubernetes", catalog: "Azure service",
};
const xy = (p: Pixel) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`;
function tone(hex: string, factor: number) {
  return "rgb(" + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * factor)).join(",") + ")";
}
function rectangle(x: number, z: number, w: number, d: number, cut = 0): Footprint {
  const l = x - w / 2, r = x + w / 2, f = z + d / 2, b = z - d / 2;
  return cut ? [[l+cut,b],[r-cut,b],[r,b+cut],[r,f-cut],[r-cut,f],[l+cut,f],[l,f-cut],[l,b+cut]]
    : [[l,b],[r,b],[r,f],[l,f]];
}
function ring(x: number, z: number, radius: number, sides = 28): Footprint {
  return Array.from({ length: sides }, (_, i) => {
    const angle = i / sides * Math.PI * 2;
    return [x + radius * Math.cos(angle), z + radius * Math.sin(angle)];
  });
}

/** Extrude a footprint along the world vertical. The projected winding hides the rear faces. */
function solid(project: Scene["project"], base: Footprint, y: number, h: number, color: string, top = color) {
  const lower = base.map(([x, z]) => project([x, z, y]));
  const upper = base.map(([x, z]) => project([x, z, y + h]));
  return <g>
    {base.map(([x,z], i) => {
      const j = (i + 1) % base.length;
      const p = lower[i], q = lower[j], r = upper[j];
      if ((q.x-p.x)*(r.y-p.y) - (q.y-p.y)*(r.x-p.x) <= 0) return null;
      const dx = base[j][0] - x, dz = base[j][1] - z;
      const shade = tone(color, .64 - (.26 * dz + .13 * dx) / Math.hypot(dx, dz));
      return <polygon key={i} points={[p,q,r,upper[i]].map(xy).join(" ")} fill={shade} stroke={shade} strokeWidth={.55} />;
    })}
    <polygon points={upper.map(xy).join(" ")} fill={top} stroke={top} strokeWidth={.5} />
  </g>;
}

function model(site: Site, node: Node3, scene: Scene, selected: boolean, uid: string) {
  const project = ([x,z,y]: Point3) => scene.project([site.x + x, site.z + z, y]);
  const accent = colors[node.kind] ?? colors.catalog;
  const box = (x: number, z: number, y: number, w: number, d: number, h: number, color: string, top = color) =>
    solid(project, rectangle(x,z,w,d), y,h,color,top);
  const cylinder = (x: number, z: number, y: number, r: number, h: number, color: string, top = color, count = 28) =>
    solid(project, ring(x,z,r,count), y,h,color,top);
  function outline(shape: Footprint, y: number, color: string, thickness: number) {
    return <polygon points={shape.map(([x,z]) => xy(project([x,z,y]))).join(" ")} fill="none" stroke={color} strokeWidth={thickness} />;
  }
  function light(x: number, z: number, h: number, r: number, color: string) {
    const p = project([x,z,h]);
    return <circle cx={p.x} cy={p.y} r={r*p.scale} fill={color} />;
  }
  function stripe(points: Point3[], color: string, thickness: number) {
    return <polyline points={points.map((p) => xy(project(p))).join(" ")} stroke={color} strokeWidth={thickness}
      strokeLinecap="round" strokeLinejoin="round" fill="none" />;
  }
  const front = scene.depth(0,1) > 0 ? 1 : -1;
  const shadow = project([0,0,0]);
  const platform = rectangle(0,0,1.72,1.72,.18);
  function structure() {
    switch (node.kind) {
      case "users": {
        const z = -.38*front;
        return <>
          {box(0,0,.28,1.46,1.04,.09,"#83acda","#b4cfed")}
          {[-.17,-.05,.07,.19].map((depth,i) => <g key={i}>
            {box(0,depth*front,.37,1.15,.08,.018,"#31628f")}
          </g>)}
          {box(0,.36*front,.37,.43,.17,.016,"#7898ba")}
          {box(0,z,.37,1.46,.1,1.03,"#5989b2","#d7edff")}
          {box(0,z*.84,.42,1.34,.03,.91,"#18578f")}
          {box(0,z*.78,1.21,1.34,.02,.12,"#b7e7ff")}
          {[-.565,-.47,-.375].map((x) => <g key={x}>{light(x,z*.73,1.265,.022,"#1372ba")}</g>)}
          {light(0,z*.73,.94,.141,"#eaf6ff")}
          {stripe([[-.23,z*.73,.62],[-.17,z*.73,.72],[0,z*.73,.75],[.17,z*.73,.72],[.23,z*.73,.62]],"#eaf6ff",4)}
        </>;
      }
      case "network":
        return <>
          {outline(ring(0,0,.64), .29, accent, 1.5)}
          {outline(ring(0,0,.48), .29, "#4098e6", 1)}
          {[-.23,0,.23].map((x) => <g key={x}>{stripe([[x,0,.29],[x,0,.94]], "#60daff", 1.2)}{light(x,0,.32,.045,"#c6faff")}</g>)}
          <g fill={`url(#${uid}-cloud)`}>
            {[[0,0,1.34,.48],[-.45,.04,1.12,.33],[.41,.02,1.08,.36],[0,.12,1.1,.39]].map(([x,z,y,r],i) => {
              const p = project([x,z,y]);
              return <circle key={i} cx={p.x} cy={p.y} r={p.scale * r} />;
            })}
          </g>
        </>;
      case "sql":
        return <>
          {[0,1,2].map((i) => <g key={i}>
            {cylinder(0,0,.28+i*.44,.54,.1,"#cbadff")}
            {cylinder(0,0,.34+i*.44,.6,.37,"#9170e8","#c9bdff")}
            {outline(ring(0,0,.595),.71+i*.44,"#e3dcff",1)}
            {light(.25,front*.55,.52+i*.44,.036,"#d9fffa")}
          </g>)}
          {cylinder(0,0,1.59,.47,.025,"#9486ee","#8b76dc")}
          {outline(ring(0,0,.46),1.62,"#f4eaff",1)}
          {outline(ring(0,0,.28),1.62,"#b3a7ff",1)}
        </>;
      case "disk":
        return <>
          {[0,1,2].map((i) => <g key={i}>
            {cylinder(0,0,.28+i*.29,.57,.15,"#307e8c")}
            {cylinder(0,0,.35+i*.29,.69,.2,"#5bbcb8","#94f2e3")}
          </g>)}
          {[.26,.39,.53,.57].map((r) => <g key={r}>{outline(ring(0,0,r),1.14,"#319eab",1)}</g>)}
          {cylinder(0,0,1.14,.18,.08,"#29778f","#d7fff9")}
        </>;
      case "blob":
      case "catalog":
        return [-.3,.3].flatMap((x) => [-.3,.3].map((z) => ({ x,z })))
          .sort((a,b) => scene.depth(a.x,a.z) - scene.depth(b.x,b.z))
          .map(({ x,z },i) => <g key={i}>
            {[0,1].map((level) => <g key={level}>
              {box(x,z,.29 + level*.56,.54,.54,.51,level ? accent : "#399fba",level ? "#a1ffeb" : "#74e1ed")}
              {outline(rectangle(x,z,.39,.39),.81 + level*.56,"#43afae",.8)}
            </g>)}
          </g>);
      case "monitor":
        return <>
          {[-.47,0,.47].map((x,i) => <g key={x}>
            {box(x,0,.29,.34,.66,.41+i*.36,["#52b7ed","#41dabb","#ffae4e"][i],["#a1eaff","#a6ffe1","#ffdc90"][i])}
          </g>)}
          {stripe([[-.6,0,.93],[-.12,0,1.29],[.11,0,1.21],[.56,0,1.69]],"#ffdc93",2.5)}
          {light(.56,0,1.69,.065,"#fff4cb")}
        </>;
      case "aks":
        return [...ring(0,0,.52,6),[0,0]].sort((a,b) => scene.depth(a[0],a[1]) - scene.depth(b[0],b[1]))
          .map(([x,z],i) => <g key={i}>{cylinder(x,z,.3,.26,x || z ? .75 : 1.28,"#796dea",x || z ? "#aca9ff" : "#e0eaff",6)}</g>);
      case "app": {
        const z = front * .15;
        return <>
          {box(0,0,.28,1.05,.6,.08,"#4289cb","#aadfff")}
          {box(0,0,.34,.28,.29,.35,"#4688c2","#80d2ff")}
          {box(0,0,.57,1.45,.27,1.02,"#4787c3","#a9e1ff")}
          {box(0,z,.61,1.36,.04,.92,"#143e69")}
          {box(0,z*1.2,1.36,1.36,.035,.17,"#59c9ff")}
          {[-.54,-.42,-.3].map((x) => <g key={x}>{light(x,front*.21,1.444,.028,"#eaffff")}</g>)}
          {stripe([[-.22,z*1.25,1.154],[-.4,z*1.25,.99],[-.22,z*1.25,.83]],"#8ef1ff",2.5)}
          {stripe([[.22,z*1.25,1.154],[.4,z*1.25,.99],[.22,z*1.25,.83]],"#8ef1ff",2.5)}
          {stripe([[.09,z*1.25,1.21],[-.09,z*1.25,.77]],"#fff",2.5)}
        </>;
      }
      default:
        return [-.32,.32].sort((a,b) => scene.depth(a,0)-scene.depth(b,0)).map((x,i) => <g key={i}>
          {box(x,0,.28,.54,.78,1.4,"#4977a4","#aaccee")}
          {[0,1,2,3,4].map((j) => <g key={j}>
            {box(x,.4*front,.38+j*.25,.45,.035,.19,"#15345c")}
            {light(x-.13,front*.423,.47+j*.25,.026,j === 2 ? "#fff492" : "#56ffd2")}
            {stripe([[x-.015,front*.423,.47+j*.25],[x+.14,front*.423,.47+j*.25]],"#7fbafe",1.4)}
          </g>)}
          {[-.2,-.1,0,.1,.2].map((z) => <g key={z}>{stripe([[x-.16,z,1.69],[x+.16,z,1.69]],"#547fa9",1)}</g>)}
        </g>);
    }
  }

  return <>
    <ellipse cx={shadow.x} cy={shadow.y} rx={shadow.scale*1.49} ry={shadow.scale*.78} fill={`url(#${uid}-shadow)`} />
    {selected && outline(rectangle(0,0,1.95,1.95,.22),.02,accent,1.5)}
    {solid(project,platform,0,.13,"#386597","#568dbe")}
    {solid(project,platform,.13,.05,selected ? "#c0faff" : accent)}
    {solid(project,platform,.18,.1,"#336394",selected ? "#285784" : "#1b3c5f")}
    {outline(platform,.28,selected ? "#e9ffff" : accent,selected ? 1.7 : .9)}
    {structure()}
  </>;
}

function Floor({ scene }: { scene: Scene }) {
  const { a,b,project } = scene;
  const grid: ReactNode[] = [];
  const gap = Math.max(.55, Math.max(a,b)/18);
  function line(u: Point3, v: Point3) {
    return <polyline key={grid.length} points={xy(project(u)) + " " + xy(project(v))} stroke="#386288" strokeWidth=".72" />;
  }
  for (let x = 0; x < a; x += gap) for (const i of x ? [1,-1] : [1]) grid.push(line([x*i,-b,0],[x*i,b,0]));
  for (let z = 0; z < b; z += gap) for (const i of z ? [1,-1] : [1]) grid.push(line([-a,z*i,0],[a,z*i,0]));
  const base = rectangle(0,0,a*2,b*2,.25);
  return <>
    {solid(project,base,-.18,.18,"#184366","#102c47")}
    <g opacity=".65">{grid}</g>
    <polygon points={base.map(([x,z]) => xy(project([x,z,0]))).join(" ")} fill="none" stroke="#35618c" />
  </>;
}

function Perimeters({ scene, data }: { scene: Scene; data: Map<string,Node3> }) {
  return zoneBounds(scene.nodes.map((site) => ({ ...site, zone: data.get(site.id)?.zone }))).map((zone,i) => {
    const color = zoneColors[zone.zone];
    const footprint = rectangle(zone.x, zone.z, zone.width, zone.depth,.18);
    const project = (y: number) => footprint.map(([x,z]) => xy(scene.project([x,z,y]))).join(" ");
    return <g key={i} pointerEvents="none">
      <polygon points={project(0)} fill={color} fillOpacity=".13" stroke={color} strokeOpacity=".6" />
      <polygon points={project(.115)} fill="none" stroke={color} strokeDasharray={zone.zone === "unassigned" ? "2 5" : "6 3"} strokeWidth={1.35}/>
    </g>;
  });
}

function LinkPath({ from, to, scene, active, paired, obstacles, telemetry, index, playing }: {
  from: Site; to: Site; scene: Scene; active: boolean; paired: boolean; obstacles: Rect[];
  telemetry: boolean; index: number; playing: boolean;
}) {
  const dx = to.x - from.x, dz = to.z - from.z;
  // Cap trimming so closely placed endpoints never pass one another.
  const inset = Math.min(.32, .82 / Math.max(Math.abs(dx), Math.abs(dz)));
  const start = scene.project([from.x + dx*inset,from.z + dz*inset,.08]);
  const end = scene.project([to.x - dx*inset,to.z - dz*inset,.08]);
  const vx = end.x - start.x, vy = end.y - start.y;
  const length = Math.hypot(vx, vy);
  if (!length) return null;
  // A screen-space normal automatically changes sides when the route reverses,
  // even after the camera orbits past the endpoints.
  const lane = paired ? Math.min(8, scene.scale * .35) : 0;
  const at = (t: number) => ({ x: start.x + t*vx - lane*vy/length, y: start.y + t*vy + lane*vx/length });
  const path = "M" + xy(at(0)) + "L" + xy(at(1));
  const angle = Math.atan2(vy, vx)*180/Math.PI;
  // Keep the chevron visible when another model or a caption covers the midpoint.
  const arrow = [.6, .45, .75, .3, .85, .2].map(at).find(p => !obstacles.some(r =>
    p.x > r.x-6 && p.x < r.x+r.width+6 && p.y > r.y-6 && p.y < r.y+r.height+6)) ?? at(.6);
  const color = telemetry ? "#ffc36e" : "#35e1ff";
  return <g fill="none" data-flow-from={from.id} data-flow-to={to.id} pointerEvents="none">
    <path d={path} stroke={color} strokeWidth={active ? 11 : 7} opacity={active ? .28 : .13} />
    <path d={path} stroke={color} strokeWidth={active ? 3.2 : 2} strokeDasharray={telemetry ? "5 4" : undefined} />
    <FlowDot d={path} index={index} color={telemetry ? "#ff9b31" : "#00c5ee"} playing={playing} radius={active ? 5 : 4}/>
    <path d="M-5 -5L1 0L-5 5" stroke={telemetry ? "#ffcf7e" : "#b9faff"} strokeWidth="2.7" strokeLinecap="round" strokeLinejoin="round"
      transform={`translate(${arrow.x} ${arrow.y}) rotate(${angle.toFixed(6)})`} />
  </g>;
}

const directions: Record<string, [number,number]> = { ArrowLeft: [-12,0], ArrowRight: [12,0], ArrowUp: [0,6], ArrowDown: [0,-6] };

export function Topology({ nodes, edges, currency, selectedId, onSelect }: Props) {
  const uid = useId().replace(/[^a-z0-9]/gi,"");
  const [camera,setCamera] = useState(home);
  const [picked,setPicked] = useState("");
  const [moving,toggleMotion] = useFlowMotion();
  const [hop,setHop] = useState("");
  const [showZones,setShowZones] = useState(true);
  const [size,setSize] = useState({ width: 960, height: 410 });
  const stage = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; initial: Camera; target?: string; moved: boolean } | null>(null);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width,height } = entry.contentRect;
      if (width > 0 && height > 0) setSize({ width,height });
    });
    observer.observe(stage.current!);
    return () => observer.disconnect();
  }, []);

  const { width,height } = size;
  const scene = projectScene(nodes,width,height,camera);
  const data = new Map(nodes.map((n,i) => [n.id,{ ...n, number: i+1 }]));
  const selected = data.get(selectedId ?? picked) ?? data.get(nodes[0]?.id);
  const steps = trafficSteps(nodes,edges);
  const pairs = new Set(steps.map(({ from, to }) => from.id + ":" + to.id));
  const zones = [...new Set(nodes.map((n) => n.zone ?? "unassigned"))];
  const activeStep = steps.find(({ from,to }) => from.id + ":" + to.id === hop && selected?.id === to.id);
  const positions = new Map(scene.nodes.map((n) => [n.id,n]));
  const sites = [...scene.nodes].sort((a,b) => scene.depth(a.x,a.z) - scene.depth(b.x,b.z));
  const projected = sites.map((site) => {
    const node = data.get(site.id)!;
    const h = node.kind === "network" ? 1.82 : node.kind === "disk" ? 1.2 : 1.62;
    const top = scene.project([site.x,site.z,h]);
    const bottom = scene.project([site.x,site.z,0]);
    const r = bottom.scale;
    const rect = { x: bottom.x - r*.85, y: top.y - r*.18, width: r*1.7, height: bottom.y - top.y + r*.7 };
    return { site,node,rect,top,bottom };
  });
  const labels: Rect[] = [];
  const bounds = projected.map(({ rect }) => rect);
  const pins = projected.slice().sort((a,b) => Number(b.node.id === selected?.id) - Number(a.node.id === selected?.id))
    .map(({ node,rect,top,bottom }) => {
      const compact = nodes.length > 10 || (width < 540 && nodes.length > 6);
      const text = width < 540 && !(node.kind === "network" && !node.price) ? kinds[node.kind] ?? node.name : node.name;
      const labelWidth = compact ? 28 : Math.min(width < 540 ? 105 : 168, text.length * (width < 540 ? 6.1 : 7.15) + 41);
      const pin = labelPosition(rect,{ width: labelWidth, height: 27 },width,height,labels,bounds);
      labels.push(pin);
      return { node,pin,compact,text,anchor: pin.y > bottom.y ? bottom : top };
    });

  const obstacles = [...bounds, ...labels];

  function choose(id: string) {
    setHop("");
    setPicked(id);
    onSelect?.(id);
  }
  function rotate(yaw: number, pitch: number) {
    setCamera((old) => ({ ...old, yaw: old.yaw + yaw, pitch: clamp(old.pitch + pitch,16,70) }));
  }
  function zoom(amount: number) {
    setCamera((old) => ({ ...old, zoom: clamp(Math.round((old.zoom + amount)*100)/100,.55,2.2) }));
  }
  function orbit(e: PointerEvent<HTMLDivElement>) {
    const state = drag.current;
    if (!state || state.id !== e.pointerId) return;
    const dx = e.clientX - state.x, dy = e.clientY - state.y;
    if (!state.moved && Math.hypot(dx,dy) < 4) return;
    state.moved = true;
    setCamera({ ...state.initial, yaw: state.initial.yaw - dx*.36, pitch: clamp(state.initial.pitch + dy*.24,16,70) });
  }

  return <section className={s.viewer} aria-label="3D architecture" data-moving={moving}>
    <div className={s.top}>
      <div className={s.title}>
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
          <path d="M12 2L22 7.5V17L12 22L2 17V7.5ZM2 7.5L12 13L22 7.5M12 13V22"/>
        </svg>
        3D architecture <span>{nodes.length} {nodes.length === 1 ? "node" : "nodes"}</span>
      </div>
      <div className={s.controls}>
        {steps.length > 0 && <button type="button" className={s.motion} onClick={toggleMotion}>{moving ? "Pause flow" : "Play flow"}</button>}
        <div className={s.actions}>
        <button type="button" aria-label="Rotate left" title="Rotate left" onClick={() => rotate(-18,0)}>↶</button>
        <button type="button" aria-label="Rotate right" title="Rotate right" onClick={() => rotate(18,0)}>↷</button>
        <button type="button" aria-label="Zoom out" disabled={camera.zoom <= .55} onClick={() => zoom(-.15)}>−</button>
        <span>{Math.round(camera.zoom*100)}%</span>
        <button type="button" aria-label="Zoom in" disabled={camera.zoom >= 2.2} onClick={() => zoom(.15)}>+</button>
        <button type="button" onClick={() => setCamera(home)}>Reset view</button>
        </div>
      </div>
    </div>
    <div ref={stage} className={s.stage} tabIndex={0} role="group" aria-label="Architecture model" aria-describedby={uid+"-tip"}
      onPointerDown={(e) => {
        if (!e.isPrimary || e.button !== 0) return;
        const target = (e.target as Element).closest("[data-node]")?.getAttribute("data-node") ?? undefined;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { id: e.pointerId, initial: camera, x: e.clientX, y: e.clientY, moved:false, target };
      }} onPointerMove={orbit} onPointerUp={(e) => {
        const state = drag.current;
        if (state?.id !== e.pointerId) return;
        if (state.target && !state.moved) choose(state.target);
        drag.current = null;
      }} onPointerCancel={() => { drag.current = null; }}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (directions[e.key]) rotate(...directions[e.key]);
        else if (e.key === "+" || e.key === "=") zoom(.15);
        else if (e.key === "-") zoom(-.15);
        else if (e.key === "Home") setCamera(home);
        else return;
        e.preventDefault();
      }}>
      <svg width="100%" height="100%" viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
        <defs>
          <radialGradient id={uid+"-cloud"} cx="37%" cy="26%" r="73%">
            <stop stopColor="#ffffff"/><stop offset=".56" stopColor="#c2eeff"/><stop offset="1" stopColor="#5da6ea"/>
          </radialGradient>
          <radialGradient id={uid+"-shadow"}>
            <stop stopColor="#000e22" stopOpacity=".76"/><stop offset="1" stopColor="#000e22" stopOpacity="0"/>
          </radialGradient>
        </defs>
        <Floor scene={scene}/>
        {showZones && <Perimeters scene={scene} data={data} />}
        {steps.map((step,index) => {
          const { from,to,telemetry } = step;
          const a = positions.get(from.id), b = positions.get(to.id);
          const active = activeStep ? step === activeStep : [from.id,to.id].includes(selected?.id ?? "");
          return a && b && <LinkPath key={from.id+":"+to.id} from={a} to={b} scene={scene} active={active} telemetry={telemetry}
            paired={pairs.has(to.id+":"+from.id)} obstacles={obstacles} index={index} playing={moving} />;
        })}
        {projected.map(({ node,site }) => <g key={node.id} data-node={node.id} className={s.model}>
          <title>{node.name}</title>
          {model(site,node,scene,node.id === selected?.id,uid)}
        </g>)}
        {pins.map(({ pin,anchor,node }) => <line key={node.id} stroke="#96cced" strokeOpacity=".7" pointerEvents="none"
          x1={anchor.x} y1={anchor.y} x2={pin.x + pin.width/2} y2={pin.y + pin.height/2} />)}
      </svg>
      {pins.map(({ pin,node,compact,text }) => <button type="button" key={node.id}
        className={s.pin} title={node.name} aria-label={`Inspect ${node.number}. ${node.name}`}
        aria-pressed={selected?.id === node.id} onPointerDown={(e) => e.stopPropagation()} onClick={() => choose(node.id)}
        style={{ left: pin.x, top: pin.y, width: pin.width, height: pin.height, color: showZones ? zoneColors[node.zone ?? "unassigned"] : colors[node.kind] ?? colors.catalog }}>
        <b>{node.number}</b>{!compact && <span>{text}</span>}
      </button>)}
      {!nodes.length && <div className={s.empty}>Add a service to display its 3D model.</div>}
    </div>
    <div className={s.hint} id={uid+"-tip"}>Drag to orbit or use arrow keys. Select a service to inspect it.</div>
    {nodes.length > 0 && <div className={s.routes}>
      <div className={s.legend}>
        <label><input type="checkbox" checked={showZones} onChange={(e) => setShowZones(e.target.checked)} />Security boundaries</label>
        {showZones && zones.map((zone) => <span key={zone}><i style={{ borderColor: zoneColors[zone] }} />{zoneLabels[zone]}</span>)}
        <small>Logical zones only. Verify deployed network and access controls separately.</small>
      </div>
      {steps.length > 0 && <>
        <div className={s.legend}>
          <b>Traffic flow</b>
          {steps.some((step) => !step.telemetry) && <span><i className={s.request}/>Service traffic</span>}
          {steps.some((step) => step.telemetry) && <span><i className={s.telemetry}/>Telemetry</span>}
        </div>
        <div className={s.steps} role="group" aria-label="Inspect traffic paths">
          {steps.map((step) => {
            const { from,to,telemetry } = step;
            return <button type="button" key={from.id + ":" + to.id} aria-pressed={step === activeStep} data-telemetry={telemetry}
              title={from.name + " → " + to.name} aria-label={`${telemetry ? "Telemetry" : "Traffic"} from ${from.name} to ${to.name}`}
              onClick={() => { choose(to.id); if (step !== activeStep) setHop(from.id + ":" + to.id); }}>
              {data.get(from.id)?.number} <span>→</span> {data.get(to.id)?.number}
            </button>;
          })}
        </div>
        <div className={s.explain} role="status">
          {activeStep ? <>{activeStep.telemetry ? "Telemetry" : "Traffic"} · {activeStep.from.name} ({zoneLabels[activeStep.from.zone ?? "unassigned"]}) → {activeStep.to.name} ({zoneLabels[activeStep.to.zone ?? "unassigned"]})</>
            : <>Select a path to inspect its source and destination.</>}
        </div>
      </>}
    </div>}
    {selected && <div className={s.panel}>
      <label>Node
        <select value={selected.id} onChange={(e) => choose(e.target.value)}>
          {nodes.map((node,i) => <option key={node.id} value={node.id}>{i+1}. {node.name}</option>)}
        </select>
      </label>
      <div className={s.info} aria-live="polite">
        <span>{selected.kind === "users" ? "Client traffic" : selected.kind === "network" && !selected.price ? "Address range" : "SKU or meter"}<strong>{selected.sku || kinds[selected.kind]}</strong></span>
        <span>{selected.kind === "users" ? "Origin" : "Region"}<strong>{selected.region}</strong></span>
        <span>Trust zone<strong>{zoneLabels[selected.zone ?? "unassigned"]}</strong></span>
        {selected.price && <span>PAYG · {currency}<strong>{selected.price}</strong></span>}
      </div>
    </div>}
  </section>;
}
