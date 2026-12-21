"use client";

import Link from "next/link";
import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useDisplayFormat } from "@/lib/display-client";
import { chargeLabel } from "@/lib/architecture/charge-label";
import { trafficRoutes, type TrafficRoute } from "@/lib/architecture/routes";
import type { NetworkPlan } from "@/lib/architecture/network/types";
import { NetworkMap } from "./network-map";
import { Icon } from "./calculator/icons";
import { branchPath, FlowArrow, useFlowMotion } from "./flow-motion";
import styles from "./design-map.module.css";

type Component = { label: string; icon: string; parent: number; reverse?: boolean; monthly: number | null; zeroLabel?: string };
type Props = {
  network?: NetworkPlan; ingestion?: boolean;
  route?: TrafficRoute; designId?: string; operationsHref?: string;
  nodes: Component[]; selected: number | null; onSelect: (index: number) => void; currency: string;
};

const colors: Record<string, string> = {
  network: "#bd5b16", vm: "#116dc4", app: "#116dc4", aks: "#6750bc", sql: "#8053b6",
  disk: "#00806f", blob: "#00806f", monitor: "#ab4b66", search: "#007b8e", catalog: "#53658c",
};

type Cell = { index: number; level: number; row: number; span: number; sibling: number; count: number };

// Every leaf gets one row. Its ancestors span just the rows of their own subtree.
// Depth-first DOM order also puts each branch together when stacked or read aloud.
function layout(nodes: Component[]) {
  const children = nodes.map(() => [] as number[]);
  nodes.forEach(({ parent }, i) => children[parent]?.push(i));
  const cells: Cell[] = [];
  let row = 1;
  function visit(index: number, level: number, sibling: number, count: number) {
    const cell = { index, level, row, span: 1, sibling, count };
    cells.push(cell);
    if (!children[index].length) row++;
    else children[index].forEach((child, n, all) => visit(child, level + 1, n, all.length));
    cell.span = row - cell.row;
  }
  nodes.forEach(({ parent }, index) => { if (parent < 0) visit(index, 0, 0, 1); });
  // Reserve a full arrowhead's width for each inbound lane on a narrow screen.
  const clearance = Math.max(0, ...cells.map(cell => 21 + (cell.count - 1) * (nodes[cell.index].reverse ? 9 : 5)));
  return { cells, columns: 1 + Math.max(0, ...cells.map(cell => cell.level)), clearance };
}

type Wire = { index: number; d: string };

export function DesignMap(props: Props) {
  const { nodes, currency, designId, selected, onSelect } = props;
  const [playing, toggle] = useFlowMotion();
  const [trace, setTrace] = useState(false);
  const route = props.route ?? (designId ? trafficRoutes[designId] : undefined);
  if (!nodes.length) return null;
  function view(next: boolean) {
    // A filtered charge must never point to an invisible service.
    if (next && route && selected !== null && !route.steps.some(s => s.node === selected)) onSelect(selected);
    setTrace(next);
  }
  return (
    <figure className={styles.map}>
      <figcaption>
        {route ? <div role="group" className={styles.modes} aria-label="Diagram view">
          <button type="button" aria-pressed={!trace} onClick={() => view(false)}>Component dependencies</button>
          <button type="button" aria-pressed={trace} onClick={() => view(true)}>Traffic flow</button>
        </div> : <strong>Component dependencies</strong>}
        <span>{currency}/month</span>
        <button type="button" className={styles.toggle} onClick={toggle}>
          <svg viewBox="0 0 12 12" width="12" height="12" fill="currentColor" aria-hidden="true">
            <path d={playing ? "M2 1h3v10H2zM7 1h3v10H7z" : "M2 1l9 5-9 5z"} />
          </svg>
          {playing ? "Pause flow" : "Play flow"}
        </button>
        {props.operationsHref && <Link className={styles.operations} href={props.operationsHref} prefetch={false}>
          Explore this architecture and its operating controls →
        </Link>}
      </figcaption>
      {trace && route ? <TrafficPath {...props} route={route} playing={playing} /> : <Dependencies {...props} route={route} playing={playing} />}
      {props.network && <NetworkMap plan={props.network} compareHref={designId ? "/architectures/" + designId + "#control-plan" : undefined} nodes={nodes} playing={playing} ingestion={props.ingestion}/>}
    </figure>
  );
}

// Keep the source and each response in the same order as the operations diagram.
// A returned result visits its caller again without creating another cost tile.
function transaction(route: TrafficRoute) {
  return route.steps.flatMap(step => {
    const call = { node: step.node, boundary: step.boundary, action: step.action, returned: false };
    return step.via === undefined ? [call] : [
      { node: step.via, boundary: "Return", action: "Receive the result before the next call.", returned: true }, call,
    ];
  });
}

// Trace one representative route. The full tree also contains management,
// storage and monitoring links that do not all carry application traffic.
function TrafficPath({ route, nodes, selected, onSelect, currency, playing }: Props & { route: TrafficRoute; playing: boolean }) {
  const { money } = useDisplayFormat();
  const hops = transaction(route);
  return <div className={styles.trace}>
    <div className={styles.origin}><span>1 · Start</span><strong>{route.source}</strong></div>
    <ol className={styles.route} aria-label="Traffic flow and security boundaries">
      {hops.map(({ node, boundary, action, returned }, i) => {
        const { label, icon, monthly } = node === "source" ? { label: route.source, icon: "network", monthly: null } : nodes[node];
        return <li key={i} style={{ "--route": colors[icon] } as CSSProperties}>
          <svg width="26" height="14" viewBox="0 0 26 14" aria-hidden="true">
            <FlowArrow d="M0 7H25" color="currentColor" index={i} playing={playing} radius={3} duration={1.8} />
          </svg>
          {returned || node === "source" ? <div className={styles.step}>
            <span className={styles.boundary}>{i + 2} · Return</span>
            <span className={styles.service}><Icon name={icon} size={20}/><strong>{label}</strong></span>
            <span className={styles.action}>{action}</span>
          </div> : <button type="button" className={styles.step} data-component={node} aria-pressed={selected === node}
            onClick={() => onSelect(node)}>
            <span className={styles.boundary}>{i + 2} · {i === hops.length - 1 && "End · "}{boundary}</span>
            <span className={styles.service}><Icon name={icon} size={20} /><strong>{label}</strong></span>
            <span className={styles.action}>{action}</span>
            <b>{chargeLabel(monthly, currency, money, nodes[node].zeroLabel)}</b>
          </button>}
        </li>;
      })}
    </ol>
    <p>Example path through the design. Select a service to inspect its monthly charges. The total includes services outside this path.</p>
  </div>;
}

function Dependencies({ nodes, route, selected, onSelect, currency, playing }: Props & { playing: boolean }) {
  const { money } = useDisplayFormat();
  const { cells, columns, clearance } = useMemo(() => layout(nodes), [nodes]);
  const hops = route ? transaction(route) : [];
  const graph = useRef<HTMLDivElement>(null);
  const [wires, setWires] = useState<Wire[]>([]);
  useLayoutEffect(() => {
    const container = graph.current;
    if (!container) return;
    const cards = new Map(Array.from(container.querySelectorAll<HTMLElement>("[data-component]"),
      card => [Number(card.dataset.component), card]));
    function draw() {
      setWires(cells.flatMap(cell => {
        const source = cards.get(nodes[cell.index].parent);
        const target = cards.get(cell.index);
        return source && target ? [{
          index: cell.index, d: branchPath(source, target, cell.sibling, cell.count, nodes[cell.index].reverse),
        }] : [];
      }));
    }
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(container);
    cards.forEach(card => observer.observe(card));
    return () => observer.disconnect();
  }, [cells, nodes]);

  return (
    <>
    {route && <div className={styles.key}>
      <span>1 · Start</span> {route.source}
      <span aria-hidden="true">→</span>
      <span>{hops.length + 1} · End</span> {nodes[route.steps.at(-1)!.node].label}
    </div>}
    <div ref={graph} className={styles.graph} style={{ "--columns": columns, "--clearance": clearance + "px" } as CSSProperties}
      data-columns={columns} role="group" aria-label="Select a component to view its costs">
      <svg className={styles.wires} aria-hidden="true">
        {wires.map(({ index, d }) => {
          const node = nodes[index];
          if (!node) return null;
          const active = node.parent === selected || index === selected;
          return (
            <g key={index} style={{ "--route": colors[node.icon] } as CSSProperties}
              data-flow-from={node.reverse ? index : node.parent} data-flow-to={node.reverse ? node.parent : index}>
              <FlowArrow d={d} playing={playing} color="currentColor" index={index} strokeWidth={active ? 2.1 : 1.5} />
            </g>
          );
        })}
      </svg>
      {cells.map(({ index, level, row, span }) => {
        const { label, icon, monthly, parent, reverse } = nodes[index];
        const visits = hops.flatMap((hop, i) => hop.node === index ? [i + 2] : []);
        return (
          <button key={index} type="button" data-component={index} className={styles.node}
            aria-pressed={selected === index} onClick={() => onSelect(index)}
            style={{ "--route": colors[icon], "--level": level, gridColumn: level + 1, gridRow: `${row} / span ${span}` } as CSSProperties}>
            <span className={styles.icon}><Icon name={icon} size={21} /></span>
            <span>
              {visits.length > 0 && <span className={styles.number}>{visits.join(" / ")}</span>}
              <span className={styles.name}>{label}</span>
              <span className={styles.price}>{chargeLabel(monthly, currency, money, nodes[index].zeroLabel)}</span>
              {parent >= 0 && <span className={styles.sr}>{reverse ? "Linked to " : "Linked from "}{nodes[parent].label}</span>}
            </span>
          </button>
        );
      })}
    </div>
    </>
  );
}
