"use client";

import dynamic from "next/dynamic";
import { useId, useState, type ReactNode } from "react";
import { sum, type Workbook } from "@/lib/architecture/costs";
import { sampleEdges, sampleNodes } from "@/lib/calculator/blueprint";
import { exampleCosts, hubCharges, type HubId } from "@/lib/calculator/hub";
import { ARCHITECTURES, architectureTotal, type DemoModel } from "@/lib/demo/architectures";
import { useDisplayFormat } from "@/lib/display-client";
import s from "./architecture-examples.module.css";

const loading = () => <p role="status">Loading diagram…</p>;
const HubExplorer = dynamic(() => import("./calculator/hub-explorer").then(m => m.HubExplorer), { loading });
const Topology = dynamic(() => import("./calculator/topology").then(m => m.Topology), { loading });
const SampleFlow = dynamic(() => import("./sample-flow").then(m => m.SampleFlow), { loading });
const OutcomeStudio = dynamic(() => import("./calculator/outcome-studio").then(m => m.OutcomeStudio));

const designs = [
  ["catalog", "Architecture library"], ["hub", "Hub and spoke · 3D"], ["topology", "Web application · 3D"],
  ["web", "Web + PostgreSQL"], ["aks", "AKS"], ["ai", "AI / RAG"], ["data", "Analytics"],
];
const plans: [DemoModel, string][] = [["payg", "Pay as you go"], ["year-1", "1-year RI"], ["ri-3", "3-year RI"]];

function HubExample({ workbook }: { workbook?: Workbook }) {
  const [targets, setTargets] = useState<Record<string, HubId | undefined>>({});
  const [showModel, setShowModel] = useState(false);
  const currency = workbook?.currency ?? "CAD";
  const source = workbook ? workbook.name + " · PAYG" : "Illustrative hub costs";
  const monthly = !workbook ? hubCharges(exampleCosts).subtotal : workbook.lines.length &&
    workbook.lines.every(line => line.monthly != null && Number.isFinite(line.monthly) && line.monthly >= 0)
      ? sum(workbook.lines) : null;
  return <>
    <HubExplorer currency={currency} priceSource={source}
      lines={workbook?.lines.map(line => ({ ...line, target: targets[line.id] }))}
      onAssign={(id, target) => setTargets(current => ({ ...current, [id]: target }))}
      options={workbook ? <p>Hub assignments are independent of the architecture library.</p> :
        <a href="/calculator/demo" target="_blank" rel="noopener noreferrer">Guided demo ↗</a>} />
    <details className={s.outcomes} onToggle={e => { if (e.currentTarget.open) setShowModel(true); }}>
      <summary>Model business outcomes</summary>
      <p>{workbook ? "Uses all monthly PAYG charges, including unassigned lines." : "Uses the illustrative monthly network budget."}</p>
      {showModel && <OutcomeStudio monthly={monthly} source={source} currency={currency} />}
    </details>
  </>;
}

export function ArchitectureExamples({ children, workbook }: { children: ReactNode; workbook?: Workbook }) {
  const { money } = useDisplayFormat();
  const uid = useId();
  const [tab, setTab] = useState("catalog");
  const [visitedHub, setVisitedHub] = useState(false);
  const [model, setModel] = useState<DemoModel>("payg");
  const tabs = workbook ? designs.slice(0, 2) : designs;
  const active = tabs.some(([id]) => id === tab) ? tab : "catalog";
  const sample = ARCHITECTURES.find(item => item.id === active);

  function choose(id: string) {
    if (id === "hub") setVisitedHub(true);
    setTab(id);
  }
  return <>
    <div role="tablist" className={s.tabs} aria-label="Reference designs">
      {tabs.map(([id, title], index) =>
        <button key={id} id={uid + id} type="button" role="tab" aria-selected={active === id}
          tabIndex={active === id ? 0 : -1} aria-controls={uid + "panel-" + id} onClick={() => choose(id)}
          onKeyDown={e => {
            const next = e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 :
              e.key === "ArrowRight" ? (index + 1) % tabs.length :
              e.key === "ArrowLeft" ? (index + tabs.length - 1) % tabs.length : -1;
            if (next < 0) return;
            e.preventDefault();
            choose(tabs[next][0]);
            document.getElementById(uid + tabs[next][0])?.focus();
          }}>{title}</button>)}
    </div>
    {tabs.map(([id]) => <div key={id} role="tabpanel" id={uid + "panel-" + id} aria-labelledby={uid + id}
      hidden={active !== id} tabIndex={0}>
      {id === "catalog" && children}
      {id === "hub" && visitedHub && <HubExample workbook={workbook} />}
      {id === "topology" && active === id && <>
        <p className={s.note}>Follow a browser request through the gateway and app to SQL, storage and logs. This sample shows routing only.</p>
        <Topology nodes={sampleNodes} edges={sampleEdges} currency="" />
      </>}
      {sample?.id === id && <section className={s.example}>
        <header className={s.summary}>
          <div><p>{sample.region}</p><h2>{sample.title}</h2></div>
          <div aria-live="polite"><p>Illustrative USD / month</p><strong>{money(architectureTotal(sample.lines, model), "USD")}</strong></div>
        </header>
        <p>{sample.summary}</p>
        <SampleFlow architecture={sample} model={model} />
        <div className={s.plans} role="group" aria-label="Sample purchasing model">
          {plans.map(([option, label]) => <button key={option} type="button"
            aria-pressed={option === model} onClick={() => setModel(option)}>
            {label}<b>{money(architectureTotal(sample.lines, option), "USD")}</b>
          </button>)}
        </div>
        <p>Reservation examples keep pay-as-you-go prices for charges without a sample reservation rate.{" "}
          <a href={"/architectures/" + sample.templateId} target="_blank" rel="noopener noreferrer">Review Azure pricing and assumptions ↗</a>
        </p>
      </section>}
    </div>)}
  </>;
}
