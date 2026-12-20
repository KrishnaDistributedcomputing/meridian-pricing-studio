"use client";

import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { lineAmount, type DemoArchitecture, type DemoModel } from "@/lib/demo/architectures";
import { useDisplayFormat } from "@/lib/display-client";
import { Icon } from "./calculator/icons";
import { FlowDot, useFlowMotion } from "./flow-motion";
import styles from "./sample-flow.module.css";

const colors = {
  network: "#c06617", vm: "#146fcb", app: "#146fcb", aks: "#146fcb",
  disk: "#008172", blob: "#008172", sql: "#8851c5",
};

type Node = {
  role: string;
  icon: keyof typeof colors;
  column: number;
  row: number;
  from?: string;
  label?: string;
};

// Use the bill's role names so a change in line order cannot change a connection or price.
// Each parent precedes its children for the compact tree layout and screen readers.
const layouts: Record<string, Node[]> = {
  web: [
    { role: "Load balancer", icon: "network", column: 1, row: 2 },
    { role: "App tier", icon: "app", column: 2, row: 2, from: "Load balancer" },
    { role: "PostgreSQL Flexible Server", icon: "sql", column: 3, row: 1, from: "App tier" },
    { role: "Data disks", icon: "disk", column: 3, row: 2, from: "App tier" },
    { role: "Outbound egress", icon: "network", column: 3, row: 3, from: "App tier" },
  ],
  aks: [
    { role: "Cluster charge", label: "AKS control plane", icon: "aks", column: 1, row: 2 },
    { role: "System pool", icon: "vm", column: 2, row: 1, from: "Cluster charge" },
    { role: "User pool", icon: "vm", column: 2, row: 2, from: "Cluster charge" },
    { role: "Managed Redis", icon: "sql", column: 3, row: 1, from: "User pool" },
    { role: "Persistent volumes", icon: "disk", column: 3, row: 2, from: "User pool" },
    { role: "Outbound egress", icon: "network", column: 3, row: 3, from: "User pool" },
  ],
  ai: [
    { role: "Orchestration", icon: "app", column: 1, row: 2 },
    { role: "GPU inference", icon: "vm", column: 2, row: 1, from: "Orchestration" },
    { role: "Private endpoints", icon: "network", column: 2, row: 2, from: "Orchestration" },
    { role: "Corpus storage", icon: "blob", column: 3, row: 2, from: "Private endpoints" },
    { role: "Outbound egress", icon: "network", column: 2, row: 3, from: "Orchestration" },
  ],
  data: [
    { role: "Cassandra workers", icon: "sql", column: 1, row: 2 },
    { role: "Analytics lake", icon: "blob", column: 2, row: 1, from: "Cassandra workers" },
    { role: "Data disks", icon: "disk", column: 2, row: 2, from: "Cassandra workers" },
    { role: "Cross-region backup", icon: "network", column: 2, row: 3, from: "Cassandra workers" },
  ],
};

type Wire = { d: string; x: number; y: number; color: string };

function connection(source: HTMLElement, target: HTMLElement, node: Node): Wire {
  const x = target.offsetLeft - 4;
  const y = target.offsetTop + target.offsetHeight / 2;
  const right = source.offsetLeft + source.offsetWidth;
  const color = colors[node.icon];
  if (x > right) {
    const mid = (right + x) / 2;
    const start = source.offsetTop + source.offsetHeight / 2 + (node.row - 2) * 10;
    return { d: `M${right} ${start} C${mid} ${start} ${mid} ${y} ${x} ${y}`, x, y, color };
  }
  // When narrow, branch from the underside of the parent along the tree's left gutter.
  const left = source.offsetLeft + 32 - node.row * 9;
  const bottom = source.offsetTop + source.offsetHeight;
  return { d: `M${left} ${bottom} V${y - 8} Q${left} ${y} ${left + 8} ${y} H${x}`, x, y, color };
}

export function SampleFlow({ architecture, model }: { architecture: DemoArchitecture; model: DemoModel }) {
  const { money } = useDisplayFormat();
  const [playing, toggle] = useFlowMotion();
  const graph = useRef<HTMLDivElement>(null);
  const [wires, setWires] = useState<Wire[]>([]);
  const nodes = layouts[architecture.id];

  useLayoutEffect(() => {
    const container = graph.current;
    if (!container) return;
    const cards = Array.from(container.querySelectorAll<HTMLElement>("[data-role]"));
    const byRole = new Map(cards.map(card => [card.dataset.role, card]));
    function draw() {
      setWires(nodes.flatMap(node => {
        const source = node.from && byRole.get(node.from);
        const target = byRole.get(node.role);
        return source && target ? [connection(source, target, node)] : [];
      }));
    }
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(container);
    cards.forEach(card => observer.observe(card));
    return () => observer.disconnect();
  }, [nodes]);

  if (!nodes) return null;
  const columns = Math.max(...nodes.map(node => node.column));
  const plan = model === "payg" ? "PAYG" : model === "year-1" ? "1-year RI" : "3-year RI";
  return (
    <figure className={styles.figure} aria-label={`Sample flow for ${architecture.title}`}>
      <figcaption>
        <span><strong>Sample flow</strong> · {plan} · USD/month</span>
        <button type="button" onClick={toggle}>{playing ? "Pause flow" : "Play flow"}</button>
      </figcaption>
      <div className={styles.graph} ref={graph} style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
        <svg className={styles.wires} aria-hidden="true">
          {wires.map(({ d, x, y, color }, i) => (
            <g key={i} style={{ "--route": color } as CSSProperties}>
              <path d={d} stroke="currentColor" strokeWidth="1.6" fill="none" />
              <path d={`M${x - 6} ${y - 4} l7 4 -7 4 Z`} fill="currentColor" />
              <FlowDot d={d} playing={playing} color="currentColor" index={i} />
            </g>
          ))}
        </svg>
        {nodes.map(({ role, icon, column, row, label, from }) => {
          const line = architecture.lines.find(item => item.role === role);
          if (!line) return null;
          const source = nodes.find(item => item.role === from);
          return (
            <div key={role} data-role={role} className={styles.node}
              style={{ "--route": colors[icon], "--level": column - 1, gridColumn: column, gridRow: row } as CSSProperties}>
              <Icon name={icon} size={23} />
              <span>
                {source && <span className={styles.sr}>From {source.label ?? source.role} to </span>}
                <strong>{label ?? role}</strong>
                <span className={styles.price}>{money(lineAmount(line, model), "USD")}</span>
              </span>
            </div>
          );
        })}
      </div>
    </figure>
  );
}
