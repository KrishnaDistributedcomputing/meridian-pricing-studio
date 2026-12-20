"use client";

import { useEffect, useRef, useState } from "react";
import type { costModels } from "./landing-cost-models";
import s from "./model-explorer.module.css";

type Model = (typeof costModels)[number];
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const money = (cents: number) => usd.format(cents / 100);

export function modelCosts(model: Model, units: number) {
  const components = model.components.map((item, i) => i !== model.driver ? item :
    { ...item, cents: Math.round(item.cents * units / model.initial) });
  const monthly = components.reduce((sum, item) => sum + item.cents, 0);
  return { components, monthly, annual: monthly * 12 };
}

export function ModelExplorer({ models }: { models: Model[] }) {
  const [category, setCategory] = useState("All");
  const [active, setActive] = useState<Model | null>(null);
  const categories = ["All", ...new Set(models.map((m) => m.category))];
  const visible = models.filter((m) => category === "All" || category === m.category);
  return <div className={s.container}>
    <div className={s.intro}>
      <div><h2 id="cost-models-heading">{models.length} Azure cost models</h2>
        <p>Pick a workload and adjust one cost driver to see the monthly and annual impact. These sample budgets use USD. Open a design to check current Azure rates.</p>
      </div>
      <a href="/architectures">All architectures →</a>
    </div>
    <div className={s.filters} role="group" aria-label="Filter cost models">
      {categories.map((item) => <button type="button" key={item} aria-pressed={category === item} onClick={() => setCategory(item)}>{item}</button>)}
      <span aria-live="polite">{visible.length} models</span>
    </div>
    <ul className={s.models}>
      {visible.map((model) => <li key={model.id}>
        <a href={"/architectures/" + model.id}>{model.title}</a>
        <button type="button" aria-haspopup="dialog" aria-label={"Adjust " + model.title} onClick={() => setActive(model)}>
          <span><b>{money(modelCosts(model, model.initial).monthly)}</b> / mo</span>
          <span>Adjust →</span>
        </button>
      </li>)}
    </ul>
    {active && <ModelDetails model={active} close={() => setActive(null)} />}
  </div>;
}

function ModelDetails({ model, close }: { model: Model; close: () => void }) {
  const modal = useRef<HTMLDialogElement>(null);
  const [units, setUnits] = useState(model.initial);
  useEffect(() => {
    const el = modal.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const { monthly, annual, components } = modelCosts(model, units);
  const delta = monthly - modelCosts(model, model.initial).monthly;
  return <dialog className={s.dialog} ref={modal} aria-labelledby="model-title" onCancel={close}>
    <div className={s.heading}>
      <div><span>Illustrative budget · USD</span><h3 id="model-title">{model.title}</h3></div>
      <button className="icon-btn" type="button" onClick={close} aria-label="Close cost model">×</button>
    </div>
    <p>{model.purpose}</p>
    <div className={s.adjust}>
      <label htmlFor="cost-units">{model.unit}<b>{units}</b></label>
      <input id="cost-units" type="range" min={model.step} step={model.step} max={model.initial * 5} value={units}
        onChange={(event) => setUnits(Number(event.target.value))} />
      <div className={s.result} aria-live="polite">
        <span>Monthly<b>{money(monthly)}</b></span>
        <span>Annual<b>{money(annual)}</b></span>
        <span>Monthly change<b>{delta > 0 ? "+" : ""}{money(delta)}</b></span>
      </div>
    </div>
    <ul className={s.lines}>{components.map(({ name, cents }, i) =>
      <li key={name} data-selected={i === model.driver}>
        <span>{name}</span><i><i style={{ width: (100 * cents / monthly) + "%" }} /></i><strong>{money(cents)}</strong>
      </li>)}</ul>
    <p>Only the selected component scales, at a constant cost per unit. Other components stay fixed. The architecture opens with its original assumptions.</p>
    <div className={s.actions}>
      <button type="button" className="btn" disabled={units === model.initial} onClick={() => setUnits(model.initial)}>Reset</button>
      <a className="btn primary" href={"/architectures/" + model.id}>View architecture →</a>
    </div>
  </dialog>;
}
