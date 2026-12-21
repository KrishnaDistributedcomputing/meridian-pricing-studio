"use client";

import { useDisplayFormat } from "../../lib/display-client";
import { useRef, useState, type ReactNode } from "react";
import { hub, hubIds, chargeTargets, exampleCosts, hubCharges, paths, targetName, type HubCostLine, type HubId } from "../../lib/calculator/hub";
import { azureIcon, hubIcons, supportingIcons } from "./hub-icons";
import { CostField } from "../cost-field";
import { HubScene } from "./hub-scene";
import s from "./hub-explorer.module.css";

export type { HubCostLine };
type Props = {
  lines?: HubCostLine[];
  priceSource?: string;
  currency: string;
  onAssign?: (id: string, target?: HubId) => void;
  options?: ReactNode;
  start?: { id: HubId; route: number; reverse?: boolean };
};

function SymbolImage({ src, size = 26 }: { src: string; size?: number }) {
  return <img src={src} width={size} height={size} alt="" draggable={false} />;
}

export function HubExplorer({ lines, priceSource, currency, onAssign, options, start }: Props) {
  const { money: formatMoney } = useDisplayFormat();
  const sample = lines === undefined;
  const code = sample ? "CAD" : currency;
  const money = (amount: number) => formatMoney(amount, code);
  const [selected, select] = useState<HubId>(start?.id ?? "firewall");
  const [index, setIndex] = useState(start?.route ?? -1);
  const [returning, setReturn] = useState(start?.reverse ?? false);
  const detail = useRef<HTMLElement>(null);
  const section = useRef<HTMLElement>(null);
  const { groups, costs, subtotal, missing, unmatched } = hubCharges(lines ?? exampleCosts);
  const current = hub[selected];
  const path = paths[index];
  const sequence = path ? (returning ? [...path.nodes].reverse() : path.nodes) : [];
  const active = groups.get(selected) ?? [];
  const labels: Partial<Record<HubId, string>> = {};
  for (const id of hubIds) {
    const amount = costs.get(id);
    labels[id] = id === "site" ? "External" : amount == null ? "Unpriced"
      : !chargeTargets.includes(id) ? money(0) + " base" : money(amount);
  }
  function inspect(id: HubId) {
    select(id);
    requestAnimationFrame(() => detail.current?.scrollIntoView({ block: "nearest" }));
  }
  function route(i: number) {
    setIndex(i);
    setReturn(false);
    select(paths[i]?.nodes[0] ?? "firewall");
  }
  const amount = costs.get(selected);
  const share = amount != null && subtotal > 0 ? amount / subtotal * 100 : 0;
  const isCost = chargeTargets.includes(selected);
  const allocated = chargeTargets.length - missing.length;
  const partial = !!(missing.length || unmatched.length);
  const noPrices = !allocated;
  return <section className={s.explorer} aria-label="Hub and spoke architecture" ref={section}>
    <header className={s.header}>
      <div className={s.identity}>
        <SymbolImage src={azureIcon} size={38}/>
        <div><h2>Hub and spoke</h2><p>Microsoft Azure · Canada Central reference design</p></div>
      </div>
      <div className={s.total}>
        <span>{sample ? "Sample budget" : partial ? "Mapped subtotal" : "Mapped charges"} · {code} / month</span>
        <b>{noPrices ? "Awaiting prices" : money(subtotal)}</b>
      </div>
    </header>
    <div className={s.source} data-sample={sample}>
      {sample ? <p><strong>Illustrative CAD amounts.</strong> Fictional budgets for exploring the diagram. Import your PAYG estimate to use actual calculator charges.</p> :
        <div><strong>{priceSource || "Cost model"}</strong>
          <p>{allocated} of {chargeTargets.length} cost groups priced · {unmatched.length} unlinked {unmatched.length === 1 ? "line" : "lines"}. Select a service to link charges. Confirm its region, SKU and coverage.</p>
        </div>}
      {options}
    </div>
    <div className={s.routes} role="group" aria-label="Traffic paths">
      <button type="button" aria-pressed={index === -1} onClick={() => route(-1)}>All connections</button>
      {paths.map((p,i) => <button type="button" key={p.name} aria-pressed={i === index} onClick={() => route(i)}>{p.name}</button>)}
      {path && <button type="button" className={s.reverse} aria-pressed={returning} onClick={() => {
        setReturn(!returning);
        select(sequence[sequence.length - 1]);
      }}>⇄ Return path</button>}
    </div>
    <HubScene prices={labels} selected={selected} onSelect={inspect} path={sequence}/>
    {!path && <div className={s.path}><p>Site requests reach the app VM through Azure Firewall. The VM starts separate requests through the firewall to SQL and Blob Storage. Select a path to trace its reply.</p></div>}
    {path && <div className={s.path} aria-live="polite">
      <div>{sequence.map((id,i) => <span key={id}>{i > 0 && <span aria-hidden="true">→</span>}
        <button type="button" onClick={() => inspect(id)} aria-pressed={selected === id}>{hub[id].short}</button></span>)}</div>
      <p><strong>{path.protocol}</strong> · {returning ? path.reply : path.note}</p>
    </div>}
    <article className={s.selection} ref={detail} aria-label="Selected resource" aria-live="polite">
      <div className={s.context}>
        <SymbolImage src={hubIcons[selected]} size={33}/>
        <div><h3>{current.name}</h3><p>{current.zone} · {current.cidr}</p></div>
        <div className={s.price}><strong>{labels[selected]}</strong>
          <span>{isCost ? code + " / month" : selected === "site" ? "Outside Azure" : "Network boundary"}</span></div>
      </div>
      <div className={s.inspector}>
        <div>
          <h4>Reference configuration</h4><p><b>{current.sku}</b></p><p>{current.role}</p>
          <h4>Security boundary</h4><p>{current.control}</p>
        </div>
        <div>
          <h4>{selected === "hub" ? "Shared charges · VNet base fee is zero" : "Cost drivers"}</h4>
          <p>{current.billing}</p>
          {sample ? exampleCosts.filter((c) => c.target === selected).map((item) =>
            <div className={s.line} key={item.id}>
              <SymbolImage src={item.icon ? supportingIcons[item.icon] : hubIcons[selected]} size={22}/>
              <div><b>{item.name}</b><span>{item.detail}</span></div><strong>{money(item.monthly!)}</strong>
            </div>) :
            isCost && <>
              {active.map((item) => <div className={s.line} key={item.id}>
                <div><b>{item.name}</b><span>{item.detail}</span></div>
                <strong>{item.monthly == null ? "Unpriced" : money(item.monthly)}</strong>
                {onAssign && <button type="button" aria-label={"Unlink " + item.name} onClick={() => onAssign(item.id)}>Unlink</button>}
              </div>)}
              {onAssign && <CostField className={s.link} label={"Link a cost to " + targetName(selected)}
                help="Assign an existing charge to this resource without changing the full estimate."
                example="Link firewall hours and data processing to Azure Firewall.">
                <select aria-label="Link cost line" value="" disabled={!unmatched.length} onChange={(e) => {
                  if (e.target.value) onAssign(e.target.value, selected);
                }}>
                  <option value="">{unmatched.length ? "Select an unlinked line" : "No unlinked lines"}</option>
                  {unmatched.map((item) => <option key={item.id} value={item.id}>
                    {item.name} · {item.detail} · {item.monthly == null ? "Unpriced" : money(item.monthly)}
                  </option>)}
                </select>
              </CostField>}
              <p>Unlink a charge before moving it to another service.</p>
            </>}
          {share > 0 && <div className={s.percent}><i style={{width:share+"%"}}/>{share.toFixed(1)}% of {sample ? "sample budget" : "mapped subtotal"}</div>}
        </div>
      </div>
    </article>
    <div className={s.breakdown}>
      <h3>Cost by service</h3>
      <p>{sample ? "Example monthly amounts" : "Linked monthly amounts"} · {code} · Select a group to see the charges.</p>
      <div>{chargeTargets.map((id) => {
        const part = costs.get(id);
        return <button type="button" key={id} aria-pressed={id === selected} onClick={() => inspect(id)}>
          <SymbolImage src={hubIcons[id]} size={24}/>
          <span>{targetName(id)}<i><i style={{width:(part && subtotal ? part / subtotal * 100 : 0)+"%"}}/></i></span>
          <strong>{labels[id]}</strong>
        </button>;
      })}</div>
    </div>
    <footer className={s.notes}>
      <p>Logical boundaries show design intent. Verify routing, DNS, identity and network policy in Azure. No connections or security controls are deployed.</p>
      <button type="button" onClick={() => section.current?.scrollIntoView({ block: "start" })}>Back to diagram ↑</button>
    </footer>
  </section>;
}
