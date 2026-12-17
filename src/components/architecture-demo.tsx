"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  ARCHITECTURES,
  DEMO_STEPS,
  architectureTotal,
  lineAmount,
  moveDemoStep,
  savingsAgainstPayg,
  savingsPlanTotal,
  type DemoArchitecture,
  type DemoModel,
} from "@/lib/demo/architectures";
import { formatMoney, formatPercent } from "@/lib/format";

const MODELS: { id: DemoModel; label: string }[] = [
  { id: "payg", label: "Pay-As-You-Go" },
  { id: "year-1", label: "1-Year Savings Plan / RI" },
  { id: "ri-3", label: "3-Year RI" },
];

export function ArchitectureDemo({ initialIndex = 0 }: { initialIndex?: number }) {
  const [index, setIndex] = useState(initialIndex);
  const [model, setModel] = useState<DemoModel>("ri-3");
  const [focusId, setFocusId] = useState(ARCHITECTURES[0].id);
  const step = DEMO_STEPS[index];
  const optimizing = step.id === "optimize";
  const architecture = ARCHITECTURES.find((item) => item.id === (optimizing ? focusId : step.id)) ?? ARCHITECTURES[0];
  const shownModel: DemoModel = optimizing ? model : "ri-3";
  const savings = savingsAgainstPayg(architecture.lines, shownModel);
  const plan = savingsPlanTotal(architecture.lines);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest("input, textarea, select, [contenteditable='true']")) return;
      if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
      event.preventDefault();
      setIndex((current) => moveDemoStep(current, event.key, DEMO_STEPS.length));
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <section className="landing-section" id="demo" aria-labelledby="demo-title">
      <div className="section-intro">
        <p className="kicker">Sample architectures</p>
        <h2 id="demo-title">Click through five Azure estates.</h2>
        <p className="muted">Five reference designs you can walk with the mouse or the left and right arrow keys. Every dollar below is a sample reference estimate. Open a design in Studio and Meridian reloads the live regional meters.</p>
      </div>
      <div className="demo" aria-roledescription="carousel" aria-label="Architecture walkthrough">
        <div className="demo-progress">
          <span>Step {index + 1} of {DEMO_STEPS.length}</span>
          <div className="gauge" role="progressbar" aria-valuemin={1} aria-valuemax={DEMO_STEPS.length} aria-valuenow={index + 1} aria-valuetext={`Step ${index + 1} of ${DEMO_STEPS.length}`}>
            <i style={{ width: `${((index + 1) / DEMO_STEPS.length) * 100}%` }} />
          </div>
        </div>
        <div className="step-pills" role="tablist" aria-label="Walkthrough steps">
          {DEMO_STEPS.map((item, itemIndex) => (
            <button key={item.id} type="button" role="tab" id={`demo-tab-${item.id}`} aria-selected={itemIndex === index} aria-controls="demo-panel" className={itemIndex === index ? "on" : ""} onClick={() => setIndex(itemIndex)}>
              <span>{itemIndex + 1}</span>
              {item.label}
            </button>
          ))}
        </div>
        <div role="tabpanel" id="demo-panel" aria-labelledby={`demo-tab-${step.id}`}>
          <ArchitectureBody architecture={architecture} optimizing={optimizing} model={model} onModel={setModel} onFocus={setFocusId} />
          <aside className="demo-callout">
            <b>{shownModel === "payg" ? "Pay as you go" : shownModel === "year-1" ? "1-year reservation" : "3-year reservation"}</b>
            <p>
              {formatMoney(savings.selected, "USD")} a month in this sample.
              {savings.delta > 0 ? ` ${formatMoney(savings.delta, "USD")} below pay as you go (${formatPercent(savings.ratio)}).` : " This is the pay-as-you-go reference."}
              {optimizing && model === "year-1" && plan != null ? ` The 1-year savings plan on the D4s v5 lines in this sample is ${formatMoney(plan, "USD")} a month, and it can move across families.` : ""}
            </p>
          </aside>
          {optimizing ? (
            <div className="demo-actions">
              <Link className="btn primary" href={`/studio?template=${architecture.templateId}`}>Load into Studio</Link>
              <Link className="btn quiet" href="/vm/Standard_D4s_v5?region=canadacentral">Explore D4s v5</Link>
            </div>
          ) : (
            <p className="muted">Pay as you go on this sample is {formatMoney(savings.payg, "USD")}. The 3-year column is the reservation, amortized monthly. Disks, transfer, and the load balancer stay on the list rate.</p>
          )}
        </div>
        <div className="demo-nav">
          <button type="button" className="btn quiet" onClick={() => setIndex((current) => Math.max(current - 1, 0))} disabled={index === 0}>Back</button>
          <button type="button" className="btn primary" onClick={() => setIndex((current) => Math.min(current + 1, DEMO_STEPS.length - 1))} disabled={index === DEMO_STEPS.length - 1}>Next</button>
        </div>
      </div>
    </section>
  );
}

function ArchitectureBody({
  architecture,
  optimizing,
  model,
  onModel,
  onFocus,
}: {
  architecture: DemoArchitecture;
  optimizing: boolean;
  model: DemoModel;
  onModel: (model: DemoModel) => void;
  onFocus: (id: string) => void;
}) {
  const active = optimizing ? model : "ri-3";
  return (
    <div className="demo-body">
      <div className="tag-row">
        <span className="badge">{architecture.persona}</span>
        <span className="badge">{architecture.workload}</span>
        <span className="badge">{architecture.region}</span>
      </div>
      <h3>{optimizing ? "Optimize and share the TCO" : architecture.title}</h3>
      <p>{optimizing ? "Switch the purchasing model on the sample in view. The delta is against pay as you go for that same bill of materials. Load into Studio replaces these sample figures with live meters." : architecture.summary}</p>
      {optimizing ? (
        <>
          <div className="segmented" role="group" aria-label="Purchasing model">
            {MODELS.map((item) => (
              <button key={item.id} type="button" className={model === item.id ? "on" : ""} aria-pressed={model === item.id} onClick={() => onModel(item.id)}>{item.label}</button>
            ))}
          </div>
          <div className="step-pills compact" aria-label="Architecture to optimize">
            {ARCHITECTURES.map((item) => (
              <button key={item.id} type="button" className={item.id === architecture.id ? "on" : ""} onClick={() => onFocus(item.id)}>{item.title}</button>
            ))}
          </div>
        </>
      ) : null}
      <div className="table-wrap">
        <table className="data demo-table">
          <thead>
            <tr>
              <th>Item</th>
              <th>Specification</th>
              <th>Qty</th>
              <th>PAYG / month</th>
              {optimizing ? <th>1-year RI / month</th> : null}
              <th className={active === "ri-3" ? "on" : ""}>3-year RI / month</th>
            </tr>
          </thead>
          <tbody>
            {architecture.lines.map((line) => (
              <tr key={line.role}>
                <td>{line.role}</td>
                <td>{line.spec}</td>
                <td className="num">{line.quantity}</td>
                <td className="num">{formatMoney(line.payg, "USD")}</td>
                {optimizing ? <td className="num">{formatMoney(line.ri1, "USD")}</td> : null}
                <td className="num">{formatMoney(line.ri3, "USD")}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th colSpan={3}>Sample monthly total</th>
              <th className="num">{formatMoney(architectureTotal(architecture.lines, "payg"), "USD")}</th>
              {optimizing ? <th className="num">{formatMoney(architectureTotal(architecture.lines, "year-1"), "USD")}</th> : null}
              <th className="num">{formatMoney(architectureTotal(architecture.lines, "ri-3"), "USD")}</th>
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="faint">Highlighted model this step: {active === "year-1" ? "1-year reservation" : active === "ri-3" ? "3-year reservation" : "pay as you go"} · {formatMoney(lineAmount(architecture.lines[0], active), "USD")} on the first line.</p>
    </div>
  );
}
