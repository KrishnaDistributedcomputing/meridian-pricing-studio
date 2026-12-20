"use client";

import { useEffect, useRef, useState } from "react";
import { useDisplayFormat } from "@/lib/display-client";
import type { EstimateDocument, SheetCost } from "@/lib/pricing/types";
import { FlowDot, useFlowMotion } from "./flow-motion";
import styles from "./cost-diagram.module.css";

const HUES = ["#0078d4", "#8764b8", "#038387", "#ca5010", "#107c10", "#c239b3", "#4f6bed", "#986f0b"];

/** Groups lines into tiers, keeping the order their groups first appear in the sheet. */
export function diagramTiers(doc: EstimateDocument, cost: SheetCost) {
  const tiers = new Map<string, { name: string; total: number; nodes: { id: string; role: string; service: string; region: string; quantity: number; monthly: number }[] }>();
  doc.items.forEach((line, index) => {
    const name = line.group?.trim() || "Other";
    const tier = tiers.get(name) ?? { name, total: 0, nodes: [] };
    const monthly = cost.lines[index]?.monthly ?? 0;
    tier.total += monthly;
    tier.nodes.push({ id: line.id, role: line.role, service: line.serviceName, region: line.region, quantity: line.quantity, monthly });
    tiers.set(name, tier);
  });
  return [...tiers.values()];
}

type Tier = ReturnType<typeof diagramTiers>[number];

function CostTier({ tier, index, playing, money }: {
  tier: Tier; index: number; playing: boolean; money: (value: number) => string;
}) {
  const list = useRef<HTMLUListElement>(null);
  const [end, setEnd] = useState(0);
  // Follow the last service's midpoint even when a label or currency wraps.
  useEffect(() => {
    const rows = list.current!;
    const last = rows.lastElementChild as HTMLLIElement;
    const observer = new ResizeObserver(() => setEnd(last.offsetTop + last.offsetHeight / 2));
    observer.observe(rows);
    observer.observe(last);
    return () => observer.disconnect();
  }, [tier.nodes.at(-1)?.id]);
  const d = `M14 ${end} V5`;
  return (
    <div className={styles.lines}>
      <ul ref={list}>
        {tier.nodes.map((node) => (
          <li key={node.id}>
            <span className="cost-node-role">{node.role}</span>
            <span className="cost-node-meta">{node.service}{node.quantity > 1 ? ` × ${node.quantity}` : ""}</span>
            <b className="cost-node-cost">{money(node.monthly)}</b>
          </li>
        ))}
      </ul>
      {end > 0 && <svg aria-hidden="true" width="28" height="100%">
        <path d={d} stroke="currentColor" strokeWidth="1.5" opacity=".55" />
        <path d="M9 10L14 3L19 10Z" fill="currentColor" />
        <FlowDot d={d} color="currentColor" playing={playing} index={index} duration={Math.max(1.4, end / 65)} />
      </svg>}
    </div>
  );
}

/** The sheet as an architecture diagram: one column per group, each service labelled with its monthly cost. */
export function CostDiagram({ doc, cost }: { doc: EstimateDocument; cost: SheetCost }) {
  const { money: formatMoney } = useDisplayFormat();
  const [playing, toggle] = useFlowMotion();
  const tiers = diagramTiers(doc, cost);
  const money = (value: number) => formatMoney(value, doc.currency, value > 0 && value < 10 ? 2 : 0);
  if (!tiers.length) return <p className="muted">Add lines to see the diagram.</p>;
  const total = tiers.reduce((sum, tier) => sum + tier.total, 0);
  return (
    <section className="cost-diagram" aria-label="Cost diagram">
      <div className={styles.toolbar}>
        <span className="muted">Arrows trace service costs to each group total.</span>
        <button type="button" className="btn quiet no-print" onClick={toggle}>{playing ? "Pause flow" : "Play flow"}</button>
      </div>
      <div className="cost-diagram-bar" aria-hidden="true">
        {tiers.map((tier, index) => (
          <span key={tier.name} style={{ flexGrow: Math.max(tier.total, total * 0.01), background: HUES[index % HUES.length] }} title={`${tier.name}: ${money(tier.total)}`} />
        ))}
      </div>
      <div className="cost-diagram-tiers">
        {tiers.map((tier, index) => (
          <div key={tier.name} className={`cost-tier ${styles.tier}`} style={{ "--tier": HUES[index % HUES.length] } as React.CSSProperties}>
            <header>
              <b>{tier.name}</b>
              <span>{money(tier.total)}<small> / month · {total > 0 ? Math.round((tier.total / total) * 100) : 0}%</small></span>
            </header>
            <CostTier tier={tier} index={index} playing={playing} money={money} />
          </div>
        ))}
      </div>
      <p className="muted small">Estimated monthly cost before support is {money(total)}.</p>
    </section>
  );
}
