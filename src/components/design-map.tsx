"use client";

import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useDisplayFormat } from "@/lib/display-client";
import { Icon } from "./calculator/icons";
import { FlowDot, useFlowMotion } from "./flow-motion";
import styles from "./design-map.module.css";

type Component = { label: string; icon: string; parent: number; monthly: number | null };
type Props = { nodes: Component[]; selected: number | null; onSelect: (index: number) => void; currency: string };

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
  return { cells, columns: 1 + Math.max(0, ...cells.map(cell => cell.level)) };
}

type Wire = { index: number; x: number; y: number; d: string };

function wire(source: HTMLElement, target: HTMLElement, { index, sibling, count }: Cell): Wire {
  const x = target.offsetLeft - 4;
  const y = target.offsetTop + target.offsetHeight / 2;
  const right = source.offsetLeft + source.offsetWidth;
  if (x > right) {
    const mid = (right + x) / 2;
    const start = source.offsetTop + source.offsetHeight * 0.5 + (sibling - (count - 1) * 0.5) * 10;
    return { index, x, y, d: `M${right} ${start} C${mid} ${start} ${mid} ${y} ${x} ${y}` };
  }
  // On phones, leave a separate lane for each sibling in the parent's gutter.
  const step = (target.offsetLeft - source.offsetLeft - 18) / Math.max(1, count - 1);
  const left = source.offsetLeft + 5 + (count - 1 - sibling) * step;
  const bottom = source.offsetTop + source.offsetHeight;
  return { index, x, y, d: `M${left} ${bottom} V${y - 5} Q${left} ${y} ${left + 5} ${y} H${x}` };
}

export function DesignMap({ nodes, selected, onSelect, currency }: Props) {
  const { money } = useDisplayFormat();
  const [playing, toggle] = useFlowMotion();
  const { cells, columns } = useMemo(() => layout(nodes), [nodes]);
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
        return source && target ? [wire(source, target, cell)] : [];
      }));
    }
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(container);
    cards.forEach(card => observer.observe(card));
    return () => observer.disconnect();
  }, [cells, nodes]);

  if (!nodes.length) return null;
  return (
    <figure className={styles.map}>
      <figcaption>
        <span><strong>Component dependencies</strong> · {currency}/month</span>
        <button type="button" className={styles.toggle} onClick={toggle}>
          <svg viewBox="0 0 12 12" width="12" height="12" fill="currentColor" aria-hidden="true">
            <path d={playing ? "M2 1h3v10H2zM7 1h3v10H7z" : "M2 1l9 5-9 5z"} />
          </svg>
          {playing ? "Pause flow" : "Play flow"}
        </button>
      </figcaption>
      <div ref={graph} className={styles.graph} style={{ "--columns": columns } as CSSProperties}
        data-columns={columns} role="group" aria-label="Select a component to view its costs">
        <svg className={styles.wires} aria-hidden="true">
          {wires.map(({ index, x, y, d }) => {
            const node = nodes[index];
            if (!node) return null;
            const active = node.parent === selected || index === selected;
            return (
              <g key={index} style={{ "--route": colors[node.icon] } as CSSProperties}>
                <path d={d} fill="none" stroke="currentColor" strokeWidth={active ? 2.1 : 1.5} />
                <path d={`M${x - 6} ${y - 4} l7 4 -7 4 Z`} fill="currentColor" />
                <FlowDot d={d} playing={playing} color="currentColor" index={index} />
              </g>
            );
          })}
        </svg>
        {cells.map(({ index, level, row, span }) => {
          const { label, icon, monthly, parent } = nodes[index];
          return (
            <button key={index} type="button" data-component={index} className={styles.node}
              aria-pressed={selected === index} onClick={() => onSelect(index)}
              style={{ "--route": colors[icon], "--level": level, gridColumn: level + 1, gridRow: `${row} / span ${span}` } as CSSProperties}>
              <span className={styles.icon}><Icon name={icon} size={21} /></span>
              <span>
                <span className={styles.name}>{label}</span>
                <span className={styles.price}>{monthly === null ? "Needs price" : money(monthly, currency)}</span>
                {parent >= 0 && <span className={styles.sr}>Linked from {nodes[parent].label}</span>}
              </span>
            </button>
          );
        })}
      </div>
    </figure>
  );
}
