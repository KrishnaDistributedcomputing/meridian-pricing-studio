"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { validInputs, withControls, modelReturnKey as returnKey } from "@/lib/cost-models/controls";
import { ModelRegions } from "./model-regions";
import { locate, locationQuery, moved, placement, type Placement } from "@/lib/cost-models/regions";
import { regionLabel } from "@/lib/azure/regions";
import { chargeLabel, zeroMeterLabel } from "@/lib/architecture/charge-label";
import { apiProfiles, defaultApiProfile } from "@/lib/cost-models/serverless";
import type { CostModel, ModelQuote, ModelResult } from "@/lib/cost-models/types";
import { QuoteFormula } from "@/components/quote-display";
import { useDisplayFormat } from "@/lib/display-client";
import { forgetSession, loadSession } from "@/lib/session-client";
import { api, CHANGED_EVENT } from "./api";
import { matchesQuote } from "@/lib/architecture/comparison";
import { useStartingQuotes } from "./starting-quotes";
import s from "./model-explorer.module.css";

type Draft = Partial<Placement> & { controls?: boolean; name: string; values: number[]; share: boolean };
type Scenario = CostModel & { review?: { security: string; storage: string; ha: string; dr: string } };
type Selection = { model: Scenario; draft?: Draft; profile?: (typeof apiProfiles)[number] };
type ShareLink = { token: string; expiresAt: string };

const modelUrl = (id: string, profile?: string, query = "") => "/?model=" + encodeURIComponent(id) +
  (profile && profile !== defaultApiProfile.id ? "&profile=" + encodeURIComponent(profile) : "") + query.replace("?", "&") + "#cost-models";
const defaults = (model: CostModel) => model.inputs.map(input => input.initial);
const same = (a: number[], b: number[]) => a.length === b.length && a.every((value, i) => value === b[i]);

function resume(model: CostModel): Draft | undefined {
  try {
    const raw = sessionStorage.getItem(returnKey);
    if (!raw) return;
    sessionStorage.removeItem(returnKey);
    const draft = JSON.parse(raw);
    if (draft?.id === model.id && Date.now() - draft.at < 30 * 60_000 && typeof draft.name === "string"
      && Array.isArray(draft.values) && validInputs(draft.controls === true ? withControls(model) : model, draft.values)) return draft;
  } catch { /* Storage can be disabled. The standard model remains usable. */ }
}

function usePriceClock() {
  const [now, setNow] = useState(0);
  useEffect(() => {
    const check = () => setNow(Date.now());
    check();
    const timer = setInterval(check, 60_000);
    document.addEventListener("visibilitychange", check);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", check); };
  }, []);
  return now;
}

function expired(quote: ModelQuote, now: number) {
  return now - Date.parse(quote.pricedAt) >= 6 * 60 * 60_000;
}

// Keep presentation order separate from the catalog order used by the pricing API.
// Each short label identifies a service or scenario that distinguishes the card.
type Family = { id: string; label: string; members: Record<string, string> };
const families: Family[] = [
  { id: "web", label: "Web apps & APIs", members: {
    "app-service-sql": "App Service", "queue-workers": "Service Bus",
    "private-app": "Private Link", "serverless-api": "Azure Functions", "three-tier": "Azure SQL",
    "web-postgres": "PostgreSQL", ecommerce: "AKS storefront", "web-active-active": "Active-active",
  } },
  { id: "devops", label: "AKS & DevOps", members: {
    "container-apps": "Container Apps", aks: "Elasticsearch", "aks-prod": "Managed Redis", "dev-test": "Dev/test", "build-runners": "Linux agents",
  } },
  { id: "compute", label: "Compute & desktops", members: {
    "vm-scale-set": "VM Scale Sets", avd: "Azure Virtual Desktop", "windows-migration": "Windows Server", "file-services": "SMB",
    "hpc-batch": "Spot VMs", "sap-hana": "SAP HANA", "enterprise-bom": "Enterprise VMs",
  } },
  { id: "hybrid", label: "Hybrid connectivity", members: {
    expressroute: "ExpressRoute", "site-vpn": "Site-to-site VPN", "private-dns": "DNS Private Resolver",
    "domain-services": "AD DS and Entra", bastion: "Azure Bastion",
  } },
  { id: "network", label: "Network & recovery", members: {
    "secure-egress": "NAT Gateway", "central-monitoring": "Azure Monitor",
    "landing-zone": "Hub network", "branch-firewall": "Azure Firewall", "canada-dr": "Disaster recovery", "backup-archive": "Geo-redundancy",
  } },
  { id: "data", label: "Data & storage", members: {
    "data-factory": "Data Factory", "sql-modernization": "SQL migration", "data-warehouse": "Synapse SQL", "sftp-ingestion": "SFTP",
    "sql-ag": "SQL Server", "redis-cache": "Managed Redis", "data-platform": "Cassandra",
    "iot-streaming": "IoT Hub", "event-archive": "Event Hubs", "blob-delivery": "Blob Storage",
  } },
  { id: "ai-apps", label: "AI applications", members: {
    ai: "Azure OpenAI", "ai-copilot": "Knowledge retrieval", "ai-agents": "AI agents", "ai-search": "AI Search",
    "ai-docs": "Document Intelligence", "ai-content": "Translation", "ai-vision": "Computer vision", "ai-contact-center": "Speech",
  } },
  { id: "ai-platforms", label: "AI & ML platforms", members: {
    "tenant-gateway": "API Management", "ai-ptu": "PTUs", "ai-rag": "Private RAG",
    "ai-gpu-aks": "GPU inference", "ai-training": "H100 GPUs", "ai-mlops": "MLOps",
  } },
];

function groupedModels(models: Scenario[], terms: string[]) {
  const remaining = new Map(models.map(m => [m.id, m]));
  function group({ id, label, members }: Family) {
    const cards = Object.entries(members).flatMap(([key, tag]) => {
      const model = remaining.get(key);
      if (!model) return [];
      remaining.delete(key);
      const text = [label, tag, model.id, model.id === "expressroute" && "express route hybrid bgp circuit failover", model.title, model.purpose, model.category, regionLabel(model.region),
        model.secondaryRegion && regionLabel(model.secondaryRegion), ...model.assumptions,
        ...model.inputs.map(i => i.label)].join(" ").toLowerCase();
      return terms.every(term => text.includes(term)) ? [{ model, tag }] : [];
    });
    return { id, label, cards };
  }
  const groups = families.map(group);
  // Newly published models stay discoverable before a family is assigned.
  if (remaining.size) groups.push(group({ id: "other", label: "Other workloads",
    members: Object.fromEntries([...remaining.values()].map(model => [model.id, model.category])) }));
  return groups;
}

export function ModelExplorer({ models, children }: { models: Scenario[]; children: ReactNode }) {
  const now = usePriceClock();
  const { money } = useDisplayFormat();
  const { results, update } = useStartingQuotes(models);
  const [family, setFamily] = useState("all");
  const [search, setSearch] = useState("");
  const [active, setActive] = useState<Selection>();
  const terms = search.toLowerCase().trim().split(/\s+/);
  const groups = groupedModels(models, terms);
  const filters = [{ id: "all", label: "All workloads", count: groups.reduce((n, g) => n + g.cards.length, 0) },
    ...groups.map(g => ({ id: g.id, label: g.label, count: g.cards.length }))];
  const visible = groups.filter(g => g.cards.length && (family === "all" || g.id === family));
  const count = visible.reduce((n, g) => n + g.cards.length, 0);

  useEffect(() => {
    function navigate() {
      const params = new URLSearchParams(location.search);
      const id = params.get("model");
      const model = models.find(item => item.id === id);
      const profile = id === "serverless-api" ? apiProfiles.find(item => item.id === params.get("profile")) : undefined;
      const draft = model && resume(model);
      setActive(current => model ? current?.model.id === id && current.profile === profile ? current : { model: draft?.controls === true ? withControls(model) : model, draft, profile } : undefined);
    }
    navigate();
    window.addEventListener("popstate", navigate);
    return () => window.removeEventListener("popstate", navigate);
  }, [models]);

  const expressroute = visible.some(group => group.cards.some(card => card.model.id === "expressroute"));
  const fabric = (family === "all" || family === "data") && terms.every(term => "microsoft fabric capacity analytics power bi onelake warehouse data factory spark direct lake azure pricing costing calculator".includes(term));
  const avd = (family === "all" || family === "compute") && terms.every(term => "avd azure virtual desktop pooled access session hosts users fslogix remoteapp pricing costing calculator canada central".includes(term));
  function clearFilters() {
    setFamily("all");
    setSearch("");
  }
  function close() {
    if (history.state?.openedModel === active?.model.id) history.back();
    else {
      history.replaceState(null, "", "/#cost-models");
      setActive(undefined);
    }
  }

  return <div className={s.container}>
    <div className={s.intro}>
      <div><h2 id="cost-models-heading">{models.length} Azure cost models</h2>
        <p>Choose a workload to change regions, adjust quantities and share a quote. Starting prices use Microsoft’s Azure retail rates in USD.</p>
      </div>
      <a href="/architectures">All architectures →</a>
    </div>
    {children}
    <div className={s.toolbar} id="workload-filters" tabIndex={-1}>
      <label className={s.search}>
        <svg aria-hidden="true" viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6">
          <circle cx="8" cy="8" r="6" /><path d="M12.5 12.5 18 18" />
        </svg>
        <input type="search" aria-label="Search cost models" placeholder="Search workloads or services" value={search} onChange={event => setSearch(event.target.value)} />
      </label>
      <div className={s.status}>
        <span role="status">{count} of {models.length} models</span>
        {(search || family !== "all") && <button type="button" onClick={clearFilters}>Clear filters</button>}
      </div>
      <div className={s.filters} role="group" aria-label="Filter cost models">
        {filters.map(({id, label, count}) => <button type="button" key={id} aria-pressed={family === id}
          onClick={() => setFamily(id)}>{label}<span>{count}</span></button>)}
      </div>
    </div>
    {(fabric || avd || expressroute) && <nav aria-label="Detailed costing engines" className={s.calculators}>
      <span>Detailed designs and calculators</span>
      {expressroute && <a href="/architectures/expressroute#expressroute-connection">ExpressRoute connection and failover →</a>}
      {avd && <a href="/avd">AVD costing in 3D →</a>}
      {fabric && <a href="/fabric">Microsoft Fabric calculator →</a>}
    </nav>}
    {!count && !fabric && !avd && <div className={s.empty}>No matching workloads. Try another group or clear the filters.</div>}
    {visible.map(({ id, label, cards }, index) => <section className={s.family} key={id} aria-labelledby={"models-" + id}>
      <div className={s.familyHeading}>
        <h3 id={"models-" + id}>{label} <span>{cards.length}</span></h3>
        {index > 0 && <a href="#workload-filters">Back to filters ↑</a>}
      </div>
      <ul className={s.models} data-size={cards.length}>
      {cards.map(({ model, tag }) => {
        const result = results[model.id];
        return <li key={model.id}>
          <a href={modelUrl(model.id)} aria-haspopup="dialog" data-category={model.category} onClick={event => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
            event.preventDefault();
            history.pushState({ openedModel: model.id }, "", modelUrl(model.id));
            setActive({ model });
          }}>
            <span className={s.meta}><span>{tag}</span>{regionLabel(model.region)}</span>
            <strong>{model.title}</strong>
            <span className={s.price}>
              {result?.quote && !expired(result.quote, now) ? <span><b data-monthly={result.quote.monthly}>{chargeLabel(result.quote.monthly, "USD", money)}</b> / mo</span>
                : <span>{result ? "Check prices" : "Pricing…"}</span>}
              <span>Customize →</span>
            </span>
          </a>
        </li>;
      })}
      </ul>
    </section>)}
    {active && <ModelDetails key={modelUrl(active.model.id, active.profile?.id)} {...active} now={now} baseline={results[active.model.id]?.quote} update={update} close={close} />}
  </div>;
}

function ModelDetails({ model: reference, draft, profile, baseline: initial, update, close, now }: Selection & {
  now: number;
  baseline?: ModelQuote; update: (quote: ModelQuote) => void; close: () => void;
}) {
  const { money, dateTime } = useDisplayFormat();
  // The dialog only mounts after a client navigation or a click.
  const [selection, setSelection] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return locate(reference, draft?.region ?? params.get("region") ?? undefined,
      draft?.secondaryRegion ?? params.get("secondaryRegion") ?? undefined);
  });
  const model = selection ?? reference;
  const query = locationQuery(reference,model);
  const baseline = selection && !query && !model.withControls ? initial : undefined;
  const modal = useRef<HTMLDialogElement>(null);
  const linkField = useRef<HTMLInputElement>(null);
  const [fields, setFields] = useState(() => (draft?.values ?? profile?.values ?? defaults(model)).map(String));
  const [quote, setQuote] = useState(() => baseline && !expired(baseline, now) && same(baseline.values, fields.map(Number)) ? baseline : undefined);
  const [refresh, setRefresh] = useState(false);
  const [priceError, setPriceError] = useState(selection ? "" : "Invalid Azure region. Select a region or reset the quote.");
  const [name, setName] = useState(draft?.name ?? model.title);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState(draft ? "Your settings are restored. Review the quote before saving." : "");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [share, setShare] = useState(draft?.share ?? false);
  const [link, setLink] = useState<ShareLink>();
  const valid = fields.every(Boolean) && validInputs(model, fields.map(Number));
  const profiles = !model.withControls && model.id === "serverless-api" ? apiProfiles : [];
  const selected = profiles.find(item => same(item.values, fields.map(Number)));
  const locked = Boolean(busy || saved);
  const stale = quote && !saved && expired(quote, now);
  const canSave = !busy && !stale && !!quote && !!name.trim();
  const delta = quote && baseline && !expired(baseline, now) && !same(quote.values, baseline.values) ? quote.monthly - baseline.monthly : null;

  useEffect(() => {
    const el = modal.current!;
    el.showModal();
    return () => el.close();
  }, []);

  useEffect(() => {
    if (!valid || quote || !selection) return;
    const controller = new AbortController();
    const values = fields.map(Number);
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch("/api/cost-models", {
          method: "POST", headers: { "content-type": "application/json" },
          signal: controller.signal, body: JSON.stringify({ id: model.id, ...placement(model), controls: model.withControls, values, refresh }),
        });
        const data: ModelResult = await response.json();
        const next = data.quote;
        if (controller.signal.aborted) return;
        if (!response.ok || !matchesQuote(next, model, values)) {
          return setPriceError(data.error || "Could not confirm current Azure prices.");
        }
        setQuote(next);
        if (!model.withControls && !query && same(values, defaults(model))) update(next);
      } catch {
        if (!controller.signal.aborted) setPriceError("Could not reach Azure pricing. Please try again.");
      }
    }, refresh || same(values, defaults(model)) ? 0 : 350);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [fields, model, quote, refresh, update, valid, query, selection]);

  function reprice(next: string[], force = false, site:Placement=model) {
    const change = locate(reference,site.region,site.secondaryRegion);
    if (!change) return;
    if (!selection || moved(model,change)) {
      setSelection(change);
      if (name === model.title) setName(change.title);
    }
    // Only published profiles belong in the URL. Custom quantities stay in this tab.
    if (profiles.length || !selection || moved(model,change)) {
      const nextProfile = profiles.find(item => same(item.values, next.map(Number)));
      const url = modelUrl(model.id, nextProfile?.id, locationQuery(reference,change));
      if (url !== location.pathname + location.search + location.hash) {
        history.replaceState({ openedModel: history.state?.openedModel }, "", url);
      }
    }
    setFields(next);
    setQuote(undefined);
    setRefresh(force);
    setPriceError("");
    setNotice("");
    setError("");
  }

  function signIn() {
    try {
      sessionStorage.setItem(returnKey, JSON.stringify({ id: model.id, ...placement(model), controls: model.withControls, name, values: fields.map(Number), share, at: Date.now() }));
      window.location.assign("/login?next=" + encodeURIComponent(modelUrl(model.id, selected?.id, query)));
    } catch {
      setError("Allow storage in this tab, or sign in from another tab and return to your quote.");
    }
  }

  async function save(createLink: boolean) {
    if (!quote || !canSave) return;
    setError("");
    setNotice("");
    setBusy(saved ? "Creating link…" : "Checking Azure prices…");
    try {
      let id = saved;
      if (!id) {
        if (!(await loadSession())) return signIn();
        const response = await fetch("/api/cost-models/save", {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ id: model.id, ...placement(model), controls: model.withControls, values: quote.values, name: name.trim(), expected: quote.fingerprint }),
        });
        if (response.status === 401) { forgetSession(); return signIn(); }
        const data = await response.json();
        if (response.status === 409 && matchesQuote(data.quote, model, quote.values)) {
          setQuote(data.quote);
          if (!model.withControls && !query && same(quote.values, defaults(model))) update(data.quote);
        }
        if (!response.ok || !data.sheetId) return setError(data.error || "Could not verify the save. Check your sheets before retrying.");
        id = data.sheetId;
        setSaved(id);
        window.dispatchEvent(new Event(CHANGED_EVENT));
      }
      if (createLink) {
        setBusy("Creating link…");
        const created = await api<ShareLink>("/api/sheets/" + encodeURIComponent(id) + "/links", { method: "POST" });
        setLink(created);
      }
      setShare(false);
    } catch {
      setError("Could not confirm this action. Check your sheets and share links before trying again.");
    } finally { setBusy(""); }
  }

  async function copy() {
    if (!linkField.current) return;
    try {
      await navigator.clipboard.writeText(linkField.current.value);
      setNotice("Link copied.");
    } catch {
      linkField.current?.select();
      setNotice("Copy the selected link manually.");
    }
  }

  async function revoke() {
    if (!link || busy) return;
    setBusy("Revoking link…");
    setError("");
    setNotice("");
    try {
      await api("/api/sheets/" + encodeURIComponent(saved) + "/links/" + encodeURIComponent(link.token), { method: "DELETE" });
      setLink(undefined);
      setNotice("Link revoked.");
    } catch { setError("Could not revoke this link. Try again or manage it from the saved sheet."); }
    finally { setBusy(""); }
  }

  return <dialog className={s.dialog} ref={modal} aria-labelledby="model-title" onCancel={event => { event.preventDefault(); if (!busy) close(); }}>
    <div className={s.heading}>
      <div><span>{model.category} · {regionLabel(model.region)} · USD</span><h3 id="model-title">{model.title}</h3></div>
      <button type="button" disabled={!!busy} onClick={close} aria-label="Close cost model">×</button>
    </div>
    <div className={s.body}>
      <div className={s.result} aria-live="polite" data-total="">
        {quote ? <>
          <span>Monthly<b data-monthly={quote.monthly}>{chargeLabel(quote.monthly, "USD", money)}</b></span>
          <span>Annual<b data-annual={quote.annual}>{chargeLabel(quote.annual, "USD", money)}</b></span>
          <span>Upfront<b data-upfront={quote.upfront}>{chargeLabel(quote.upfront, "USD", money, "None")}</b></span>
        </> : <strong>{!valid ? "Check the quantities below." : priceError || (refresh ? "Refreshing Azure prices…" : "Checking Azure prices…")}</strong>}
      </div>
      {delta !== null && <p className={s.delta}>Monthly change from starting estimate <b>{delta > 0 ? "+" : ""}{money(delta, "USD")}</b></p>}
      <div className={s.content}>
        <div>
          <div className={s.sectionTitle}>
            <h4>Customize workload</h4>
            <button type="button" disabled={locked} onClick={() => reprice(defaults(model).map(String))}>Reset</button>
          </div>
          <p>{model.purpose}</p>
          <ModelRegions model={model} disabled={locked} change={site=>reprice([...fields],false,site)}/>
          {profiles.length > 0 && <div className={s.profiles} role="group" aria-label="Traffic profile">
            {profiles.map(item => <button key={item.id} type="button" aria-pressed={selected === item} disabled={locked}
              onClick={() => reprice(item.values.map(String))}>
              {item.name}<small aria-hidden="true">{item.values[1]}M calls</small>
            </button>)}
          </div>}
          <div className={s.inputs}>
            {model.inputs.map(({ label, min, max, step }, i) => {
              const n = Number(fields[i]);
              const invalid = !fields[i] || !Number.isInteger(n) || n < min || n > max || (n - min) % step !== 0;
              return <label key={label}>
                <span>{label}</span>
                {model.id === "expressroute" && i === 5 ? <select className="text-input" value={fields[i]} disabled={locked}
                  onChange={event => reprice(fields.map((v, j) => i === j ? event.target.value : v))}>
                  {[1,2,3,4].map(zone => <option key={zone} value={zone}>Zone {zone}</option>)}
                </select> : <input type="number" inputMode="numeric" value={fields[i]} required disabled={locked} min={min} max={max} step={step}
                  aria-invalid={invalid} aria-describedby={invalid ? "range-" + i : undefined}
                  onChange={event => reprice(fields.map((v, j) => i === j ? event.target.value : v))} />}
                {invalid && <small id={"range-" + i}>Enter {min} to {max} in steps of {step}.</small>}
              </label>;
            })}
          </div>
          <button className={s.secondary} type="button" disabled={locked || !valid || (!quote && !priceError)} onClick={() => reprice([...fields], true)}>
            Refresh prices
          </button>
          {quote && <p className={s.stamp}>Oldest rate fetched {dateTime(quote.pricedAt)}. {stale ? "Prices are over six hours old. Refresh prices before saving." : quote.source === "cache" ? "Cached for up to 6 hours." : "Checked directly with Azure."}</p>}
          <h4>Assumptions</h4>
          <ul className={s.assumptions}>{model.assumptions.map(item => <li key={item}>{item}</li>)}</ul>
          {model.review && <details className={s.review}>
            <summary>Deployment checks for the starting configuration</summary>
            <dl>
              <dt>Security</dt><dd>{model.review.security}</dd>
              <dt>Storage</dt><dd>{model.review.storage}</dd>
              <dt>High availability</dt><dd>{model.review.ha}</dd>
              <dt>Disaster recovery</dt><dd>{model.review.dr}</dd>
            </dl>
          </details>}
          {model.id === "avd" && <a className={s.reference} href={"/avd"+query}>Compare two AVD pools in CAD →</a>}
          <a className={s.reference} href={"/architectures/" + model.id + query} target="_blank" rel="noopener">Explore architecture, security and recovery →</a>
        </div>
        <div>
          <div className={s.sectionTitle}><h4>Monthly breakdown</h4>{quote && <span>{quote.lines.length} items</span>}</div>
          <p>Check each charge against its unit rate and usage. Totals use unrounded amounts.</p>
          {quote && <ul className={s.lines}>{quote.lines.map((line, i) =>
            <li key={i} data-monthly={line.monthly}>
              <div><b>{line.role}</b><strong>{chargeLabel(line.monthly, "USD", money, zeroMeterLabel(line.usageParts))}</strong></div>
              <span>{[line.service, line.detail].filter(Boolean).join(" · ")}</span>
              <span>{[regionLabel(line.region), line.commitment].filter(Boolean).join(" · ")}</span>
              <span className={s.calculation}><QuoteFormula parts={line.usageParts} currency="USD" fallback={line.usage} /></span>
              <i aria-hidden="true"><i style={{ width: (quote.monthly ? 100 * line.monthly / quote.monthly : 0) + "%" }} /></i>
            </li>)}</ul>}
        </div>
      </div>
    </div>
    <div className={s.footer}>
      {saved && <div className={s.saved} role="status"><span>Quote saved · <strong>{name.trim()}</strong></span>
        <a href={"/s/" + encodeURIComponent(saved)}>Open saved quote</a></div>}
      {link ? <>
        <p>Anyone with this link can view the sheet and future edits until {dateTime(link.expiresAt)}. Manage links in the saved quote.</p>
        <div className={s.actions}>
          <input ref={linkField} aria-label="Read-only link" readOnly value={window.location.origin + "/shared/" + link.token} onFocus={event => event.target.select()} />
          <button type="button" className={s.primary} disabled={!!busy} onClick={copy}>Copy link</button>
          <button type="button" className={s.secondary} disabled={!!busy} onClick={revoke}>Revoke link</button>
        </div>
      </> : <>
        {share ? <p>Anyone with this read-only link can see your saved sheet and future edits for 90 days. You can revoke the link at any time.</p>
          : !saved && <p>Saving creates a what-if sheet and checks Azure prices again. Sign-in required.</p>}
        <div className={s.actions}>
          {!saved && <label>Quote name<input aria-label="Quote name" value={name} maxLength={140} required disabled={!!busy} onChange={event => setName(event.target.value)} /></label>}
          {share ? <>
            <button type="button" className={s.primary} disabled={!canSave} onClick={() => save(true)}>{saved ? "Create read-only link" : "Save & create link"}</button>
            <button type="button" className={s.secondary} disabled={!!busy} onClick={() => { setShare(false); setError(""); }}>Cancel</button>
          </> : <>
            {!saved && <button type="button" className={s.primary} disabled={!canSave} onClick={() => save(false)}>Save quote</button>}
            <button type="button" className={saved ? s.primary : s.secondary} disabled={!canSave} onClick={() => { setShare(true); setError(""); setNotice(""); }}>Share quote</button>
            {saved && <button type="button" className={s.secondary} disabled={!!busy} onClick={() => { setSaved(""); setNotice(""); setError(""); }}>Customize a copy</button>}
          </>}
        </div>
      </>}
      {error && <p role="alert">{error}</p>}
      {(busy || notice) && <p role="status">{busy || notice}</p>}
    </div>
  </dialog>;
}
