"use client";

import { useId, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { trafficRoutes, type TrafficRoute } from "@/lib/architecture/routes";
import type { Runbook } from "@/lib/architecture/runbooks/types";
import type { CostModel } from "@/lib/cost-models/types";
import { useDisplayFormat } from "@/lib/display-client";
import { FlowDot, useFlowMotion } from "./flow-motion";
import { Dialog } from "./ui";
import s from "./operations-map.module.css";

const views = {
  workload: "Workload", security: "Security", audit: "Audit trail",
  governance: "Governance", recovery: "HA and DR",
};
type View = keyof typeof views;
type Props = {
  model: CostModel;
  book: Runbook;
  nodes: { label: string; icon: string; parent: number; monthly: number | null }[];
  onSelect: (index: number) => void;
  route?: TrafficRoute;
  priceLabel?: string;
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

function diagram(view: View, props: Props, format: (cost: number) => string): MapView {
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
        value: node.monthly === null ? "Needs price" : format(node.monthly),
        body: step?.action ?? (upstream
          ? "This component is grouped with " + upstream.label + " in the cost breakdown."
          : model.purpose),
        detail: attached.length ? ["Related components", attached.join(" · ")] : undefined,
      };
    }
    const first = [source, ...route.steps.map(({ node }, i) => component(node, i))];
    const second = nodes.flatMap((_, i) => first.some(p => p.component === i) ? [] : [component(i)]);
    return {
      text: "Follow the solid line from the origin through each trust boundary." +
        (second.length ? " Dashed lines show related cost components outside this example transaction." : ""),
      first, second, edges: [
        ...path(first),
        ...second.flatMap(item => {
          const parent = nodes[item.component!].parent;
          return parent < 0 ? [] : [{ from: componentId(parent), to: item.id, dependency: true }];
        }),
      ],
    };
  }

  if (view === "recovery") {
    const first: Point[] = [{
      id: "availability", zone: "HA exercise", icon: "health", label: "Test the failure", tone: gold,
      body: book.availability[1], detail: ["Pass condition", book.availability[2]],
    }, ...book.recovery.map((step, i) => ({
      id: "dr-" + i, zone: "DR step " + (i + 1), label: ["Prepare", "Restore", "Validate", "Fail back"][i],
      icon: ["prepare", "restore", "validate", "failback"][i], tone: [sky, violet, teal, green][i],
      body: step, detail: ["Recovery budget", book.extra] as [string, string],
    }))];
    return { text: "Test scenario · " + book.availability[0], first, second: [], edges: path(first) };
  }

  const { text, scope, type, action, tone } = {
    security: { text: "Trace each control to the workload it protects. Select a control to see how to verify it.",
      scope: "Protected workload", type: "Control", action: "Verification", tone: teal },
    audit: { text: "Follow the evidence generated by this workload. Select a source to check what to collect and investigate.",
      scope: "Audit scope", type: "Evidence", action: "Investigation", tone: sky },
    governance: { text: "See who approves and reviews changes. Select an owner to inspect responsibilities and evidence.",
      scope: "Managed workload", type: "Owner", action: "Review and evidence", tone: violet },
  }[view];
  const hub: Point = { id: "scope", zone: scope, label: model.title, icon: "catalog", tone: sky,
    body: model.purpose, detail: ["Service scope", nodes.map(n => n.label).join(" · ")] };
  const second: Point[] = book[view].map(([label, body, detail], i) => ({
    id: view + "-" + i, zone: type + " " + (i + 1), label, icon: view, tone, body, detail: [action, detail],
  }));
  const edges = second.map(p => view === "audit" ? { from: hub.id, to: p.id } : { from: p.id, to: hub.id });
  return { first: [hub], second, edges, text };
}

type Port = { x: number; y: number; top: number; bottom: number; left: number; right: number; radius: number };
type Wire = { d: string; dependency?: boolean; arrow: string; key: string };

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
      left: rect.left - bounds.left - 8, right: rect.right - bounds.left + 8,
      top: rect.top - bounds.top - 11, bottom: rect.bottom - bounds.top + 11,
      radius: block.width * .46,
    });
  }
  return edges.flatMap(({ from, to, dependency }) => {
    const a = ports.get(from), b = ports.get(to);
    if (!a || !b) return [];
    const sameRow = a.top === b.top;
    const neighbor = sameRow && Math.abs(a.x - b.x) < (a.right - a.left) * 1.2;
    // The main route wraps like reading order. Let it continue out of the
    // right side and re-enter on the left so it never retraces an earlier hop.
    const wrap = !dependency && !sameRow && a.x > b.x && a.top < b.top && from !== "scope";
    const direction = wrap || a.x < b.x ? 1 : -1;
    const start = direction > 0 ? a.right : a.left;
    const end = direction > 0 ? b.left : b.right;
    const exit = a.top < b.top ? a.bottom : a.top;
    const entry = b.top < a.top ? b.bottom : b.top;
    const outside = a.x + b.x > bounds.width ? bounds.width - 5 : 5;
    const detour = Math.abs(exit - entry) < 1 ? "" : ` H${outside} V${entry}`;
    const ex = b.x - direction * (b.radius + 3);
    const y = b.y + (dependency ? 7 : 0);
    const corner = neighbor ? "" : ` H${start} V${exit}${detour} H${end} V${y}`;
    const d = `M${a.x} ${a.y + (dependency ? 7 : 0)}${corner} L${ex} ${y}`;
    const arrow = `M${ex - direction * 6} ${y - 3}l${direction * 6} 3 ${-direction * 6} 3`;
    return [{ d, dependency, arrow, key: from + "-" + to }];
  });
}

export function OperationsMap(props: Props) {
  const { onSelect, priceLabel = "Component costs" } = props;
  const [view, choose] = useState<View>("workload");
  const [selected, inspect] = useState<string>();
  const [playing, toggle] = useFlowMotion();
  const { money } = useDisplayFormat();
  const chart = diagram(view, props, n => money(n, "USD"));
  const detail = [...chart.first, ...chart.second].find(p => p.id === selected);
  const canvas = useRef<HTMLDivElement>(null);
  const [wires, setWires] = useState<Wire[]>([]);
  const id = useId();
  const connections = JSON.stringify(chart.edges);
  useLayoutEffect(() => {
    const el = canvas.current!;
    const links = JSON.parse(connections) as Edge[];
    const update = () => setWires(measure(el, links));
    const observer = new ResizeObserver(update);
    observer.observe(el);
    el.querySelectorAll("button").forEach(item => observer.observe(item));
    update();
    return () => observer.disconnect();
  }, [connections, view]);
  const tile = (p: Point) => <button type="button" key={p.id} className={s.node} data-ops-node={p.id}
    style={{ "--tone": p.tone } as CSSProperties} aria-haspopup="dialog" onClick={() => inspect(p.id)}>
    <span className={s.zone}><span>{p.zone}</span></span>
    <Block icon={p.icon} />
    <span className={s.title}>{p.label}</span>
    {p.value && <strong>{p.value}</strong>}
  </button>;
  const anchor = view === "workload" ? "costs" : view;
  const jump = view === "workload" ? "View cost breakdown" : view === "recovery" ? "Review HA and DR" : "Review " + views[view].toLowerCase();
  return <>
    <figure className={s.figure}>
      <figcaption>
        <strong>Trust boundaries and operations</strong>
        <button type="button" onClick={toggle} aria-label={playing ? "Pause operations flow" : "Play operations flow"}>
          <svg viewBox="0 0 12 12" width="12" height="12" fill="currentColor" aria-hidden="true">
            <path d={playing ? "M2 1h3v10H2zM7 1h3v10H7z" : "M2 1l9 5-9 5z"}/>
          </svg>
          {playing ? "Pause" : "Play"}
        </button>
      </figcaption>
      <div role="group" aria-label="Operations view" className={s.views}>
        {(Object.keys(views) as View[]).map(tab =>
          <button key={tab} type="button" aria-controls={id} data-ops-view={tab} aria-pressed={view === tab}
            onClick={() => choose(tab)}>{views[tab]}</button>)}
      </div>
      <div id={id}>
        <div className={s.note} aria-live="polite">{chart.text}</div>
        <div ref={canvas} className={s.canvas} role="group" aria-label={views[view] + " · " + props.model.title}>
          <svg aria-hidden="true" className={s.routes}>
            {wires.map(({ d, dependency, arrow, key }, i) => <g key={key} strokeLinejoin="round" strokeLinecap="round" fill="none">
              <path d={d} stroke="#8bd4ff" strokeWidth="7" opacity=".13"/>
              <path d={d} stroke={dependency ? "#9db5d4" : "#8eeaff"} strokeDasharray={dependency ? "4 5" : undefined} strokeWidth="1.6"/>
              {!dependency && <>
                <path d={arrow} stroke="#adf5ff" strokeWidth="2"/>
                <FlowDot d={d} color="#fff" index={i} radius={3} duration={2.8} playing={playing && !detail}/>
              </>}
            </g>)}
          </svg>
          <div className={s.band}>{chart.first.map(tile)}</div>
          {!!chart.second.length && <div className={s.band}>{chart.second.map(tile)}</div>}
        </div>
      </div>
      <div className={s.foot}>
        <span>{view === "workload" ? priceLabel + " · USD per month. Select a service to inspect its charges." :
          "Only items listed in the cost breakdown are priced. Check additional services separately."}</span>
        <a href={"#" + anchor}>{jump} →</a>
      </div>
    </figure>
    {detail && <Dialog open title={detail.label} onClose={() => inspect(undefined)}>
      <div className={s.inspect}>
        <strong>{detail.zone}{detail.value && " · " + detail.value + " / month"}</strong>
        <p>{detail.body}</p>
        {detail.detail && <><h3>{detail.detail[0]}</h3><p>{detail.detail[1]}</p></>}
        <a className="btn primary" href={"#" + anchor} onClick={() => {
          if (detail.component !== undefined) onSelect(detail.component);
          inspect(undefined);
        }}>{detail.component !== undefined ? "View component costs" : jump}</a>
      </div>
    </Dialog>}
  </>;
}
