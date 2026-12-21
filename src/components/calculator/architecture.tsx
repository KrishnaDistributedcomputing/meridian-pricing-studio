"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { CARD, routedConnector, dropPosition, fits, GAP, gridPoint, nextPosition, PAD, type Point } from "@/lib/architecture-layout";
import { regionLabel } from "@/lib/azure/regions";
import type { NetworkBox } from "@/lib/calculator/networks";
import { SERVICES, type CalculatorLine, type Draft, type Service } from "@/lib/calculator-builder";
import { zoneLabels, type Zone } from "@/lib/topology";
import { origins, type Origin } from "@/lib/calculator/blueprint";
import { sourceIcon } from "@/lib/calculator/imports";
import { FlowDot, useFlowMotion } from "../flow-motion";
import { Icon, ServiceIcon } from "./icons";
import styles from "./architecture.module.css";

export { nextPosition };

type Resource = Point & { id: string; draft: Draft; line: CalculatorLine; price: string; share?: number; origin?: Origin; zone?: Zone };
type Item = Point & { id:string; name:string; icon:string; detail:string; sku:string; region:string; price:string; share?:number; box?:NetworkBox };
type Edge = { from: string; to: string };
type Props = {
  services?: Service[];
  nodes: Resource[];
  networks: NetworkBox[];
  onNetwork: (kind:NetworkBox["kind"], point:Point, parentId?:string) => void;
  onFile: (mode:"save"|"open")=>void;
  edges: Edge[];
  onAdd: (service: Service, position: Point) => void;
  onEdit: (id: string) => void;
  onDuplicate: (id: string) => void;
  onRemove: (id: string) => void;
  onMove: (positions: Record<string, Point>) => void;
  onEdges: (edges: Edge[]) => void;
};
type Drag = { pointerId: number; start: Point; offset: Point; service?: Service; kind?:NetworkBox["kind"]; node?: Item };
type Preview = { point: Point; screen: Point; inside: boolean };
const arrows: Record<string, Point> = {
  ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 },
};

export function Architecture({ services, nodes:resources, networks, onNetwork, onFile, edges, onAdd, onEdit, onDuplicate, onRemove, onMove, onEdges }: Props) {
  const nodes:Item[] = resources.map(({id,x,y,draft,line,price,share,origin,zone})=>{
    const subtitle = share != null ? (100 * share).toFixed(1)+"% of total" : line.role === line.service ? draft.service.description : line.service;
    return {id,x,y,name:line.role,price,share,icon:sourceIcon(draft.service),sku:line.quantity+" × "+line.sku,region:line.region,
      detail:[origin && origins[origin] + " →", zone && zone !== "unassigned" && zoneLabels[zone], subtitle].filter(Boolean).join(" · ")};
  });
  for (const box of networks) {
    const parent = networks.find(n=>n.id===box.parentId);
    const count = networks.filter(n=>n.parentId===box.id).length;
    nodes.push({id:box.id,x:box.x,y:box.y,name:box.name,box,icon:box.kind,sku:box.cidr,region:regionLabel(box.region),
      price:"Logical",detail:parent ? "Subnet in "+parent.name : "VNet · "+count+(count===1?" subnet":" subnets")});
  }
  const canvas = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const suppressClick = useRef(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [term, setTerm] = useState("");
  const [origin, setOrigin] = useState<string | null>(null);
  const [zoom, setZoom] = useState<number | null>(null);
  const [size, setSize] = useState({ width: 800, height: 480 });
  const [playing, toggleFlow] = useFlowMotion();
  const entry = resources.find((node) => node.origin);
  const marker = useId();
  const help = useId();
  const [linkMode, setLinkMode] = useState(false);
  const source = nodes.find((node) => node.id === origin);
  const linking = linkMode || !!source;
  const networkPalette = [
    {kind:"vnet", name:"Virtual network (VNet)", hint:"Add an Azure virtual network and its IPv4 address range."},
    {kind:"subnet", name:"Subnet", hint:"Add a subnet to a virtual network."},
  ] as const;
  const networkMatches = networkPalette.filter(item=>(item.name+" "+item.hint).toLowerCase().includes(term.trim().toLowerCase()));
  const matches = (services ?? SERVICES).filter((s) => [s.name, s.id, s.description].join(" ").toLowerCase().includes(term.trim().toLowerCase()));
  useEffect(() => {
    const element = canvas.current!;
    const observer = new ResizeObserver(([item]) => setSize({ width: item.contentRect.width, height: item.contentRect.height }));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const width = nodes.reduce((n, item) => Math.max(n, item.x + CARD.width + PAD), CARD.width + 2 * PAD);
  const height = nodes.reduce((n, item) => Math.max(n, item.y + CARD.height + PAD), CARD.height + 2 * PAD);
  const fit = Math.min(1, size.width / width, size.height / height);
  // Keep touch targets readable even when a large architecture needs scrolling.
  const scale = zoom ?? Math.max(size.width < 480 ? 1 : .85, fit);
  const columns = Math.max(1, Math.floor((size.width + GAP - 2 * PAD) / (CARD.width + GAP)));
  const byId = new Map(nodes.map((n, index) => [n.id, { ...n, number: index + 1 }]));
  const moving = drag.current?.node;
  const movingNode = moving && byId.get(moving.id);
  // A rejected drop must not temporarily flip a wire by dragging one port through another.
  if (movingNode && preview?.inside && fits(preview.point, nodes.filter(n => n.id !== movingNode.id))) {
    Object.assign(movingNode, preview.point);
  }

  const boxes = Array.from(byId.values());
  function resetView() {
    setZoom(null);
    canvas.current?.scrollTo(0, 0);
  }
  function stopLinking() {
    setOrigin(null);
    setLinkMode(false);
  }
  function addNetwork(kind: NetworkBox["kind"], point?:Point, parentId?:string) {
    stopLinking();
    onNetwork(kind, point && fits(point,nodes) ? point : nextPosition(nodes,columns), parentId);
  }
  function add(service: Service, point?: Point) {
    stopLinking();
    onAdd(service, point && fits(point, nodes) ? point : nextPosition(nodes, columns));
  }
  function start(e: PointerEvent<HTMLButtonElement>, item: { service: Service } | { kind:NetworkBox["kind"] } | { node: Item }) {
    if (e.button !== 0 || !e.isPrimary) return;
    const rect = e.currentTarget.getBoundingClientRect();
    e.currentTarget.setPointerCapture(e.pointerId);
    suppressClick.current = false;
    drag.current = {
      ...item, pointerId: e.pointerId, start: { x: e.clientX, y: e.clientY },
      offset: "node" in item
        ? { x: (e.clientX - rect.left) / scale, y: (e.clientY - rect.top) / scale }
        : { x: CARD.width / 2, y: CARD.height / 2 },
    };
  }
  function location(e: PointerEvent, active: Drag): Preview {
    const panel = canvas.current!;
    const rect = panel.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    return {
      inside: x >= 0 && y >= 0 && x < panel.clientWidth && y < panel.clientHeight,
      point: dropPosition({ x: x + panel.scrollLeft, y: y + panel.scrollTop }, active.offset, scale, panel.scrollWidth, panel.scrollHeight),
      screen: { x: e.clientX, y: e.clientY },
    };
  }
  function move(e: PointerEvent) {
    const active = drag.current;
    if (!active || active.pointerId !== e.pointerId) return;
    if (!suppressClick.current && Math.hypot(e.clientX - active.start.x, e.clientY - active.start.y) < 5) return;
    suppressClick.current = true;
    setPreview(location(e, active));
  }
  function cancelDrag() {
    drag.current = null;
    setPreview(null);
  }
  function finish(e: PointerEvent) {
    const active = drag.current;
    if (!active || active.pointerId !== e.pointerId) return;
    cancelDrag();
    if (!suppressClick.current) return;
    const { inside, point } = location(e, active);
    if (!inside) return;
    if (active.service) add(active.service, point);
    if (active.kind) addNetwork(active.kind, point);
    const node = active.node;
    if (node && fits(point, nodes.filter((n) => n.id !== node.id))) onMove({ [node.id]: point });
  }
  function nudge(e: KeyboardEvent, node: Item) {
    const arrow = arrows[e.key];
    if (!arrow) return;
    e.preventDefault();
    const step = e.shiftKey ? 40 : 8;
    const point = { x: Math.max(PAD, node.x + arrow.x * step), y: Math.max(PAD, node.y + arrow.y * step) };
    if (fits(point, nodes.filter((n) => n.id !== node.id))) onMove({ [node.id]: point });
  }
  function connect(id: string) {
    if (source && source.id !== id && !edges.some((edge) => edge.from === source.id && edge.to === id)) {
      onEdges([...edges, { from: source.id, to: id }]);
    }
    if (source) stopLinking();
    else setOrigin(id);
  }

  return (
    <div className={styles.workspace} onPointerMove={move} onPointerUp={finish} onPointerCancel={cancelDrag}
      onKeyDown={(e) => { if (e.key === "Escape") { stopLinking(); cancelDrag(); } }}>
      <section className={styles.library} aria-label="Azure services">
        <h2>{services ? "From calculator" : "Services"}</h2>
        <label className={styles.search}>
          <Icon name="search" size={16} />
          <input className="text-input" type="search" aria-label="Filter services" placeholder="Filter services" value={term} onChange={(e) => setTerm(e.target.value)} />
        </label>
        <div className={styles.palette}>
          {networkMatches.map(({kind,name,hint}) =>
            <button key={kind} type="button" title={hint} aria-label={"Add "+name} data-network-tool={kind}
              onPointerDown={e=>start(e,{kind})} onClick={e=>{if(!suppressClick.current||!e.detail) addNetwork(kind);}}>
              <ServiceIcon id={kind}/><span>{name}</span><Icon name="plus" size={15}/>
            </button>)}
          {(matches.length || services || networkMatches.length ? matches : SERVICES.filter((s) => s.id === "catalog")).map((service) => (
            <button type="button" key={service.id} title={service.description} aria-label={service.name}
              onPointerDown={(e) => start(e, { service })}
              onClick={(e) => { if (!suppressClick.current || !e.detail) add(service); }}>
              <ServiceIcon id={sourceIcon(service)} /><span>{service.name}</span><Icon name="plus" size={15} />
            </button>
          ))}
        </div>
        {!matches.length && !networkMatches.length && <p>{services ? "No matching service in this export." : "Try a retail meter search in Other Azure service."}</p>}
      </section>

      <section className={styles.diagram} aria-label="Architecture editor">
        <div className={styles.header}>
          <h2>Architecture <span>{nodes.length}</span></h2>
          <div className={styles.tools}>
            <button type="button" className={styles.save} disabled={!nodes.length} onClick={()=>{stopLinking();onFile("save");}}><Icon name="save" size={15}/>Save</button>
            <button type="button" onClick={()=>{stopLinking();onFile("open");}}>Open</button>
            <button type="button" disabled={!linking && nodes.length<2} aria-pressed={linking}
              onClick={()=>linking ? stopLinking() : setLinkMode(true)}>
              <Icon name="link" size={15}/>{linking?"Cancel link":"Link boxes"}
            </button>
            {(edges.length > 0 || entry) && <button type="button" onClick={toggleFlow}>
              {playing ? "Pause flow" : "Play flow"}
            </button>}
            <button type="button" disabled={!nodes.length} onClick={() => {
              onMove(Object.fromEntries(nodes.map((node, i) => [node.id, gridPoint(i, columns)])));
              resetView();
            }}>Arrange</button>
            <button type="button" aria-label="Zoom out" disabled={scale <= .4} onClick={() => setZoom(Math.max(.4, scale - .15))}>−</button>
            <button type="button" aria-label="Fit architecture" title="Fit architecture" onClick={() => { setZoom(fit); canvas.current?.scrollTo(0, 0); }}>{Math.round(scale * 100)}%</button>
            <button type="button" aria-label="Zoom in" disabled={scale >= 1.6} onClick={() => setZoom(Math.min(1.6, scale + .15))}>+</button>
          </div>
        </div>
        <div ref={canvas} className={styles.canvas} data-drag={preview?.inside} role="region" aria-label="Architecture canvas" aria-describedby={help}>
          {linking && <div className={styles.prompt} role="status">{source ? "From "+source.name+" · Select a destination box" : "Select the first box, then its destination"}<button type="button" onClick={stopLinking}>Cancel</button></div>}
          {!nodes.length && <div className={styles.empty}>
            <div className={styles.example} aria-hidden="true">
              <ServiceIcon id="network" /><Icon name="arrow" /><ServiceIcon id="vm" /><Icon name="arrow" /><ServiceIcon id="sql" />
            </div>
            <h3>Add a service or virtual network</h3>
            <p>Drag a box onto the canvas or select it in the list. Use Link boxes to draw a connection.</p>
          </div>}
          <div className={styles.bounds} style={{ width: width * scale, height: height * scale }}>
            <div className={styles.world} style={{ width, height, transform: `scale(${scale})` }}>
              <svg className={styles.wires} width={width} height={height} aria-hidden="true">
                <defs>
                  {["traffic", "telemetry"].map(kind => <marker key={kind} id={marker + kind} markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">
                    <path d="M0 0L6 3L0 6Z" fill={kind === "telemetry" ? "var(--telemetry)" : "currentColor"}/>
                  </marker>)}
                </defs>
                {networks.map(box=>{
                  const a = box.parentId && byId.get(box.parentId), b = byId.get(box.id);
                  if (!a || !b) return null;
                  return <path key={box.id} data-membership={box.id} d={routedConnector(a,b,boxes)} fill="none" stroke="var(--membership)" strokeWidth="2" strokeDasharray="3 5"/>;
                })}
                {edges.map(({ from, to }, index) => {
                  const a = byId.get(from);
                  const b = byId.get(to);
                  if (!a || !b || a === b) return null;
                  const d = routedConnector(a,b,boxes);
                  const telemetry = b.icon === "monitor";
                  const kind = telemetry ? "telemetry" : "traffic";
                  const color = telemetry ? "var(--telemetry)" : "currentColor";
                  return <g key={from + ":" + to} data-connection={from+"-"+to} data-flow-from={from} data-flow-to={to}>
                    <path d={d} markerEnd={`url(#${marker + kind})`} stroke={color} strokeWidth={2}
                      strokeDasharray={telemetry ? "5 4" : undefined} fill="none" />
                    <FlowDot d={d} color={color} index={index} playing={playing}/>
                  </g>;
                })}
              </svg>
              {boxes.map((node) => {
                const { id, number, box } = node;
                const label = box ? (box.kind === "vnet" ? "VNet " : "subnet ")+box.name : "line "+number;
                const active = source?.id === id;
                const connected = source && edges.some((edge) => edge.from === source.id && edge.to === id);
                return (
                  <article key={id} className={styles.card} data-active={active || moving?.id === id}
                    style={{ left: node.x, top: node.y, ...CARD }} data-box-id={id} data-kind={box?.kind} data-target={linking&&!active&&!connected}
                    aria-label={box ? label : `Line ${number}, ${node.name}`}>
                    <button type="button" className={styles.handle} aria-label={"Move "+label} tabIndex={linking?-1:0} title="Drag or use arrow keys to move"
                      onPointerDown={(e) => start(e, { node })} onKeyDown={(e) => nudge(e, node)}>
                      <ServiceIcon id={node.icon} />
                      <span><strong title={node.name}>{box ? "" : number+". "}{node.name}</strong><span title={node.detail}>{node.detail}</span></span>
                      <svg width="12" height="18" aria-hidden="true" fill="currentColor">
                        {[3, 9].map((cx) => [3, 9, 15].map((cy) => <circle key={cx + "-" + cy} cx={cx} cy={cy} r="1.4" />))}
                      </svg>
                    </button>
                    <div className={styles.sku} title={node.sku}>{node.sku}</div>
                    <div className={styles.amount}><span title={node.region}>{node.region}</span><strong title={node.price}>{node.price}</strong></div>
                    {node.share != null && <div className={styles.share} aria-hidden="true"><span style={{ width: `${node.share * 100}%` }} /></div>}
                    {linking ? <button type="button" className={styles.destination} disabled={!!connected}
                      aria-label={active ? "Cancel connection from "+label : (source?"Connect to ":"Connect from ")+label}
                      onClick={()=>connect(id)}>
                      <span>{active?"Cancel":connected?"Already linked":source?"Connect here":"Start here"}</span>
                    </button> :
                    <div className={styles.actions}>
                      <button type="button" aria-label={"Edit "+label} onClick={() => onEdit(id)}>Edit</button>
                      {box ? box.kind==="vnet" && <button type="button" aria-label={"Add subnet to "+box.name} onClick={()=>addNetwork("subnet",undefined,id)}>+ Subnet</button> :
                        <button type="button" aria-label={`Duplicate line ${number}`} onClick={() => onDuplicate(id)}>Duplicate</button>}
                      <button type="button" className={styles.connect} aria-label={"Connect "+label} onClick={()=>connect(id)}>Connect</button>
                      <button type="button" aria-label={"Remove "+label} onClick={() => onRemove(id)}>Remove</button>
                    </div>}
                  </article>
                );
              })}
            </div>
          </div>
        </div>
        <div className={styles.footer}>
          {entry?.origin && <div className={styles.entry}>
            <span>{origins[entry.origin]}</span>
            <svg width="58" height="16" aria-hidden="true">
              <path d="M2 8H55M50 3L55 8L50 13" stroke="currentColor" strokeWidth="1.75" fill="none"/>
              <FlowDot d="M2 8H55" color="currentColor" playing={playing} index={0}/>
            </svg>
            <span>Entry · {entry.line.role}</span>
          </div>}
          <p id={help}>{linking ? "Select a box or press Esc to cancel." : "Drag boxes or use the arrow keys. Arrows show traffic direction. Dashed green lines show subnet membership. Network boxes and links add no charges."}</p>
          {edges.map(({ from, to }) => {
            const a = byId.get(from);
            const b = byId.get(to);
            return a && b && <button type="button" key={from + ":" + to}
              aria-label={`Remove connection from ${a.box ? a.name : "line "+a.number} to ${b.box ? b.name : "line "+b.number}`} title={`${a.name} → ${b.name}`}
              onClick={() => onEdges(edges.filter((edge) => edge.from !== from || edge.to !== to))}>
              {a.box ? a.name : a.number+". "+a.name} <Icon name="arrow" size={14} /> {b.box ? b.name : b.number+". "+b.name} <span>×</span>
            </button>;
          })}
        </div>
      </section>
      {preview && drag.current && (drag.current.service || drag.current.kind) && createPortal(
        <div className={styles.ghost} style={{ top: preview.screen.y, left: preview.screen.x }}>
          <ServiceIcon id={drag.current.service?.id ?? drag.current.kind!} />{drag.current.service?.name ?? (drag.current.kind==="vnet"?"Virtual network":"Subnet")}
        </div>, document.body)}
    </div>
  );
}
