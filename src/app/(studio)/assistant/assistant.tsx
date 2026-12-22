"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { REGIONS, regionsByGeography } from "@/lib/azure/regions";
import { CURRENCIES } from "@/lib/pricing/types";
import { currentCustomer } from "@/lib/recent";
import { api } from "@/components/api";
import { call, generate, message, type Architecture, type Baselines, type Customer, type Draft, type Model, type Workspace } from "./workflow";
import { PlanningAgent } from "./planning-agent";
import type { Scenario } from "./intent";
import { Results } from "./results";
import css from "./assistant.module.css";

type Choice = { id: string; name: string; status: string };
type Setup = { workspace: Workspace; customers: Choice[]; architectures: Architecture[] };
const regions = regionsByGeography().filter(group => group.geography !== "Global");

function Region({ name, label, initial, optional = false }: { name: string; label: string; initial: string; optional?: boolean }) {
  return <label>{label}
    <select name={name} required={!optional} defaultValue={REGIONS.some(r => r.id === initial && r.id !== "global") ? initial : ""}>
      <option value="">Choose a region</option>
      {regions.map(group => <optgroup key={group.geography} label={group.geography}>
        {group.regions.map(r => <option value={r.id} key={r.id}>{r.name}{r.access ? " · " + r.access : ""}</option>)}
      </optgroup>)}
    </select>
  </label>;
}

export function Assistant({ initialPrompt = "" }: { initialPrompt?: string }) {
  const [manual,setManual]=useState(false);
  const [preset,setPreset]=useState<Scenario>();
  const [setup, setSetup] = useState<Setup>();
  const [customerId, setCustomerId] = useState("personal");
  const [architectureId, setArchitectureId] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    async function load() {
      const workspace = await call<Workspace>("workspace_context", {}, signal);
      const [{ architectures }, { customers }] = await Promise.all([
        call<{ architectures: Architecture[] }>("architecture_search", { workspaceId: workspace.workspaceId, limit: 100 }, signal),
        api<{ customers: Choice[] }>("/api/customers", { signal }),
      ]);
      if (signal.aborted) return;
      const active = customers.filter(c => c.status === "active");
      const recent = currentCustomer(workspace.workspaceId);
      if (recent && active.some(c => c.id === recent.id)) setCustomerId(recent.id);
      setSetup({ workspace, customers: active, architectures });
    }
    void load().catch(cause => { if (!signal.aborted) setError(message(cause)); });
    return () => controller.abort();
  }, []);
  const selected = setup?.architectures.find(a => a.architectureId === architectureId);
  const [locked, setLocked] = useState(false);
  return <div className={"page " + css.page}>
    <header className="page-head">
      <div><div className="kicker">Azure planning</div>
        <h1>Ask Meridian</h1>
        <p>Describe a workload to get Azure costs, a numbered design and a deployment plan. No resources are deployed.</p>
      </div>
      <div className={css.actions}>
        <Link href="/agents" className="btn">Connect an MCP agent</Link>
        {setup && !setup.workspace.temporary && <Link href="/assistant?tab=activity" className="btn">Activity &amp; saved drafts</Link>}
      </div>
    </header>
    {error ? <p role="alert" className={css.alert}>{error}</p> : !setup ? <p role="status">Loading your workspace…</p> : <>
      {setup.workspace.temporary && <p className={css.note} role="status">Temporary draft · Private storage is unavailable. Download your results before leaving this page. Review and save are unavailable.</p>}
      <section className={"card " + css.card}>
        <div className={css.row}>
          <div className={css.mode} role="group" aria-label="Planning mode">
            <button type="button" aria-pressed={!manual} disabled={locked} onClick={()=>setManual(false)}>Ask the agent</button>
            <button type="button" aria-pressed={manual} disabled={locked} onClick={()=>setManual(true)}>Enter manually</button>
          </div>
          <span>{setup.workspace.name}</span>
        </div>
        <div className={css.grid}>
          <label>Customer
            <select disabled={locked} value={customerId} onChange={e => { setPreset(undefined); setCustomerId(e.target.value); }}>
              <option value="personal">Personal draft</option>
              {setup.customers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          {manual && <label>Reference architecture
            <select disabled={locked} value={architectureId} onChange={e => { setPreset(undefined); setArchitectureId(e.target.value); }}>
              <option value="">Choose from {setup.architectures.length} designs</option>
              {setup.architectures.map(a => <option key={a.architectureId} value={a.architectureId}>{a.title}</option>)}
            </select>
          </label>}
        </div>
        {manual && <p className="muted">{selected?.purpose || "Choose a design to see its Azure regions, sizing and assumptions."}{" "}
          {selected && <Link href={"/architectures/" + selected.architectureId}>Inspect architecture</Link>}
          {!setup.customers.length && <Link href="/customers">Set up a customer</Link>}
        </p>}
      </section>
      {!manual ? <PlanningAgent key={customerId} workspace={setup.workspace} customerId={customerId} initialPrompt={initialPrompt}
        architectures={setup.architectures} lock={setLocked} edit={scenario=>{
          setArchitectureId(scenario.model.architectureId);setPreset(scenario);setManual(true);
        }} /> : selected && <Configure preset={preset} key={customerId + "/" + architectureId} workspace={setup.workspace} architecture={selected} customerId={customerId} lock={setLocked} />}
    </>}
  </div>;
}

type Props = { preset?: Scenario; workspace: Workspace; architecture: Architecture; customerId: string; lock: (value: boolean) => void };

function Carrier({ circuit }: { circuit: number }) {
  const [enabled, setEnabled] = useState(false);
  const prefix = "carrier" + circuit;
  return <div>
    <label className={css.check}>
      <input type="checkbox" name={prefix} checked={enabled} onChange={e => setEnabled(e.target.checked)} />
      Add provider quote for circuit {circuit}
    </label>
    {enabled && <div className={css.grid}>
      <label>Provider<input required name={prefix + "Provider"} maxLength={160} /></label>
      <label>Peering location<input required name={prefix + "Location"} maxLength={160} /></label>
      <label>Monthly fee<input required name={prefix + "Monthly"} type="number" step="0.01" min="0" /></label>
      <label>Installation fee<input required name={prefix + "Setup"} type="number" step="0.01" min="0" /></label>
      <label>Quote reference<input required name={prefix + "Ref"} maxLength={128} placeholder="ER-123" /></label>
      <label>Quote date<input required name={prefix + "Date"} type="date" /></label>
      <label>Valid through (optional)<input name={prefix + "Expiry"} type="date" /></label>
    </div>}
  </div>;
}

function Configure({ workspace, architecture, customerId, lock, preset }: Props) {
  const [scope, setScope] = useState<{ model: Model; customer: Customer; costs: Baselines }>();
  const [error, setError] = useState("");
  const [task, setTask] = useState(preset?.task ?? "plan");
  const [circuits, setCircuits] = useState(preset?.quantities.circuits ?? 1);
  const [stage, setStage] = useState("");
  const [draft, setDraft] = useState<Draft>();
  const controller = useRef<AbortController | null>(null);
  const workspaceId = workspace.workspaceId;
  const { architectureId, catalogVersion } = architecture;
  useEffect(() => {
    const loader = new AbortController();
    const signal = loader.signal;
    async function load() {
      const [model, { customers }, costs] = await Promise.all([
        call<Model>("architecture_get", { workspaceId, architectureId, catalogVersion }, signal),
        call<{ customers: Customer[] }>("customer_resolve", { workspaceId, customerId }, signal),
        customerId === "personal" ? { uploads: [], sheets: [], nextCursor: null }
          : call<Baselines>("costs_list", { workspaceId, customerId, limit: 100 }, signal),
      ]);
      const customer = customers.find(c => c.customerId === customerId);
      if (!customer) throw new Error("Choose a customer available in this workspace.");
      if (!signal.aborted) setScope({ model, customer, costs });
    }
    void load().catch(cause => { if (!signal.aborted) setError(message(cause)); });
    return () => { loader.abort(); controller.current?.abort(); };
  }, [workspaceId, architectureId, catalogVersion, customerId]);
  if (!scope) return error ? <p role="alert" className={css.alert}>{error}</p> : <p role="status">Checking customer and design…</p>;
  const { customer, costs, model } = scope;
  const context = { workspaceId, customerId };
  const currency = preset?.currency || customer.currency || workspace.defaultCurrency;
  async function more(cursor: string) {
    setError("");
    setStage("Loading more customer records");
    lock(true);
    const c = controller.current = new AbortController();
    try {
      const next = await call<Baselines>("costs_list", { workspaceId, customerId, cursor, limit: 100 }, c.signal);
      setScope({ model, customer, costs: {
        uploads: [...costs.uploads, ...next.uploads], sheets: [...costs.sheets, ...next.sheets], nextCursor: next.nextCursor,
      } });
    } catch (cause) { if (!c.signal.aborted) setError(message(cause)); }
    finally { controller.current = null; setStage(""); lock(false); }
  }
  const controls = [
    ["privateEndpoints", "Additional private endpoints", 200],
    ["keyVaultBlocks", "Key Vault operation blocks", 100000],
    ["auditGB", "Additional audit data (GB)", 5000],
    ["recoveryGB", "Additional recovery data (GB)", 1000000],
  ] as const;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (controller.current) return;
    const data = new FormData(event.currentTarget);
    const read = (key: string) => String(data.get(key) ?? "").trim();
    const number = (key: string) => read(key) ? Number(read(key)) : undefined;
    const { signal } = controller.current = new AbortController();
    setError("");
    lock(true);
    try {
      const start = read("start"), end = read("end");
      if ((start || end) && (!start || !end || start >= end)) throw new Error("Enter a complete change window with an end after the start.");
      const baseline = [...costs.uploads, ...costs.sheets].find(b => JSON.stringify(b.ref) === read("baseline"));
      const extras = controls.filter(([key]) => Number(read(key)) > 0);
      const quotes = [1, 2].filter(n => read("carrier" + n)).map(circuit => {
        const prefix = "carrier" + circuit;
        const expiry = read(prefix + "Expiry");
        if (expiry && expiry < read(prefix + "Date")) throw new Error("The provider quote expires before its issue date.");
        return {
          circuit, currency: read("currency"), provider: read(prefix + "Provider"),
          peeringLocation: read(prefix + "Location"), sourceId: read(prefix + "Ref"),
          monthly: read(prefix + "Monthly"), upfront: read(prefix + "Setup"),
          quotedAt: read(prefix + "Date") + "T00:00:00Z", expiresAt: expiry ? expiry + "T23:59:59Z" : undefined,
        };
      });
      const next = await generate({
        context, model, task, temporary:workspace.temporary, environment: read("environment"), requirements: read("requirements"), baseline,
        providerQuotes: quotes.length ? quotes : undefined,
        region: read("region"), secondaryRegion: read("secondaryRegion") || undefined, currency: read("currency"),
        rtoMinutes: number("rto"), rpoMinutes: number("rpo"),
        changeWindow: start ? { start: new Date(start + "Z").toISOString(), end: new Date(end + "Z").toISOString() } : undefined,
        quantities: Object.fromEntries(model.fields.map(f => [f.key, Number(read("quantity_" + f.key))])),
        additionalControls: extras.length ? Object.fromEntries(extras.map(([key]) => [key, Number(read(key))])) : undefined,
      }, signal, setStage);
      if (!signal.aborted) setDraft(next);
    } catch (cause) {
      if (!signal.aborted) setError(message(cause));
    } finally {
      controller.current = null;
      setStage("");
      lock(false);
    }
  }
  return <>
    <form onSubmit={submit} hidden={!!draft}>
      <fieldset disabled={!!stage} className={"card " + css.card}>
        <h2>Set the assumptions</h2>
        <div className={css.grid}>
          <label>Prepare
            <select value={task} onChange={e => setTask(e.target.value)}>
              <option value="plan">Estimate, design and deployment plan</option>
              <option value="design">Estimate and written design</option>
              <option value="estimate">Estimate only</option>
            </select>
          </label>
          {customerId !== "personal" && <label>Compare with
            <select name="baseline">
              <option value="">No comparison</option>
              {([["Uploaded costs", costs.uploads], ["Saved sheets", costs.sheets]] as const).map(([group, rows]) =>
                rows.length > 0 && <optgroup key={group} label={group}>
                  {rows.map(b => <option value={JSON.stringify(b.ref)} key={JSON.stringify(b.ref)} disabled={b.visibility === "hidden"}>{b.title} · v{b.ref.version} · {b.currency || "Price hidden"}</option>)}
                </optgroup>)}
            </select>
          </label>}
          {task === "plan" && <label>Environment
            <select name="environment" defaultValue={preset?.environment}><option value="pilot">Pilot</option><option value="development">Development</option><option value="test">Test</option><option value="production">Production</option></select>
          </label>}
          <Region name="region" label="Azure region" initial={preset?.region || customer.region || workspace.defaultRegion || model.primaryRegion} />
          {model.secondaryRegion && <Region name="secondaryRegion" label="Recovery region" initial={preset?.secondaryRegion || model.secondaryRegion} />}
          <label>Currency<select name="currency" defaultValue={CURRENCIES.some(c => c === currency) ? currency : ""} required>
            <option value="">Choose currency</option>{CURRENCIES.map(c => <option value={c} key={c}>{c}</option>)}
          </select></label>
        </div>
        {costs.nextCursor && <div><button type="button" className="btn" onClick={() => void more(costs.nextCursor!)}>Load more comparison records</button></div>}
        <p className="muted">Check the suggested region and currency for {customer.displayName}. Regional prices depend on the selected services.</p>
        <div className={css.grid}>
          {model.fields.map(f => <label key={f.key}>{f.label}
            <input name={"quantity_" + f.key} defaultValue={preset?.quantities[f.key] ?? f.default} type="number" required min={f.minimum} max={f.maximum} step={f.step}
              onChange={e => { if (f.key === "circuits" && e.target.value) setCircuits(Number(e.target.value)); }} />
            <small>{f.minimum}–{f.maximum} · increments of {f.step}</small>
          </label>)}
        </div>
        {architectureId === "expressroute" && <details>
          <summary>ExpressRoute carrier costs</summary>
          <p>Use current quotes in the selected currency. Omitted carrier charges stay unpriced. Confirm quoted fees and physical path diversity separately.</p>
          <Carrier circuit={1} />
          {circuits === 2 && <Carrier circuit={2} />}
        </details>}
        <details><summary>Assumptions and optional controls</summary>
          <ul>{[...model.assumptions, ...model.exclusions.map(t => "Excluded · " + t)].map((t, i) => <li key={i}>{t}</li>)}</ul>
          <p>Add usage beyond the template only. Leave zero to keep the original scope.</p>
          <div className={css.grid}>{controls.map(([key, label, max]) => <label key={key}>{label}
            <input type="number" name={key} min="0" max={max} defaultValue="0" />
          </label>)}</div>
        </details>
        {task !== "estimate" && <>
          <label>Design requirements
            <textarea name="requirements" defaultValue={preset?.requirements} rows={3} maxLength={1200} placeholder="For example, keep data in Canada and plan for the loss of one peering site." />
            <small>These notes guide the written design. Change quantities above to change the price. Leave credentials out.</small>
          </label>
          <details><summary>Recovery objectives{task === "plan" && " and change window"}</summary>
            <div className={css.grid}>
              {architectureId === "expressroute" && !model.secondaryRegion && <div>
                <Region name="secondaryRegion" label="Proposed recovery region (unpriced)" initial={preset?.secondaryRegion || ""} optional />
                <small>For the design only. Price the recovery gateway, copies and compute separately.</small>
              </div>}
              <label>Target recovery time (minutes)<input type="number" name="rto" defaultValue={preset?.rtoMinutes} min="0" max="1000000000" placeholder="120" /></label>
              <label>Maximum data loss (minutes)<input type="number" name="rpo" defaultValue={preset?.rpoMinutes} min="0" max="1000000000" placeholder="15" /></label>
              {task === "plan" && <><label>Start (UTC)<input type="datetime-local" name="start" /></label><label>End (UTC)<input type="datetime-local" name="end" /></label></>}
            </div>
          </details>
        </>}
      </fieldset>
      {error && <p role="alert" className={css.alert}>{error}</p>}
      <div className={css.actions}>
        <button type="submit" disabled={!!stage} className="btn primary">Generate draft</button>
        {stage && <button type="button" className="btn" onClick={() => controller.current?.abort()}>Cancel</button>}
        <span role="status">{stage ? stage + "…" : workspace.temporary?"Download this draft before leaving.":"You’ll review the result before saving."}</span>
      </div>
    </form>
    {draft && <Results draft={draft} context={workspace.temporary ? undefined : context} edit={() => setDraft(undefined)} />}
  </>;
}
