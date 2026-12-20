"use client";

import { useEffect, useState } from "react";
import { DesignMap } from "@/components/design-map";
import type { designBudget } from "@/lib/architecture/catalog";
import type { componentCosts } from "@/lib/architecture/costs";
import { QuoteFormula } from "@/components/quote-display";
import { useDisplayFormat } from "@/lib/display-client";
import { calculatorPath } from "@/lib/calculator-links";
import type { CostModel, ModelQuote, ModelResult } from "@/lib/cost-models/types";
import { apiProfiles } from "@/lib/cost-models/serverless";
import { fetchBatch } from "@/components/starting-quotes";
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

type ModelProps = {
  nodes: ReturnType<typeof componentCosts>;
  lines: ReturnType<typeof designBudget>["lines"];
  model: CostModel;
  batch: number;
  url: string;
};

export function Model({ nodes, lines, model, batch, url }: ModelProps) {
  const { money, rate, date, dateTime, settings } = useDisplayFormat();
  const usd = (value: number) => money(value, "USD");
  const [selected, select] = useState<number | null>(null);
  const [profile, setProfile] = useState(0);
  const [request, setRequest] = useState(0);
  const [quote, setQuote] = useState<ModelQuote>();
  const [error, setError] = useState("");
  const serverless = model.id === "serverless-api";
  const values = serverless ? apiProfiles[profile].values : model.inputs.map(i => i.initial);
  const customize = "/?model=" + model.id + (profile ? "&profile=" + apiProfiles[profile].id : "") + "#cost-models";
  function change(next: number, refresh = false) {
    setError("");
    setQuote(undefined);
    select(null);
    setProfile(next);
    setRequest(refresh ? request + 1 : 0);
  }

  useEffect(() => {
    const controller = new AbortController();
    const id = model.id;
    const quantities = profile ? apiProfiles[profile].values : model.inputs.map(i => i.initial);
    async function load() {
      let result: ModelResult | undefined;
      if (profile || request) {
        const response = await fetch("/api/cost-models", {
          method: "POST", signal: controller.signal, headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id, values: quantities, refresh: request > 0 }),
        });
        result = await response.json();
      } else {
        result = (await fetchBatch(batch)).find(item => item.id === id);
      }
      if (controller.signal.aborted) return;
      const next = result?.quote;
      if (!next || next.id !== id || next.lines.length !== lines.length ||
          !quantities.every((n, i) => n === next.values[i]) ||
          !lines.every(line => next.lines.some(item => item.architectureRole === line.role))) {
        throw new Error("Incomplete rates");
      }
      setQuote(next);
    }
    void load().catch(() => {
      if (!controller.signal.aborted) setError("Current rates unavailable. Retry before using these costs.");
    });
    return () => controller.abort();
  }, [model, batch, profile, request, lines]);

  const charges = new Map(quote?.lines.map(item => [item.architectureRole, item]));
  const rows = lines.map(line => {
    const priced = charges.get(line.role);
    return { ...line, priced, monthly: priced?.monthly ?? line.monthly };
  });
  // Never mix the starter snapshot with the usage of a different profile.
  const display = !!quote || !profile;
  const liveNodes = nodes.map((node, i) => ({
    ...node, monthly: display ? rows.reduce((sum, line) => line.node === i ? sum + line.monthly : sum, 0) : null,
  }));
  const shown = selected === null ? rows : rows.filter(line => line.node === selected);
  const total = quote?.monthly ?? rows.reduce((sum, line) => sum + line.monthly, 0);
  const largest = liveNodes.reduce((a, b) => (a.monthly ?? 0) >= (b.monthly ?? 0) ? a : b);
  const checking = !error && !quote;
  return <>
    <header className={s.feature}>
      <div className={s.intro}>
        <h1>{model.title}</h1>
        <p>{model.purpose}</p>
        <div className={s.actions}>
          <a className="btn primary" href={customize}>Customize, save or share</a>
          <a className="btn" href={calculatorPath(model.id)}>Open in calculator</a>
          <Share key={model.id} url={url} />
        </div>
      </div>
      <aside className={s.budget} aria-live="polite">
        <span>{quote ? "Azure retail" : display ? `${date("2026-12-20")} snapshot` : "Azure pricing"} · USD</span>
        {display ? <>
          <div><b data-live-total={quote?.monthly}>{usd(total)}</b> per month</div>
          <div data-live-annual={quote?.annual}>{usd(quote?.annual ?? total * 12)} for 12 identical months</div>
          {serverless && <div>{rate(total / values[1], "USD", 3)} per million calls</div>}
        </> : <div>{checking ? "Calculating…" : "No verified total"}</div>}
        {quote && <small>Oldest rate · {dateTime(quote.pricedAt)}</small>}
      </aside>
    </header>
    <section className={s.inputs}>
      <div className={s.subhead}>
        <h2>Workload assumptions</h2>
        {serverless && <div role="group" aria-label="Traffic profile" className={s.categories}>
          {apiProfiles.map(({ name }, i) => <button type="button" key={name} aria-pressed={profile === i}
            onClick={() => { if (profile !== i) change(i); }}>{name}</button>)}
        </div>}
        <button type="button" disabled={checking} className="btn" onClick={() => change(profile, true)}>
          {checking ? "Checking prices…" : "Refresh prices"}
        </button>
      </div>
      <dl>{model.inputs.map(({ label }, i) => <div key={label}><dt>{label}</dt><dd>{values[i].toLocaleString(settings.locale)}</dd></div>)}</dl>
      <p>{model.assumptions[0]}</p>
      <p><strong>Scope and exclusions</strong> · {model.assumptions[1]}</p>
      {serverless && <p>At this volume, {values[1].toLocaleString(settings.locale)}M calls generate {(values[1] * values[3]).toLocaleString(settings.locale)}M events and {(values[1] * 120000).toLocaleString(settings.locale)} GB-seconds of execution time per month. The calculator and public design link start with the Starter profile. Use <a href={customize}>Customize</a> to keep the selected traffic profile.</p>}
      {error && <p role="alert">{error}</p>}
      {display && total > 0 && <p><strong>Largest component</strong> · {largest.label} · {usd(largest.monthly!)} per month ({(100 * largest.monthly! / total).toFixed(1)}% of the total).</p>}
      <a className={s.link} href="#operations">Review security, storage, HA and DR</a>
    </section>
    <section>
      <p className={s.explanation}>Select a component to inspect its charges. <a href="https://learn.microsoft.com/en-us/rest/api/cost-management/retail-prices/azure-retail-prices">Microsoft Azure retail rates</a> can be cached for up to six hours. Totals use unrounded amounts and exclude taxes and negotiated discounts.</p>
      <DesignMap designId={model.id} nodes={liveNodes} selected={selected} onSelect={n => select(n === selected ? null : n)} currency="USD" />
      <div className={s.subhead}>
        <h2 aria-live="polite">{selected === null ? "Cost by component" : nodes[selected].label}</h2>
        {selected !== null && <button className={s.link} type="button" onClick={() => select(null)}>Show all components</button>}
      </div>
      {display && <table className={s.costs} aria-label="Monthly costs in US dollars">
        <thead><tr><th scope="col">Service, sizing and calculation</th><th scope="col">Component</th><th scope="col">WAF pillar / CAF focus</th><th scope="col">Monthly USD</th></tr></thead>
        <tbody>{shown.map(line => <tr key={line.role}>
          <th scope="row">{line.priced?.role ?? line.role}
            <small>{line.service} · {line.region} · {line.priced?.detail ?? line.basis}</small>
            {line.priced && <>
              <small>{line.priced.commitment}</small>
              <small className={s.formula}><QuoteFormula parts={line.priced.usageParts} currency="USD" fallback={line.priced.usage} /></small>
            </>}
          </th>
          <td>{line.component}</td>
          <td>{line.pillar} / {line.area}</td>
          <td data-charge={line.priced?.monthly}>{usd(line.monthly)}</td>
        </tr>)}</tbody>
        <tfoot><tr><th scope="row" colSpan={3}>{selected === null ? "Monthly estimate" : "Component subtotal"} · USD</th>
          <td>{usd(selected === null ? total : shown.reduce((sum, line) => sum + line.monthly, 0))}</td></tr></tfoot>
      </table>}
    </section>
  </>;
}
