"use client";

import type { NetworkPlan } from "@/lib/architecture/network/types";
import { Icon } from "./calculator/icons";
import { FlowArrow } from "./flow-motion";
import s from "./network-map.module.css";

type NetworkProps = {
  plan: NetworkPlan;
  compareHref?: string;
  nodes: { label: string; icon: string }[];
  playing: boolean;
  dark?: boolean;
  section?: "paths" | "signals";
  ingestion?: boolean;
  destinations?: { logs: string; alerts: string; scope: string };
};

function Arrow({ index, playing, wide = false }: { index: number; playing: boolean; wide?: boolean }) {
  const length = wide ? 72 : 30;
  return <svg aria-hidden="true" className={s.arrow} viewBox={"0 0 " + length + " 14"} data-network-arrow="">
    <FlowArrow d={"M1 7H" + (length - 2)} index={index} playing={playing} color="currentColor"
      strokeWidth={1.7} arrowSize={8} radius={2.6} duration={wide ? 2.4 : 1.9} />
  </svg>;
}

export function NetworkMap({ plan, nodes, playing, dark, section, ingestion, destinations, compareHref }: NetworkProps) {
  const { update } = plan;
  const start = plan.paths.length - (update?.paths.length ?? 0);
  function endpoint(id: string | number) {
    const node = typeof id === "string" ? { label: id, icon: "network" } : nodes[id];
    return <span className={s.endpoint}><Icon name={node.icon} size={18}/>{node.label}</span>;
  }
  function path([from, via, to, zone, rule, test]: NetworkPlan["paths"][number], i: number) {
    return (
        <details key={i} className={s.hop} data-net-hop={i + 1}>
          <summary>
            <span className={s.index}>{i + 1}</span>
            <span className={s.pair}>
              {endpoint(from)}
              <span className={s.via}>{via}<Arrow index={i} playing={playing} wide/></span>
              {endpoint(to)}
            </span>
            <span className={s.boundary}>
              <svg width="18" height="20" viewBox="0 0 20 22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5">
                <path d="M10 2Q6 5 2 5V10Q2 16 10 20Q18 16 18 10V5Q14 5 10 2ZM6 10l3 3 5-5"/>
              </svg>
              <span><b>{zone}</b>{rule}</span>
            </span>
            <span className={s.chevron} aria-hidden="true"/>
          </summary>
          <div className={s.test}><b>Validation</b> {test}</div>
        </details>
    );
  }
  const signals = [
    ["Logging", plan.logs, destinations?.logs ?? "Log Analytics workspace", "Handling"],
    ["Monitoring", plan.monitor, destinations?.alerts ?? "Azure Monitor action group", "Response"],
  ] as const;
  return <div className={s.map} data-dark={dark} data-network-map="">
    {section !== "signals" && <>
      <div className={s.title}><Icon name="vnet" size={21}/>Networking and security boundaries</div>
      <div className={s.note}>Each arrow starts at the connection initiator. Select a path to see how to test its boundary.</div>
      {plan.paths.slice(0, start).map(path)}
      {update && <section className={s.revision} data-reference-update="">
        <div className={s.patternHead}>
          <div className={s.title}><Icon name="network" size={20}/>{update.title}</div>
          <a href={update.reference[1]} target="_blank" rel="noopener noreferrer">Microsoft Learn · {update.reference[0]}</a>
        </div>
        {!dark && <div className={s.proposal}>{update.change}</div>}
        {update.paths.map((hop, i) => path(hop, start + i))}
        <div className={s.validation}><b>Acceptance test</b> · {update.validate}</div>
        <div className={s.estimate}>
          <span>Price the additional controls separately. The starting estimate covers only the listed charges.</span>
          {compareHref && <a href={compareHref}>Compare control costs →</a>}
        </div>
      </section>}
    </>}
    {section !== "paths" && <div className={s.signals}>
      {signals.map(([title, [source, middle, guidance], sink, action], i) =>
        <div key={title} className={s.signal} data-signal={title}>
          <div className={s.title}><Icon name={i ? "monitor" : "sheet"}/>{title}</div>
          <div className={s.chain}>
            <span><b>{i ? "Signal" : "Events"}</b>{source}</span>
            <Arrow index={i} playing={playing}/>
            <span><b>{i ? "Example trigger" : "Collection"}</b>{middle}</span>
            <Arrow index={i + 1} playing={playing}/>
            <span><b>{i ? "Notify" : "Destination"}</b>{sink}</span>
          </div>
          <div className={s.note}><b>{action}</b> {guidance}</div>
        </div>)}
    </div>}
    <div className={s.scope}><b>Cost scope</b> {destinations?.scope ?? <>
      {ingestion ? "The bill lists log ingestion. Check volume and retention." : "Budget separately for log ingestion and retention."}
      {" "}These proposed paths add no charges. Price any unlisted endpoints, gateways, traffic and alerts separately.
    </>}</div>
  </div>;
}
