"use client";

import { useEffect, useId, useRef, useState, type PointerEvent } from "react";
import { hub, paths, type HubId } from "../../lib/calculator/hub";
import { bound, corners, homeView, hubCamera, placeTag, type Box, type Surface, type View, type XY } from "../../lib/hub-geometry";
import { FlowDot, useFlowMotion } from "../flow-motion";
import { hubIcons } from "./hub-icons";
import s from "./hub-scene.module.css";

type Props = {
  selected: HubId;
  onSelect: (id: HubId) => void;
  path: HubId[];
  prices: Partial<Record<HubId,string>>;
};
type Camera = ReturnType<typeof hubCamera>;
type Asset = Surface & { id: HubId; color: string; kind: "vnet" | "subnet" | "service" };
const colors = { hub: "#5bbcff", app: "#38e6c8", data: "#ba9aff", platform: "#ffc277", site: "#c1dbf8" };

function platform(id: HubId, color: string, x: number, z: number, width: number, depth: number, subnet = false): Asset {
  return { id, color, x, z, width, depth, height: subnet ? 34 : 20, kind: subnet ? "subnet" : "vnet" };
}
function service(id: HubId, color: string, x: number, z: number, standalone = false): Asset {
  return { id, color, x, z, width: 110, depth: 105, height: standalone ? 28 : 58, kind: "service" };
}

// The managed services remain outside the spoke. Only their private endpoints sit inside its subnet.
const networks = [
  platform("hub",colors.hub,376,331,454,364),
  platform("appVnet",colors.app,833,58,338,318),
  platform("dataVnet",colors.data,833,512,338,490),
  platform("gatewaySubnet",colors.hub,268,340,193,280,true),
  platform("firewallSubnet",colors.hub,484,340,193,280,true),
  platform("appSubnet",colors.app,833,70,294,250,true),
  platform("peSubnet",colors.data,833,526,294,420,true),
];
const services = [
  service("site",colors.site,0,305,true),
  service("vpn",colors.hub,268,316),
  service("firewall",colors.hub,484,316),
  service("vm",colors.app,833,49),
  service("sqlPe",colors.data,833,396),
  service("blobPe",colors.data,833,594),
  service("sql",colors.platform,1162,365,true),
  service("blob",colors.platform,1162,563,true),
];
const assets = [...networks,...services];
function legs(nodes: HubId[]) {
  return nodes.slice(1).map((to, i) => ({ from: nodes[i], to }));
}

// The site request ends at the VM. Separate SQL and Blob requests start there,
// crossing the same firewall link in the other direction.
const requests = paths.flatMap(path => legs(path.nodes));
const directed = requests.filter((leg, i) => requests.findIndex(other => other.from === leg.from && other.to === leg.to) === i);
const shared = (a: HubId, b: HubId) => directed.some(link => link.to === a && link.from === b);
function connections(path: HubId[]) {
  if (!path.length) return directed.map(({ from, to }) => ({ from, to, paired: shared(from, to), muted: false }));
  const selected = legs(path);
  const physical = (from: HubId, to: HubId) => [from, to].sort().join(":");
  const used = new Set(selected.map(({ from, to }) => physical(from, to)));
  const routes = selected.map(link => ({ ...link, paired: false, muted: false }));
  for (const link of directed) {
    const key = physical(link.from, link.to);
    if (used.has(key)) continue;
    used.add(key);
    routes.push({ ...link, paired: false, muted: true });
  }
  return routes;
}
const xy = (p: XY) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
const center = (box: Box) => ({ x: box.x+box.width/2, y: box.y+box.height/2 });
const distance = (a: XY,b: XY) => Math.hypot(a.x-b.x, a.y-b.y);

function Platform({ asset, camera, active, visible, uid }: {
  asset: Asset; camera: Camera; active: boolean; visible: boolean; uid: string;
}) {
  const { kind, color, height } = asset;
  const base = kind === "vnet";
  const plinth = kind === "service";
  const shape = corners(asset,plinth ? 20 : 15);
  const points = (h: number) => shape.map(([x,z]) => camera.project(x,z,h));
  const bottom = points(height - (base ? 20 : plinth ? 22 : 12));
  const top = points(height);
  const rim = points(height-5);
  const tint = active ? "#ffffff" : color;
  return <g data-asset={asset.id} className={s.platform}>
    <polygon points={points(height - (base ? 26 : 21)).map(xy).join(" ")} fill="#020b18" opacity=".72"
      filter={`url(#${uid}-soft)`} />
    {bottom.map((p,i) => {
      const j = (i+1)%bottom.length;
      if (bottom[j].x > p.x) return null;
      return <g key={i}>
        <polygon points={[p,bottom[j],top[j],top[i]].map(xy).join(" ")} fill={plinth ? "#1c4268" : "#0b1a2a"} />
        <polygon points={[p,bottom[j],top[j],top[i]].map(xy).join(" ")} fill={color} opacity={.13 + (i%3)*.07} />
        <line x1={rim[i].x} y1={rim[i].y} x2={rim[j].x} y2={rim[j].y} stroke={tint} strokeWidth={plinth ? 2 : 1} opacity={active ? 1 : .75}/>
      </g>;
    })}
    <polygon points={top.map(xy).join(" ")} fill={`url(#${uid}-plate)`} />
    <polygon points={top.map(xy).join(" ")} fill={color} fillOpacity={active ? .25 : base ? .14 : .065}
      stroke={tint} strokeWidth={active ? 2.3 : base ? 1.6 : 1.2} strokeDasharray={!base && !plinth ? "5 4" : undefined}/>
    {visible && !plinth && <>
      <polygon points={top.map(xy).join(" ")} fill={`url(#${uid}-grid)`} opacity=".42" />
      {top.map((p,i) => <circle key={i} cx={p.x} cy={p.y} r={base ? 1.9 : 1.3} fill={color} />)}
    </>}
    {plinth && <>
      <polygon points={corners({...asset,width:91,depth:86},16).map(([x,z]) => xy(camera.project(x,z,height+1))).join(" ")}
        fill={`url(#${uid}-plinth)`} stroke={tint} strokeWidth={active ? 3 : 1.2}/>
      {active && <polygon points={corners({...asset,width:124,depth:119},20).map(([x,z]) => xy(camera.project(x,z,height-10))).join(" ")}
        fill="none" stroke="#f7fcff" strokeWidth="1.8"/>}
    </>}
  </g>;
}

function Route({ from, to, active, muted, paired, size, playing, index, color, source, target }: {
  from: XY; to: XY; active: boolean; muted: boolean; paired: boolean; size: number; playing: boolean; index: number; color: string;
  source: HubId; target: HubId;
}) {
  const length = distance(from,to);
  if (!length) return null;
  const angle = Math.atan2(to.y-from.y,to.x-from.x)*180/Math.PI;
  const lane = paired ? 8 : 0;
  const inset = Math.min(size * .59, length * .32);
  const path = `M${inset},${lane} H${length-inset}`;
  const tint = active ? "#62ffda" : color;
  return <g transform={`translate(${xy(from)}) rotate(${angle.toFixed(6)})`} fill="none" opacity={muted ? .3 : 1} pointerEvents="none"
    data-flow-from={muted ? undefined : source} data-flow-to={muted ? undefined : target}>
    <path d={path} stroke="#041323" strokeWidth={8} />
    <path d={path} stroke={tint} strokeWidth={active ? 12 : 8} opacity={active ? .2 : .12}/>
    <path d={path} stroke={tint} strokeWidth={active ? 3 : 2} />
    {!muted && <>
      <FlowDot d={path} index={index} playing={playing} color={active ? "#00cfa2" : color} radius={active ? 5.5 : 4.5}/>
      <path d="M-6 -6L1 0L-6 6" transform={`translate(${length*.55} ${lane})`} stroke="#e6ffff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/>
    </>}
  </g>;
}

// Callout offsets at the home angle leave the seven highlighted routes unobstructed.
// For other camera angles the placement solver picks the nearest open edge.
const homeOffsets: Record<HubId,[number,number]> = {
  site: [0,87], vpn: [0,-112], firewall: [-16,-112], vm: [16,78],
  sqlPe: [190,51], blobPe: [172,50], sql: [0,-112], blob: [0,174],
  hub: [-101,-235], gatewaySubnet: [-55,131], firewallSubnet: [-7,120],
  appVnet: [-202,-60], appSubnet: [196,-47], dataVnet: [-128,83], peSubnet: [-38,163],
};

function layout(camera: Camera, showNetworks: boolean, prices: Props["prices"], view: View) {
  const icon = bound(camera.scale * 60,41,78);
  const projected = services.map((asset) => {
    const point = camera.project(asset.x,asset.z,asset.height);
    return { asset, point };
  });
  const points = new Map(projected.map(({asset,point}) => [asset.id,point]));
  const taken: Box[] = projected.map(({ point }) => ({
    x: point.x-icon*.9, y: point.y-icon*1.08, width: icon*1.8, height: icon*1.55,
  }));
  const tags: { asset: Asset; box: Box; anchor: XY }[] = [];
  for (const asset of showNetworks ? assets : services) {
    const point = camera.project(asset.x,asset.z,asset.height);
    const { id,kind,x,z,width,depth,height } = asset;
    const isService = kind === "service";
    const rear = kind === "vnet";
    const title = hub[id].short;
    const address = !isService || id === "site";
    const lines = prices[id] && address ? 3 : prices[id] || address ? 2 : 1;
    const labelWidth = id === "site" ? 124 : isService ? bound(Math.max(title.length,prices[id]?.length ?? 0)*7.2+19,96,164)
      : bound(Math.max(title.length,hub[id].cidr.length)*6.9+51,143,202);
    const labelHeight = [0,26,40,54][lines];
    const offset = icon * .5 + labelHeight/2 + 8;
    const candidates = isService ? [
      { x: point.x, y: point.y + offset }, { x: point.x, y: point.y - offset - icon*.55 },
      { x: point.x + icon*.98 + labelWidth/2, y: point.y-3 },
      { x: point.x - icon*.98 - labelWidth/2, y: point.y-3 },
    ] : [
      camera.project(x,z + (rear ? -.5 : .5)*depth,height),
      camera.project(x + .32*width,z + (rear ? -.5 : .5)*depth,height),
      camera.project(x - .32*width,z + (rear ? -.5 : .5)*depth,height),
      camera.project(x-width/2,z,height),camera.project(x+width/2,z,height),
      camera.project(x,z + (rear ? .5 : -.5)*depth,height),
    ];
    // Offset the two private endpoint callouts away from the parallel Private Link paths.
    const over = { x: point.x,y: point.y-icon*1.08-labelHeight/2-8 };
    const face = { x: point.x + icon + labelWidth/2 + 6, y: point.y + 31 };
    const preferred: Partial<Record<HubId, XY>> = {
      appVnet: camera.project(x-width*.53,z-depth*.4,height),
      appSubnet: camera.project(x+width*.64,z-depth*.06,height),
      hub: camera.project(x,z-depth*.96,height),
      gatewaySubnet: camera.project(x-30,z+depth*.54,height),
      firewallSubnet: camera.project(x+12,z+depth*.54,height),
      vm: { x: point.x+4, y: point.y+offset },
      vpn: over,
      firewall: { x: over.x-12, y: over.y-3 },
      site: { x: point.x-8, y: point.y+offset },
      dataVnet: camera.project(x-width*.29,z-depth*.59,height),
      peSubnet: camera.project(x-width*.37,z+depth*.46,height),
      sqlPe: { ...face, y:point.y+35 },
      blobPe: face,
      sql: over,
      blob: { x:point.x, y:point.y + offset + 58 },
    };
    const edgeAnchors = [...candidates];
    if (preferred[id]) candidates.unshift(preferred[id]);
    if (view.yaw === homeView.yaw && view.pitch === homeView.pitch && view.zoom >= 1) {
      const [dx,dy] = homeOffsets[id];
      candidates.unshift({ x:point.x+dx*camera.scale, y:point.y+dy*camera.scale });
    }
    const box = placeTag(candidates,labelWidth,labelHeight,taken,camera);
    taken.push(box);
    const anchor = edgeAnchors.reduce((best,p) => distance(p,center(box)) < distance(best,center(box)) ? p : best);
    const target = center(box);
    const endpoint = { x:point.x, y:target.y < point.y-40 ? point.y-icon*1.02 : point.y+icon*.44 };
    tags.push({ asset,box,anchor:isService ? endpoint : anchor });
  }
  return { projected,points,tags,icon };
}

const arrows: Record<string, [number, number]> = {
  ArrowLeft: [-1,0], ArrowRight: [1,0], ArrowUp: [0,-1], ArrowDown: [0,1],
};

export function HubScene({ selected, onSelect, path, prices }: Props) {
  const uid = useId().replace(/[^a-z0-9]/gi,"");
  const [view,setView] = useState(homeView);
  const [size,setSize] = useState({ width: 1160, height: 550 });
  const [motion,toggleMotion] = useFlowMotion();
  const [boundaries,setBoundaries] = useState(true);
  const [pan,setPan] = useState(false);
  const [hover,setHover] = useState<string>();
  const viewport = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; origin: View; scroll: XY; pan: boolean; moved: boolean; hit?: string } | null>(null);
  useEffect(() => {
    const element = viewport.current!;
    const observer = new ResizeObserver(() => setSize({ width: element.clientWidth, height: element.clientHeight }));
    observer.observe(element);
    setPan(element.clientWidth < 800);
    return () => observer.disconnect();
  }, []);

  const camera = hubCamera(assets,view,size.width,size.height);
  const { projected,points,tags,icon } = layout(camera,boundaries,prices,view);
  const active = hover ?? selected;

  function rotate(x: number,y: number) {
    setView((v) => ({ ...v,yaw:v.yaw+x*12,pitch:bound(v.pitch-y*5,28,73) }));
  }
  function zoom(amount: number) {
    setView((v) => ({ ...v,zoom:bound(Math.round((v.zoom+amount)*100)/100,.7,1.9) }));
  }
  function reset() {
    setView(homeView);
    viewport.current?.scrollTo(0,0);
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    const state = drag.current;
    if (!state || e.pointerId !== state.id) return;
    const dx = e.clientX-state.x, dy = e.clientY-state.y;
    if (!state.moved && Math.hypot(dx,dy) < 4) return;
    state.moved = true;
    if (state.pan) e.currentTarget.scrollTo(state.scroll.x-dx,state.scroll.y-dy);
    else setView({ ...state.origin, yaw: state.origin.yaw-dx*.23,pitch: bound(state.origin.pitch+dy*.2,28,73) });
  }
  function choose(id: HubId) {
    onSelect(id);
    if (!boundaries && networks.some((n) => n.id === id)) setBoundaries(true);
  }
  const selectedTag = tags.find((tag) => tag.asset.id === selected);
  const focusX = selectedTag && center(selectedTag.box).x, focusY = selectedTag && center(selectedTag.box).y;
  // Follow a selection made via the surrounding cost/route panel on smaller screens.
  const focus = useRef<XY>({ x:0,y:0 });
  useEffect(() => {
    if (focusX != null && focusY != null) focus.current = { x:focusX, y:focusY };
  },[focusX,focusY]);
  useEffect(() => {
    const el = viewport.current!;
    el.scrollTo(focus.current.x - el.clientWidth/2,focus.current.y - el.clientHeight/2);
  },[selected,view.zoom]);

  return <section className={s.frame} aria-label="Hub and spoke model" data-live={motion}>
    <div className={s.controls}>
      <div className={s.group}>
        <button type="button" aria-pressed={!pan} onClick={() => setPan(false)}>Orbit</button>
        <button type="button" aria-pressed={pan} onClick={() => setPan(true)}>Pan</button>
      </div>
      <div className={s.group}>
        <button type="button" aria-label="Rotate scene left" title="Rotate left" onClick={() => rotate(-1,0)}>↶</button>
        <button type="button" aria-label="Rotate scene right" title="Rotate right" onClick={() => rotate(1,0)}>↷</button>
        <button type="button" aria-label="Zoom out" title="Zoom out" disabled={view.zoom <= .7} onClick={() => zoom(-.15)}>−</button>
        <span>{Math.round(view.zoom*100)}%</span>
        <button type="button" aria-label="Zoom in" title="Zoom in" disabled={view.zoom >= 1.9} onClick={() => zoom(.15)}>+</button>
        <button type="button" onClick={reset}>Reset view</button>
      </div>
      <label className={s.boundaries}>
        <input type="checkbox" checked={boundaries} onChange={(e) => setBoundaries(e.target.checked)} />Boundaries
      </label>
      <button type="button" className={s.animate} onClick={toggleMotion}>{motion ? "Pause flow" : "Play flow"}</button>
    </div>
    <div tabIndex={0} ref={viewport} className={s.scene} role="group" aria-label="3D hub and spoke diagram" aria-describedby={uid+"-hint"}
      onPointerDown={(e) => {
        if (!e.isPrimary || e.button !== 0) return;
        const hit = (e.target as Element).closest("[data-asset]")?.getAttribute("data-asset") ?? undefined;
        const el = e.currentTarget;
        el.setPointerCapture(e.pointerId);
        drag.current = { id:e.pointerId, x:e.clientX, y:e.clientY, origin:view, scroll:{ x:el.scrollLeft, y:el.scrollTop }, pan:pan || e.shiftKey, moved:false,hit };
      }}
      onPointerMove={(e) => {
        if (drag.current) move(e);
        else setHover((e.target as Element).closest("[data-asset]")?.getAttribute("data-asset") ?? undefined);
      }}
      onPointerLeave={() => setHover(undefined)}
      onPointerCancel={() => { drag.current = null; }}
      onPointerUp={(e) => {
        const state = drag.current;
        if (state?.id !== e.pointerId) return;
        const clicked = assets.find((item) => item.id === state.hit);
        if (!state.moved && clicked) choose(clicked.id);
        setHover(undefined);
        drag.current = null;
      }}
      onKeyDown={(e) => {
        if (e.currentTarget !== e.target) return;
        if (arrows[e.key]) {
          const [x,y] = arrows[e.key];
          if (pan || e.shiftKey) e.currentTarget.scrollBy(x*52,y*52);
          else rotate(x,y);
        } else if (e.key === "+" || e.key === "=") zoom(.15);
        else if (e.key === "-") zoom(-.15);
        else if (e.key === "Home") reset();
        else return;
        e.preventDefault();
      }}>
      <div className={s.world} style={{ width:camera.width,height:camera.height }}>
        <svg width={camera.width} height={camera.height} aria-hidden="true">
          <defs>
            <linearGradient id={uid+"-plate"} x1="0%" y1="0%" x2="24%" y2="100%">
              <stop stopColor="#224762"/><stop offset="1" stopColor="#122738"/>
            </linearGradient>
            <linearGradient id={uid+"-plinth"} x1="0%" y1="0%" x2="75%" y2="100%">
              <stop stopColor="#fbfeff"/><stop offset="1" stopColor="#a6c6df"/>
            </linearGradient>
            <pattern id={uid+"-grid"} width={36*camera.scale} height={36*camera.scale} patternUnits="userSpaceOnUse"
              patternTransform={`scale(1 ${Math.sin(view.pitch*Math.PI/180).toFixed(6)}) rotate(${view.yaw})`}>
              <path d="M0 63V0H63" fill="none" stroke="#8dc4eb" strokeOpacity=".43" strokeWidth="1"/>
            </pattern>
            <filter id={uid+"-soft"} x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="6" /></filter>
          </defs>
          <rect width="100%" height="100%" fill={`url(#${uid}-grid)`} opacity=".24" pointerEvents="none"/>
          {boundaries && networks.map((asset) => <Platform key={asset.id} asset={asset} camera={camera} active={asset.id === active} visible uid={uid}/>)}
          {connections(path).map(({ from, to, muted, paired }, index) =>
            <Route key={from+"-"+to} source={from} target={to} from={points.get(from)!} to={points.get(to)!}
              active={path.length > 0 && !muted} muted={muted} paired={paired} size={icon}
              index={path.length ? index * 2 : index} playing={motion} color={services.find(item => item.id === to)!.color} />
          )}
          {projected.slice().sort((a,b) => a.point.y-b.point.y).map(({ asset,point }) => {
            const lit = asset.id === active;
            return <g key={asset.id} data-asset={asset.id} className={s.service}>
              <title>{hub[asset.id].name}</title>
              <Platform asset={asset} camera={camera} active={lit} visible uid={uid}/>
              <ellipse cx={point.x} cy={point.y+2} rx={icon*.46} ry={icon*.14} fill="#0b385c" opacity=".36" filter={`url(#${uid}-soft)`}/>
              <image href={hubIcons[asset.id]} x={point.x-icon/2} y={point.y-icon*.97} width={icon} height={icon} preserveAspectRatio="xMidYMid meet"/>
            </g>;
          })}
          {tags.map(({asset,box,anchor}) => {
            const c = center(box);
            if (distance(c,anchor) < (asset.kind === "service" ? 40 : 20)) return null;
            return <line key={asset.id} x1={anchor.x} y1={anchor.y} x2={c.x} y2={c.y} stroke={asset.color} opacity=".8" pointerEvents="none"/>;
          })}
        </svg>
        {tags.map(({asset,box}) => {
          const { id,color,kind } = asset;
          const item = hub[id];
          const price = prices[id];
          const network = kind !== "service";
          const showAddress = network || id === "site";
          return <button key={id} type="button" data-asset={id} title={item.name} className={s.tag} data-kind={kind}
            aria-pressed={id === selected} data-lit={active === id}
            aria-label={[item.name,showAddress && item.cidr,price].filter(Boolean).join(", ")}
            style={{ left:box.x,top:box.y,width:box.width,height:box.height,color }}
            onPointerDown={(e) => e.stopPropagation()} onClick={() => choose(id)}>
            {network && <svg width="23" height="23" aria-hidden="true"><image href={hubIcons[id]} width="23" height="23" preserveAspectRatio="xMidYMid meet"/></svg>}
            <span><strong>{item.short}</strong>{showAddress && <span>{item.cidr}</span>}{price && <b>{price}</b>}</span>
          </button>;
        })}
      </div>
    </div>
    <div className={s.hint} id={uid+"-hint"}>
      <span>{pan ? "Drag to pan" : "Drag to orbit"} or use arrow keys. Select a resource for details.</span>
      {boundaries && <span className={s.legend}><i/>VNet <i/>Subnet</span>}
    </div>
  </section>;
}
