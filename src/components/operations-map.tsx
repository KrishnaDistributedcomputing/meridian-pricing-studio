"use client";

import { useId, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { trafficRoutes, type TrafficRoute } from "@/lib/architecture/routes";
import type { FlowProfile } from "@/lib/architecture/flow-profile";
import { regionLabel } from "@/lib/azure/regions";
import type { Runbook } from "@/lib/architecture/runbooks/types";
import type { CostModel } from "@/lib/cost-models/types";
import { useDisplayFormat } from "@/lib/display-client";
import { chargeLabel } from "@/lib/architecture/charge-label";
import type { BillingPart } from "@/lib/pricing/basis";
import { QuoteFormula } from "./quote-display";
import { FlowArrow, useFlowMotion } from "./flow-motion";
import type { NetworkPlan } from "@/lib/architecture/network/types";
import { NetworkMap } from "./network-map";
import { Dialog } from "./ui";
import s from "./operations-map.module.css";

const views = {
  workload: "Data flow", security: "Security flow", audit: "Audit trail",
  governance: "Governance", recovery: "HA and DR",
};
type View = keyof typeof views;
type Meter = { role: string; region: string; usage: string; usageParts?: BillingPart[]; detail?: string; monthly: number; zeroLabel?: string };
type Props = {
  profile?: FlowProfile;
  network?: NetworkPlan;
  ingestion?: boolean;
  model: CostModel;
  book: Runbook;
  nodes: { label: string; icon: string; parent: number; monthly: number | null; meters?: Meter[]; reverse?: boolean; zeroLabel?: string }[];
  onSelect: (index: number) => void;
  route?: TrafficRoute;
  priceLabel?: string;
  currency?: string;
};
type Point = {
  id: string; zone: string; label: string; icon: string; tone: string;
  value?: string; body: string; detail?: [string, string]; component?: number;
};
type Edge = { from: string; to: string; dependency?: boolean };
type MapView = { text: string; first: Point[]; second: Point[]; edges: Edge[] };

const sky = "#8ecaff", teal = "#65ead3", violet = "#cab2ff", gold = "#ffca79", green = "#9ee8ab";
const symbols: Record<string, string> = {
  source: "M4 5h16v11H4zM8 20h8m-4-4v4M9 9l2 2-2 2m4 0h2",
  network: "M9 2h6v6H9zM2 16h6v6H2zm14 0h6v6h-6zM12 8v4m-7 4v-4h14v4",
  aks: "M12 2l9 5v10l-9 5-9-5V7zM3 7l9 5 9-5m-9 5v10M8 5l9 5v4",
  sql: "M4 6a8 3 0 1 0 16 0 8 3 0 1 0-16 0M4 6v12c0 4 16 4 16 0V6M4 12c0 4 16 4 16 0",
  vm: "M3 3h18v7H3zM3 14h18v7H3zM7 6h.2M7 17h.2M13 6h5m-5 11h5",
  app: "M2 4h20v16H2zM2 9h20M6 6.5h1m2.5 0h1M9 12l-3 2.5L9 17m6-5 3 2.5-3 2.5",
  monitor: "M3 3v17h18M5 13h4l3-7 4 10 2-5h4",
  disk: "M4 4h16l2 10v6H2v-6zM2 14h20M6 17h.2M10 17h.2M8 9h8",
  blob: "M3 7V4h7l3 3h8v13H3V7h18M7 12h10m-10 4h6",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0zM15 15l6 6",
  catalog: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  security: "M12 2c3 2 6 3 9 3v6q0 7-9 11-9-4-9-11V5q5 0 9-3ZM8 12l3 3 5-6",
  audit: "M4 11V2h15v9M8 6h7M8 10h3M4 11v9h5M19 16a4 4 0 1 1-8 0 4 4 0 1 1 8 0zm-1 3 3 3",
  governance: "M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM2 21q0-7 10-7M12 18l3 3 7-8",
  health: "M2 12h5l4-9 4 18 3-9h4",
  prepare: "M5 4h14v17H5zM9 2h6v4H9zM9 11h6m-6 5h6",
  restore: "M4 9a9 9 0 1 1 0 7M4 3v6h6M12 8v5l4 2",
  validate: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM7 12l4 4 6-8",
  failback: "M10 4l-7 7 7 7M3 11h12q6 0 6 7v2",
};

function Block({ icon }: { icon: string }) {
  return <svg className={s.block} viewBox="-57 -58 114 94" aria-hidden="true" strokeLinejoin="round">
    <path d="M-52 0 0-24 52 0v9L0 33-52 9Z" fill="#061833" stroke="currentColor"/>
    <path d="M-52 0 0 24 52 0 0-24Z" fill="#153861" stroke="currentColor" strokeWidth="1.45"/>
    <path d="M-52 5 0 29 52 5" fill="none" stroke="currentColor" opacity=".7"/>
    <path d="M-43 0 0 20 43 0 0-20Z" fill="currentColor" opacity=".22"/>
    <path d="M-30-40 0-55 30-40V0L0 15-30 0Z" fill="#103459" stroke="currentColor"/>
    <path d="M-30-40 0-55 30-40 0-25Z" fill="currentColor" opacity=".75"/>
    <path d="M-30-40 0-25V15L-30 0Z" fill="currentColor" opacity=".38"/>
    <path d="M30-40 0-25V15L30 0Z" fill="currentColor" opacity=".17"/>
    <path transform="translate(-21 -37) scale(1.75)" fill="none" stroke="white" strokeWidth="1.58"
      strokeLinecap="round" d={symbols[icon] ?? symbols.catalog}/>
  </svg>;
}

const path = (points: Point[]) => points.slice(1).map((next, i) => ({ from: points[i].id, to: next.id }));
const componentId = (index: number) => "cost-" + index;
const category: Record<string, string> = {
  network: "Connectivity", monitor: "Monitoring", sql: "Database", disk: "Disk storage",
  blob: "Data storage", vm: "Compute", aks: "Cluster", search: "Search",
};

export function operationsDiagram(view: View, props: Props, format: (cost: number) => string): MapView {
  const { model, book, nodes } = props;
  if (view === "workload") {
    const route = props.route ?? trafficRoutes[model.id];
    const source: Point = {
      id: "source", label: route.source, icon: "source", zone: "Origin", tone: gold,
      body: model.purpose, detail: ["First handoff", route.steps[0].action],
    };
    function component(index: number, order?: number): Point {
      const node = nodes[index];
      const step = order !== undefined ? route.steps[order] : undefined;
      const upstream = nodes[node.parent];
      const attached = nodes.filter(item => item.parent === index).map(item => item.label);
      return {
        id: componentId(index), component: index, label: node.label, icon: node.icon,
        zone: step ? step.boundary : category[node.icon] ?? "Supporting service",
        tone: step ? [teal, sky, violet, green, sky][order! % 5] : "#9dd8ff",
        value: node.monthly === null ? "Needs price" : node.monthly === 0 && node.zeroLabel ? node.zeroLabel : format(node.monthly),
        body: step?.action ?? (upstream
          ? "This component is grouped with " + upstream.label + " in the cost breakdown."
          : model.purpose),
        detail: attached.length ? ["Related components", attached.join(" · ")] : undefined,
      };
    }
    const first = [source];
    route.steps.forEach(({ node, via }, i) => {
      // Show the response before the next call. Reusing the price tile here
      // would count the orchestrator twice in the diagram.
      if (via !== undefined) {
        const caller = via === "source" ? source : component(via);
        first.push({
          id: "return-" + i, zone: "Return to", label: caller.label, icon: caller.icon, tone: caller.tone,
          component: caller.component,
          body: "The response returns to " + caller.label + " before the next call to " + nodes[node].label + ".",
          detail: ["Next handoff", route.steps[i].action],
        });
      }
      first.push(component(node, i));
    });
    const transaction = new Set(route.steps.map(step => step.node));
    const second = nodes.flatMap((_, i) => transaction.has(i) ? [] : [component(i)]);
    return {
      text: "Follow the solid line from the origin through each trust boundary." +
        (second.length ? " Dashed lines show related cost components outside this example transaction." : ""),
      first, second, edges: [
        ...path(first),
        // Keep cost-only associations even if a supporting parent (such
        // as Key Vault) sits outside the example request path.
        ...nodes.flatMap(({ parent }, i) =>
          parent < 0 || (transaction.has(i) && transaction.has(parent))
            ? [] : [{ from: componentId(parent), to: componentId(i), dependency: true }]),
      ],
    };
  }

  if (view === "recovery") {
    const exercise: Point = {
      id: "availability", zone: "HA exercise", icon: "health", label: book.availability[0], tone: gold,
      body: book.availability[1], detail: ["Pass condition", book.availability[2]],
    };
    const steps: Point[] = book.recovery.map((step, i) => ({
      id: "dr-" + i, zone: "DR step " + (i + 1), label: ["Prepare", "Restore", "Validate", "Fail back"][i],
      icon: ["prepare", "restore", "validate", "failback"][i], tone: [sky, violet, teal, green][i],
      body: step, detail: ["Recovery budget", book.extra],
    }));
    return {
      text: "Test high availability separately. Follow the arrows through the four disaster recovery steps in order.",
      first: [exercise], second: steps, edges: path(steps),
    };
  }

  const { text, scope, type, action, tone } = {
    security: { text: "Arrows show which controls protect this workload. Select a control to see how to verify it.",
      scope: "Protected workload", type: "Control", action: "Verification", tone: teal },
    audit: { text: "Follow evidence from each source to the audit review. Select a source to see which records to collect and investigate.",
      scope: "Audit review", type: "Source", action: "Investigation", tone: sky },
    governance: { text: "Arrows connect each owner to the workload they oversee. Select an owner to review responsibilities and evidence.",
      scope: "Managed workload", type: "Owner", action: "Review and evidence", tone: violet },
  }[view];
  const sources: Point[] = book[view].map(([label, body, detail], i) => ({
    id: view + "-" + i, zone: type + " " + (i + 1), label, icon: view, tone, body, detail: [action, detail],
  }));
  const hub: Point = view === "audit"
    ? { id: "scope", zone: scope, label: model.title, icon: "audit", tone: teal,
      body: "Match the collected records by time, identity and request ID. Check for missing events and investigate unexpected changes.",
      detail: ["Evidence sources", sources.map(p => p.label).join(" · ")] }
    : { id: "scope", zone: scope, label: model.title, icon: "catalog", tone: sky,
      body: model.purpose, detail: ["Service scope", nodes.map(n => n.label).join(" · ")] };
  return { first: sources, second: [hub], edges: sources.map(p => ({ from: p.id, to: hub.id })), text };
}

type Port = { x: number; y: number; top: number; bottom: number; left: number; right: number; radius: number };
type Wire = Edge & { d: string };

// Independent controls, owners and audit sources converge on distinct points
// at the top of the destination. Wrapped sources use the outer gutters to
// avoid passing through another source and implying a connection between peers.
function toScope(a: Port, b: Port, width: number, sources: Port[]) {
  const bottom = Math.max(...sources.map(p => p.bottom));
  const x = b.left + (sources.indexOf(a) + .5) * (b.right - b.left) / sources.length;
  const y = b.top - 4;
  const mid = (bottom + b.top) / 2;
  if (a.bottom < bottom - 1) {
    const side = a.x < b.x ? -1 : 1;
    return `M${a.x + side * a.radius} ${a.y} H${side < 0 ? 6 : width - 6} V${mid} H${x} V${y}`;
  }
  return `M${a.x} ${a.bottom + 3} V${mid} H${x} V${y}`;
}

// Measure actual buttons after wrapping. Route between the icons in the horizontal
// and vertical gutters so translated names and larger fonts can increase row height.
function measure(root: HTMLElement, edges: Edge[]): Wire[] {
  const ports = new Map<string, Port>();
  const bounds = root.getBoundingClientRect();
  for (const node of root.querySelectorAll<HTMLButtonElement>("button[data-ops-node]")) {
    const block = node.querySelector("svg")!.getBoundingClientRect();
    const rect = node.getBoundingClientRect();
    ports.set(node.dataset.opsNode!, {
      x: block.left - bounds.left + block.width / 2, y: block.top - bounds.top + block.height / 2,
      left: rect.left - bounds.left, right: rect.right - bounds.left,
      top: rect.top - bounds.top, bottom: rect.bottom - bounds.top,
      radius: block.width * .46,
    });
  }
  // In a two-column layout the third source sits in the middle of the
  // next row. Assign ports by actual x coordinate, not by reading order.
  const sources = edges.flatMap(edge => edge.to === "scope" ? ports.get(edge.from) ?? [] : []).sort((a, b) => a.x - b.x);
  return edges.flatMap<Wire>(({ from, to, dependency }) => {
    const a = ports.get(from), b = ports.get(to);
    if (!a || !b) return [];
    if (to === "scope") {
      return [{ from, to, d: toScope(a, b, bounds.width, sources) }];
    }
    const sameRow = a.top === b.top;
    const neighbor = sameRow && Math.abs(a.x - b.x) < (a.right - a.left) * 1.2;
    // The main route wraps like reading order. Let it continue out of the
    // right side and re-enter on the left so it never retraces an earlier hop.
    const wrap = !dependency && !sameRow && a.x > b.x && a.top < b.top;
    const direction = wrap || a.x < b.x ? 1 : -1;
    const start = direction > 0 ? a.right + 8 : a.left - 8;
    const end = direction > 0 ? b.left - 8 : b.right + 8;
    const exit = a.top < b.top ? a.bottom + 11 : a.top - 11;
    const entry = b.top < a.top ? b.bottom + 11 : b.top - 11;
    const outside = a.x + b.x > bounds.width ? bounds.width - 5 : 5;
    const detour = Math.abs(exit - entry) < 1 ? "" : ` H${outside} V${entry}`;
    const ex = b.x - direction * (b.radius + 3);
    const y = b.y + (dependency ? 7 : 0);
    const corner = neighbor ? "" : ` H${start} V${exit}${detour} H${end} V${y}`;
    const d = `M${a.x + direction * a.radius} ${a.y + (dependency ? 7 : 0)}${corner} L${ex} ${y}`;
    return [{ from, to, d, dependency }];
  });
}

type Mode = View | "full";

function scopeText(props: Props, index: number) {
  const node = props.nodes[index];
  return props.profile?.payloads[index] ?? ({
    "Private Link": "Private endpoint access", "Key Vault": "Secret operations",
    "Audit logs": "Additional diagnostics", "Recovery copy": "Additional recovery data",
  } as Record<string,string>)[node.label] ?? "";
}

function RouteArrow({ playing, id, tone }: { playing: boolean; id: number; tone: string }) {
  return <svg aria-hidden="true" width="34" height="18" viewBox="0 0 34 18" className={s.miniArrow}>
    <FlowArrow d="M1 9H32" index={id} playing={playing} color={tone} dotColor="#fff" radius={2.5} duration={1.6}/>
  </svg>;
}

export function OperationsMap(props: Props) {
  const { onSelect, priceLabel = "Component costs", currency = "USD" } = props;
  const { model, profile, book, nodes } = props;
  const [mode, choose] = useState<Mode>(profile ? "full" : "workload");
  const full = mode === "full";
  const view = full ? "workload" : mode;
  const security = mode === "security" && !!profile;
  const [selected, inspect] = useState<string>();
  const [playing, toggle] = useFlowMotion();
  const { money } = useDisplayFormat();
  const chart = operationsDiagram(view, props, n => chargeLabel(n, currency, money));
  const controls = profile ? operationsDiagram("security", props, String).first : [];
  const support: Point[] = [
    {id:"storage", label:"Storage and retention", zone:"Data protection", icon:"blob", tone:green, body:book.data, detail:["Budget separately", book.extra]},
    {id:"evidence", label:"Audit evidence", zone:"Monitoring", icon:"audit", tone:sky, body:"Correlate records from these sources. Collection, retention and alerting may require their own meters."},
    {id:"resilience", label:"Availability and recovery", zone:"HA and DR", icon:"health", tone:gold, body:book.availability[0], detail:["Failover exercise", book.availability[1]]},
  ];
  const detail = [...chart.first, ...chart.second, ...controls, ...support].find(p => p.id === selected);
  const gate = profile?.gates[controls.findIndex(p => p.id === selected)];
  const service = detail?.component === undefined ? undefined : nodes[detail.component];
  const total = nodes.every(node => node.monthly !== null) ? nodes.reduce((sum,n) => sum + n.monthly!, 0) : null;
  const moving = playing && !detail;
  const canvas = useRef<HTMLDivElement>(null);
  const [wires, setWires] = useState<Wire[]>([]);
  const id = useId();
  const connections = JSON.stringify(chart.edges);
  useLayoutEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const links = JSON.parse(connections) as Edge[];
    const update = () => setWires(measure(el, links));
    const observer = new ResizeObserver(update);
    observer.observe(el);
    el.querySelectorAll("button").forEach(item => observer.observe(item));
    update();
    return () => observer.disconnect();
  }, [connections, mode]);
  const tile = (p: Point, index: number) => {
    const node = p.component === undefined ? undefined : nodes[p.component];
    const regions = [...new Set(node?.meters?.map(line => line.region))];
    const isStep = view === "workload" && !chart.second.includes(p);
    return <button type="button" key={p.id} className={s.node} data-ops-node={p.id}
    style={{ "--tone": p.tone } as CSSProperties} aria-haspopup="dialog" onClick={() => inspect(p.id)}>
    <span className={s.zone}><span>{profile && isStep && <span className={s.ordinal}>{index + 1} · {index === 0 ? "Start" : index === chart.first.length - 1 ? "End · " : ""}</span>}{!(profile && isStep && index === 0) && p.zone}</span></span>
    <Block icon={p.icon} />
    <span className={s.title}>{p.label}</span>
    {profile && p.component !== undefined && <span className={s.payload}>{p.id.startsWith("return-") ? "Return to caller" : scopeText(props, p.component)}</span>}
    {p.value && <strong>{p.value}</strong>}
    {profile && p.value && regions.length > 0 && <span className={s.location}>{regions.join(" · ")}</span>}
  </button>;
  };
  const anchor = view === "workload" ? "costs" : view;
  const jump = view === "workload" ? "View cost breakdown" : view === "recovery" ? "Review HA and DR" : "Review " + views[view].toLowerCase();
  const detailsAnchor = detail?.id === "evidence" ? "audit" : detail?.id === "resilience" ? "recovery"
    : detail?.id === "storage" || gate ? "security" : anchor;
  const show = (next:Mode) => { inspect(undefined); choose(next); };
  const securityLanes = profile && <div className={s.lanes} data-expanded={security}>
    {profile.gates.map(([principal,target,rule], i) => {
      const control=controls[i];
      return <button type="button" className={s.gate} key={control.id} data-ops-node={control.id} data-protects={target}
        aria-haspopup="dialog" onClick={()=>inspect(control.id)}>
        <span className={s.actor}><small>1 · Start{security && " · Requester"}</small>{principal}</span>
        <RouteArrow id={i} tone={teal} playing={moving}/>
        <span className={s.policy}><span>2 · {control.label}</span><b>{rule}</b></span>
        <RouteArrow id={i+1} tone={teal} playing={moving}/>
        <span className={s.resource}><small>3 · End{security && " · Enforce on"}</small>{nodes[target].label}</span>
        {security && <span className={s.verification}><b>Access check</b> {control.body}</span>}
      </button>;
    })}
  </div>;
  return <>
    <figure className={s.figure}>
      <figcaption>
        <strong>{profile ? "Architecture and trust boundaries" : "Trust boundaries and operations"}</strong>
        {profile && <span className={s.region}>{regionLabel(model.region)}{model.secondaryRegion && " + " + regionLabel(model.secondaryRegion)}</span>}
        <button type="button" onClick={toggle} aria-label={playing ? "Pause operations flow" : "Play operations flow"}>
          <svg viewBox="0 0 12 12" width="12" height="12" fill="currentColor" aria-hidden="true">
            <path d={playing ? "M2 1h3v10H2zM7 1h3v10H7z" : "M2 1l9 5-9 5z"}/>
          </svg>
          {playing ? "Pause" : "Play"}
        </button>
      </figcaption>
      <div role="group" aria-label="Operations view" className={s.views}>
        {profile && <button type="button" aria-controls={id} data-ops-view="full" aria-pressed={full} onClick={() => show("full")}>Full architecture</button>}
        {(Object.keys(views) as View[]).map(tab =>
          <button key={tab} type="button" aria-controls={id} data-ops-view={tab} aria-pressed={mode === tab}
            onClick={() => show(tab)}>{views[tab]}</button>)}
      </div>
      <div id={id}>
        <div className={s.note} aria-live="polite">{full
          ? "Blue arrows trace the transaction. Dashed links group supporting costs. Select a component for its region, meters and access checks."
          : security ? "Follow each request through its access check to the protected resource. Select a path to see how to test denial." : chart.text}</div>
        {security ? securityLanes : <>
        <div ref={canvas} className={s.canvas} role="group" aria-label={views[view] + " · " + props.model.title}>
          <svg aria-hidden="true" className={s.routes}>
            {wires.map(({ from, to, d, dependency }, i) =>
              <g key={from + "-" + to} data-flow-from={dependency ? undefined : from} data-flow-to={dependency ? undefined : to} strokeLinejoin="round" strokeLinecap="round" fill="none">
                <path d={d} stroke="#8bd4ff" strokeWidth="7" opacity=".13"/>
                {dependency
                  ? <path d={d} stroke="#9db5d4" strokeDasharray="4 5" strokeWidth="1.6"/>
                  : <FlowArrow d={d} color="#8eeaff" strokeWidth={1.6} arrowSize={9} dotColor="#fff"
                    index={i} radius={3} duration={2.8} playing={playing && !detail}/>}
              </g>)}
          </svg>
          <div className={s.band}>{chart.first.map(tile)}</div>
          {!!chart.second.length && <div className={s.band} data-destination={chart.second[0].id}>{chart.second.map(tile)}</div>}
        </div>
        </>}
        {props.network && (full || security || mode === "audit") &&
          <NetworkMap dark plan={props.network} compareHref="#control-plan" nodes={nodes} playing={moving} ingestion={props.ingestion}
            section={security ? "paths" : mode === "audit" ? "signals" : undefined}/>}
        {full && <>
          <div className={s.sectionHead}><b>Security flow</b><span>Requester → Access check → Protected resource</span></div>
          {securityLanes}
          {model.diskScope && <div className={s.caution}><b>OS disk coverage</b> {model.diskScope}</div>}
          {model.sqlScope && <div className={s.caution}><b>SQL coverage</b> {model.sqlScope}</div>}
          <div className={s.support}>{support.map(p => <button key={p.id} type="button" aria-haspopup="dialog" onClick={()=>inspect(p.id)}>
            <span>{p.label}</span><small>{p.id==="storage" ? "Data lifecycle and copies" : p.id==="evidence" ? book.audit.map(a=>a[0]).join(" · ") : "Failure test and recovery order"}</small>
          </button>)}</div>
        </>}
        {mode === "workload" && profile && <ol className={s.sequence}>
          {chart.first.map(p => <li key={p.id}><b>{p.label}</b> {p.body}</li>)}
        </ol>}
        {mode === "workload" && profile && <div className={s.caution}><b>Durable data</b> {book.data}</div>}
        {mode === "workload" && profile && chart.second.length > 0 && <div className={s.caution}>
          <b>Supporting connections</b>
          {nodes.map((node,i) => {
            const parent = nodes[node.parent];
            if (!parent || !chart.edges.some(e => e.dependency && e.to === componentId(i))) return null;
            const [from, to] = node.reverse ? [node, parent] : [parent, node];
            return <p key={i}><b>{from.label} → {to.label}</b> {scopeText(props, i)}</p>;
          })}
        </div>}
        {security && <div className={s.caution}>
          <b>Audit and response</b>
          {book.audit.map(([source,collect],i)=><p key={i}><b>{source}</b> {collect}</p>)}
          <a href="#audit">Review audit queries →</a>
        </div>}
      </div>
      <div className={s.foot}>
        {full && <strong>{total === null ? "Awaiting complete rates" : chargeLabel(total,currency,money) + (total ? " / month" : "")}</strong>}
        <span>{full ? priceLabel + " · Only the listed meters are included." : view === "workload" ? priceLabel + " · " + currency + " per month. Select a service to inspect its charges." :
          "Only items listed in the cost breakdown are priced. Check additional services separately."}</span>
        <a href={"#" + anchor}>{jump} →</a>
      </div>
    </figure>
    {detail && <Dialog open title={detail.label} onClose={() => inspect(undefined)}>
      <div className={s.inspect}>
        <strong>{detail.zone}{detail.value && " · " + detail.value + (service?.monthly ? " / month" : "")}</strong>
        <p>{detail.body}</p>
        {detail.detail && <><h3>{detail.detail[0]}</h3><p>{detail.detail[1]}</p></>}
        {gate && <><h3>Enforcement point</h3><p>{gate[0]} · {gate[2]} · {nodes[gate[1]].label}</p></>}
        {detail.id === "evidence" && book.audit.map(([title,text])=><div key={title}><h3>{title}</h3><p>{text}</p></div>)}
        {detail.id === "resilience" && <><h3>Recovery sequence</h3><ol>{book.recovery.map(item=><li key={item}>{item}</li>)}</ol><p>{book.extra}</p></>}
        {service && <>
          {profile && detail.component !== undefined && <><h3>Data or operation</h3><p>{scopeText(props, detail.component)}</p></>}
          {profile?.gates.map(([actor,target,rule],i)=>target===detail.component && <div key={i}>
             <h3>{actor} · {rule}</h3><p>{book.security[i][1]}</p>
          </div>)}
          {service.meters?.map(line=><div key={line.role} className={s.meter}>
            <b>{line.role} · {chargeLabel(line.monthly, currency, money, line.zeroLabel)}{line.monthly !== 0 && "/mo"}</b>
            <span>{line.region}{line.detail && " · " + line.detail}</span>
            <span><QuoteFormula parts={line.usageParts} currency={currency} fallback={line.usage}/></span>
          </div>)}
        </>}
        <a className="btn primary" href={"#" + detailsAnchor} onClick={() => {
          if (detail.component !== undefined) onSelect(detail.component);
          inspect(undefined);
        }}>{detail.component !== undefined ? "View component costs" : detailsAnchor === anchor ? jump : "Review " + (detailsAnchor === "recovery" ? "HA and DR" : detailsAnchor)}</a>
      </div>
    </Dialog>}
  </>;
}
