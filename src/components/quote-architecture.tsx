"use client";

import { useId, useState } from "react";
import { chargeLabel } from "@/lib/architecture/charge-label";
import { regionLabel } from "@/lib/azure/regions";
import { useDisplayFormat } from "@/lib/display-client";
import type { costSheet } from "@/lib/pricing/engine";
import { MODEL_LABEL, type BomLine, type EstimateDocument } from "@/lib/pricing/types";
import { logicalQuantity } from "@/lib/pricing/workload";
import { Icon } from "./calculator/icons";
import { FlowArrow, useFlowMotion } from "./flow-motion";
import s from "./quote-architecture.module.css";

type Props = { doc: EstimateDocument; cost: ReturnType<typeof costSheet> };
type Node = { line: BomLine; index: number; region: string; sku: string; monthly: number | null; upfront: number | null };

function iconFor(line: BomLine) {
  if (["vm", "disk", "aks", "sql", "monitor", "app"].includes(line.kind)) return line.kind;
  if (line.kind === "storage") return "blob";
  if (line.kind === "bandwidth" || line.serviceFamily === "Networking") return "network";
  if (line.serviceFamily === "Databases") return "sql";
  return "catalog";
}

// Each priced line contributes once. Bundled components are included in its price.
function subtotal(nodes: Node[], field: "monthly" | "upfront") {
  let result: number | null = null;
  for (const node of nodes) {
    const value = node[field];
    if (value !== null) result = (result ?? 0) + value;
  }
  return result;
}

function quantity(line: BomLine) {
  const count = logicalQuantity(line);
  if (line.kind === "bandwidth") return count + " GB";
  if (line.kind === "aks" || line.kind === "cassandra") return count + (count === 1 ? " node" : " nodes");
  return "Qty " + count;
}

export function QuoteArchitecture({ doc, cost }: Props) {
  const { money, dateTime } = useDisplayFormat();
  const [playing, toggle] = useFlowMotion();
  const [query, setQuery] = useState("");
  const [by, setBy] = useState("group");
  const [selected, select] = useState("");
  const uid = useId();
  const price = (value: number | null) => chargeLabel(value, doc.currency, money, "No monthly charge");
  const term = query.trim().toLowerCase();
  const groups = new Map<string, Node[]>();
  const shown: Node[] = [];
  doc.items.forEach((line, index) => {
    const region = line.region ? regionLabel(line.region) : "Region unspecified";
    const group = line.group?.trim() || line.serviceFamily || "Other services";
    const sku = [line.sku, line.draft?.skuEquals, line.draft?.size, line.draft?.meterName]
      .find((value): value is string => typeof value === "string" && !!value.trim()) ?? "";
    if (term && ![index + 1, line.role, line.serviceName, group, sku, line.spec, line.region, region]
      .join(" ").toLowerCase().includes(term)) return;
    const amount = cost.lines[index];
    const priced = amount && !amount.unpriced && line.priceSource !== "unpriced" && Number.isFinite(amount.monthly);
    const node = { line, index, region, sku, monthly: priced ? amount.monthly : null, upfront: priced ? amount.upfront : null };
    const label = by === "region" ? region : by === "service" ? line.serviceName || "Other services" : group;
    const items = groups.get(label) ?? [];
    items.push(node);
    groups.set(label, items);
    shown.push(node);
  });
  const missing = shown.filter(node => node.monthly === null).length;
  const upfront = subtotal(shown, "upfront");

  return <section className={s.map} aria-label="Quote architecture" data-quote-architecture="">
    <header className={s.header}>
      <div>
        <h2>Quote architecture</h2>
        <p>Arrows show how service costs add up in each group. Select a service to inspect its pricing and configuration.</p>
      </div>
      {!!shown.length && <div className={s.total}>
        <span>{term ? "Filtered subtotal" : missing ? "Priced subtotal" : "Service subtotal"} · {doc.currency}/month</span>
        <strong data-quote-total="">{price(subtotal(shown, "monthly"))}</strong>
        {!!upfront && <span>Plus {price(upfront)} upfront</span>}
        <span>Excludes support</span>
      </div>}
    </header>
    {!doc.items.length ? <p className={s.empty}>Add a service to generate the diagram.</p> : <>
      <div className={s.tools}>
        <input className="text-input" type="search" aria-label="Find a quote component" value={query}
          placeholder="Find a service, SKU or region" onChange={e => setQuery(e.target.value)} />
        <select className="text-input" aria-label="Group diagram by" value={by} onChange={e => setBy(e.target.value)}>
          <option value="group">Workload group</option>
          <option value="service">Azure service</option>
          <option value="region">Region</option>
        </select>
        <button type="button" className="btn quiet" onClick={toggle}>{playing ? "Pause flow" : "Play flow"}</button>
      </div>
      <p className={s.count} role="status">{shown.length} of {doc.items.length} lines
        {!!missing && <strong> · Missing prices for {missing} {missing === 1 ? "line" : "lines"}. Subtotals include priced lines only.</strong>}
        {term && <button type="button" className="text-btn" onClick={() => setQuery("")}>Clear search</button>}
      </p>
      <div className={s.groups}>
        {[...groups].map(([label, nodes], i) => <section key={label} className={s.group} data-quote-group={label}>
          <h3><span>{label}</span><span>{nodes.some(node => node.monthly === null) && nodes.some(node => node.monthly !== null) && "Partial · "}
            {price(subtotal(nodes, "monthly"))}</span></h3>
          <ul>
            {nodes.map(({ line, index, region, sku, monthly, upfront: initial }, position) => {
              const expanded = selected === line.id;
              const detailId = uid + "-" + index;
              return <li key={line.id}>
                <svg className={s.wire} width="30" height="36" aria-hidden="true">
                  <FlowArrow d="M30 30 H19 Q12 30 12 23 V2" index={i + position}
                    color="currentColor" playing={playing} showDot={monthly !== null} arrowSize={8} />
                </svg>
                <button type="button" className={s.node} data-quote-node={line.id} aria-expanded={expanded}
                  aria-controls={expanded ? detailId : undefined} onClick={() => select(expanded ? "" : line.id)}>
                  <span className={s.title}><Icon name={iconFor(line)} /><b>{index + 1}. {line.role || line.serviceName}</b>
                    <span aria-hidden="true">{expanded ? "−" : "+"}</span></span>
                  <span>{[line.serviceName, sku].filter(Boolean).join(" · ")}</span>
                  <span>{quantity(line)} · {region}</span>
                  <strong>{price(monthly)}{monthly !== null && monthly !== 0 && " / month"}
                    {!!initial && " · " + price(initial) + " upfront"}</strong>
                  {line.priceSource === "stale" && <span>Stale price · Verify before sharing</span>}
                </button>
                {expanded && <div id={detailId} className={s.details} data-quote-details={line.id}>
                  <b>{MODEL_LABEL[line.model]} · {line.priceSource}</b>
                  {line.pricedAt && <span>Priced {dateTime(line.pricedAt)}</span>}
                  {line.spec && <span>{line.spec}</span>}
                  {!!line.components.length && <><b>Included in this line</b>
                    {line.components.map(part => <span key={part.id}>{part.label} · {part.spec}</span>)}</>}
                  {line.notes && <span>{line.notes}</span>}
                </div>}
              </li>;
            })}
          </ul>
        </section>)}
      </div>
    </>}
  </section>;
}
