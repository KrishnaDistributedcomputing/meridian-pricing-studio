"use client";

import { useState } from "react";
import { DesignMap } from "@/components/design-map";
import type { designBudget } from "@/lib/architecture/catalog";
import type { componentCosts } from "@/lib/architecture/costs";
import { formatMoney } from "@/lib/format";
import s from "../architectures.module.css";

export function Share({ url }: { url: string }) {
  const [state, setState] = useState<"ready" | "copied" | "manual">("ready");
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setState("copied");
    } catch { setState("manual"); }
  }
  return <>
    <button type="button" className="btn" onClick={copy}><span aria-live="polite">{state === "copied" ? "Link copied" : "Copy public link"}</span></button>
    {state === "manual" && <input aria-label="Public architecture link" className="text-input" readOnly value={url} autoFocus onFocus={e => e.target.select()} onClick={e => e.currentTarget.select()} />}
  </>;
}

type ModelProps = { nodes: ReturnType<typeof componentCosts>; lines: ReturnType<typeof designBudget>["lines"] };

export function Model({ nodes, lines }: ModelProps) {
  const [selected, select] = useState<number | null>(null);
  const shown = selected === null ? lines : lines.filter(line => line.node === selected);
  return <section>
    <DesignMap nodes={nodes} selected={selected} onSelect={n => select(n === selected ? null : n)} currency="USD" />
    <div className={s.subhead}>
      <h2 aria-live="polite">{selected === null ? "Cost by component" : nodes[selected].label}</h2>
      {selected !== null && <button className={s.link} type="button" onClick={() => select(null)}>Show all components</button>}
    </div>
    <table className={s.costs} aria-label="Example monthly costs in US dollars">
      <thead><tr><th scope="col">Service and sizing</th><th scope="col">Component</th><th scope="col">WAF pillar / CAF focus</th><th scope="col">Monthly USD</th></tr></thead>
      <tbody>{shown.map(line => <tr key={line.role}>
        <th scope="row">{line.role}<small>{line.service} · {line.region} · {line.basis}</small></th>
        <td>{line.component}</td>
        <td>{line.pillar} / {line.area}</td>
        <td>{formatMoney(line.monthly, "USD")}</td>
      </tr>)}</tbody>
      <tfoot><tr><th scope="row" colSpan={3}>{selected === null ? "Monthly budget" : "Component subtotal"} · USD</th>
        <td>{formatMoney(shown.reduce((sum, line) => sum + line.monthly, 0), "USD")}</td></tr></tfoot>
    </table>
  </section>;
}
