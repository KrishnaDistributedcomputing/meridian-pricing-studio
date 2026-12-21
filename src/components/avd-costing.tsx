"use client";

import { CurrencyReview } from "./currency-review";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { regionById, regionLabel, regionsByGeography } from "@/lib/azure/regions";
import { useDisplayFormat } from "@/lib/display-client";
import { chargeLabel } from "@/lib/architecture/charge-label";
import {
  allowances, avdCsv, defaults, displayAmount, externalAccess, extraKeys, GUIDE, GUIDE_REGION, ledger, MONTH, plans, priceAvd, services,
  type Configuration, type Estimate, type Plan, type Rates, type RetailCard, type Side,
} from "@/lib/avd/model";
import { isAvdRegion as isRegion } from "@/lib/avd/scenario";
import { AvdSettings } from "./avd-settings";
import { AvdField } from "./avd-field";
import { AvdDiagram } from "./avd-diagram";
import s from "./avd-costing.module.css";

const groups = regionsByGeography().filter(group => group.geography !== "Global");

// Sizing (host counts, hours and profile space) remains available during a lookup.
// Never supply Canadian rates to another region or expose a synthetic zero quote.
const unpriced: Rates = {
  payg: NaN, reserved: NaN, savings: NaN, disk: NaN, files: NaN, apps: NaN, desktop: NaN,
  v2: { storage: NaN, iops: NaN, throughput: NaN },
};

function validCard(card: RetailCard, region: string) {
  if (card?.region !== region || !card.rates || !Number.isFinite(Date.parse(card.pricedAt))) return false;
  const { payg, reserved, savings, disk, files, apps, desktop, v2 } = card.rates;
  const positive = (value?: number) => value !== undefined && Number.isFinite(value) && value > 0;
  return [payg, reserved, savings, disk].every(positive)
    && (files === undefined ? !!v2 : positive(files))
    && [apps, desktop].every(value => value === undefined || positive(value))
    && card.externalAvailable === (apps !== undefined && desktop !== undefined)
    && (!v2 || [v2.storage, v2.iops, v2.throughput].every(positive));
}

const panels = ["internal", "external"] as const;
const purchase = Object.keys(plans) as Plan[];
const extraDetails = {
  extraNetwork: { id: "network", base: "network" },
  extraSecurity: { id: "security", base: "security" },
  audit: { id: "audit", base: "logs" },
  governance: { id: "governance" },
  recovery: { id: "recovery", base: "backup" },
} as const;

const AvdContext = createContext<{ estimate: Estimate; config: Configuration; source: string; region: string; rates?: Rates; setSpares: (side: Side, count: number) => void } | null>(null);

export function useAvdEstimate() {
  const value = useContext(AvdContext);
  if (!value) throw new Error("useAvdEstimate must be used inside AvdCosting.");
  return value;
}

function exportEstimate(data: string) {
  const url = URL.createObjectURL(new Blob(["\ufeff" + data], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "Meridian-AVD-CAD.csv";
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function AvdCosting({ children, initialRegion = GUIDE_REGION }: { children?: ReactNode; initialRegion?: string }) {
  const [region, setRegion] = useState(isRegion(initialRegion) ? initialRegion : "");
  const home = region === GUIDE_REGION;
  const name = region ? regionLabel(region) : "Region required";
  const access = regionById(region).access;
  const { money, date, dateTime, rate, settings } = useDisplayFormat();
  const count = (value: number) => value.toLocaleString(settings.locale);
  const unit = (value: number) => {
    // Preserve effective hourly rates to the same ten places as the original cost breakdown.
    const digits = (value.toFixed(10).split(".")[1] ?? "").replace(/0+$/, "").length;
    return rate(value, "CAD", Math.max(2, digits));
  };
  const cad = (amount: number, empty?: string) => chargeLabel(displayAmount(amount), "CAD", money, empty);
  const [c, set] = useState<Configuration>(defaults);
  const [card, setCard] = useState<RetailCard>();
  const [guide, setGuide] = useState(false);
  const [resetId, setResetId] = useState(0);
  const [busy, setBusy] = useState(!!region);
  const [error, setError] = useState("");
  const [comparison, setComparison] = useState<{ before: number; after: number }>();
  const request = useRef<AbortController | null>(null);
  const revision = useRef(0);

  function change(next: Partial<Configuration>) {
    revision.current += 1;
    set(current => ({ ...current, ...next }));
    setComparison(undefined);
  }
  const retail = !guide && card?.region === region ? card : undefined;
  const guideShown = home && !retail && !c.v2;
  const regional = guideShown ? GUIDE : retail?.rates;
  const needsAccess = !!retail && externalAccess(c, retail.rates).charge === undefined;
  const needsV1 = !!regional && !c.v2 && !regional.files;
  const needsV2 = !!regional && c.v2 && !regional.v2;
  const rates = needsAccess || needsV1 || needsV2 ? undefined : regional;
  const estimate = priceAvd(c, rates ?? unpriced);
  const { internal, external, sum, cost, perUser } = estimate;
  const extras = sum("extras");
  const enabledPools = Number(internal.users > 0) + Number(external.users > 0);
  const guideDate = date("2026-11-04");
  const source = retail ? "Azure retail · " + dateTime(retail.pricedAt)
    : guideShown ? "Guide snapshot · " + guideDate : busy ? "Checking regional Azure prices…" : "Regional rates unavailable";

  async function refresh(force: boolean, target = region) {
    if (!target) return;
    const initialRevision = revision.current;
    request.current?.abort();
    const ctrl = new AbortController();
    request.current = ctrl;
    setBusy(true);
    setError("");
    setComparison(undefined);
    const path = target === GUIDE_REGION ? "/api/avd" : "/api/avd?region=" + encodeURIComponent(target);
    try {
      const response = await fetch(path, { method: force ? "POST" : "GET", cache: "no-store", signal: ctrl.signal });
      const next = await response.json() as RetailCard & { error?: string };
      if (ctrl.signal.aborted) return;
      if (!response.ok || !validCard(next, target)) {
        setCard(undefined);
        const note = next?.region === target && typeof next.error === "string" ? " " + next.error : "";
        setError("Azure rates are unavailable for " + regionLabel(target) + "." + note);
        return;
      }
      if (force && initialRevision === revision.current) {
        if (rates && (c.v2 ? next.rates.v2 : next.rates.files) && externalAccess(c, next.rates).charge !== undefined) {
          const amount = priceAvd(c, next.rates).sum("budget");
          setComparison({ before: sum("budget"), after: amount });
        }
        setGuide(false);
      }
      setCard(next);
    } catch {
      if (!ctrl.signal.aborted) {
        setCard(undefined);
        setError("Azure rates are unavailable for " + regionLabel(target) + ". Try refreshing the regional prices.");
      }
    } finally {
      if (!ctrl.signal.aborted) setBusy(false);
    }
  }

  useEffect(() => {
    void refresh(false);
    return () => request.current?.abort();
  }, []);

  function selectRegion(next: string, restore = false) {
    if (!isRegion(next)) return;
    request.current?.abort();
    setRegion(next);
    setCard(undefined);
    setError("");
    setGuide(restore);
    revision.current += 1;
    setComparison(undefined);
    const url = new URL(window.location.href);
    if (next === GUIDE_REGION) url.searchParams.delete("region");
    else url.searchParams.set("region", next);
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    void refresh(false, next);
  }

  function chooseGuide(enabled: boolean) {
    if (!home) return;
    setGuide(enabled);
    change(enabled ? { v2: false } : {});
  }
  function reset() {
    setResetId(id => id + 1);
    change(defaults);
    if (!home) selectRegion(GUIDE_REGION, true);
    else setGuide(true);
  }

  function pool(side: Side) {
    const isInternal = side === "internal";
    const data = estimate[side];
    const p = c[side];
    const adjust = (key: keyof typeof p, n: number) => {
      const patch: Partial<Configuration> = { [side]: { ...p, [key]: n } };
      if (side === "external" && key === "users" && c.active === p.users) {
        patch.active = n;
        if (c.desktops === c.active) patch.desktops = n;
      }
      change(patch);
    };
    const name = isInternal ? "Internal" : "External";
    const appsOnly = data.active - data.desktops;
    // While editing a multi-digit active count, the first digit may briefly cap the
    // displayed desktop count. Keep a mixed allocation until the user changes it.
    const setActive = (active: number) => change(c.desktops === c.active ? { active, desktops: active } : { active });
    return <section className={s.pool} data-off={!p.users} key={side} aria-label={name + " host pool"} data-pool={side}>
      <div className={s.poolTitle}>
        <div><h3>{name} users</h3><p>{isInternal ? "Employees and vendors working for you" : "Customers of your commercial service"}</p></div>
        <strong>{rates ? cad(data.budget, "Pool off") : "Unpriced"}</strong>
      </div>
      <div className={s.fields}>
        <AvdField id={isInternal ? "avd-internal-users" : "avd-external-users"} external={!isInternal} field="users" value={p.users} max={1000} set={n => adjust("users", n)} />
        <AvdField field="peak" value={data.peak} max={data.active} set={n => adjust("peak", n)} />
        <AvdField field="density" value={p.density} min={1} max={100} set={n => adjust("density", n)} />
        <AvdField field="spare" value={data.spare} max={p.users ? 500 : 0} set={n => adjust("spare", n)} />
        <AvdField field="business" value={p.business} max={MONTH} set={n => adjust("business", n)} />
        <AvdField field="baseline" value={data.baseline} max={data.hosts} set={n => adjust("baseline", n)} />
        <AvdField field="profile" value={p.profile} min={1} max={100} set={n => adjust("profile", n)} />
        <div className={s.arithmetic}>
          <span>Current pool size</span>
          <strong>{data.demand} demand + {data.spare} spare = {data.hosts} hosts</strong>
          <span>{data.hosts} × {p.business} h + {data.baseline} × {MONTH - p.business} h = {count(data.hours)} VM-hours</span>
          <span>{count(data.profiles)} GiB in Azure Files · {data.hosts} OS disks</span>
          {c.v2 && <span>{count(data.iops)} IOPS · {count(data.throughput)} MiB/s provisioned</span>}
        </div>
      </div>
      <h4>{isInternal ? "Eligible licences" : "Monthly access"}</h4>
      <div className={s.fields}>
        {isInternal ? <>
          <AvdField field="licensed" value={Math.min(c.licensed, p.users)} max={p.users} set={licensed => change({ licensed })} />
          <AvdField field="licence" value={c.licence} fraction set={licence => change({ licence })} />
        </> : <>
          <AvdField field="active" value={data.active} max={p.users} set={setActive} />
          <AvdField field="desktops" value={data.desktops} max={data.active} set={desktops => change({ desktops })} />
        </>}
      </div>
      <p className={s.subtext}>{isInternal
        ? !data.users ? "The internal pool is off."
          : !data.newLicences ? "Existing licences cover all internal users."
          : !c.licence ? data.newLicences + " new licences need a contracted price. No licence cost is included."
          : data.newLicences + " new × " + cad(c.licence) + " = " + cad(data.access) + ". Enter your contracted price."
        : !data.users ? "The external pool is off. No external access fees are included."
        : !data.active ? "No active customers this month. Profile storage and configured pool costs still apply."
        : !rates ? "The access subtotal requires local prices for the active user types."
        : [
            data.desktops && rates.desktop ? data.desktops + " desktops × " + unit(rates.desktop) : "",
            appsOnly && rates.apps ? appsOnly + " RemoteApp only × " + unit(rates.apps) : "",
          ].filter(Boolean).join(" + ") + " = " + cad(data.access) + ". Each person counts once."}</p>
      {!isInternal && data.users > 0 && <div className={s.inline}>
        <button type="button" aria-pressed={data.desktops === 0} disabled={!data.active} onClick={() => change({ desktops: 0 })}>RemoteApp only</button>
        <button type="button" aria-pressed={data.desktops === data.active && data.active > 0} disabled={!data.active} onClick={() => change({ desktops: data.active })}>All desktops</button>
      </div>}
      {data.users > 0 && (!data.peak || !data.business || (data.business < MONTH && data.baseline < 2)) && <p className={s.caveat}>
        {data.peak && data.business ? "" : "Check whether this pool needs a peak window. "}
        {data.business === MONTH ? "" : data.baseline === 1 ? "One off-hours host leaves no spare if it fails." : !data.baseline ? "No hosts run outside peak hours." : ""}
      </p>}
    </section>;
  }

  const selectedHours = sum("baseHours");
  const remainingHours = sum("burstHours");
  const workings: Record<Plan, string> | undefined = rates && {
    payg: count(sum("hours")) + " VM-hours × " + unit(rates.payg),
    baseline: count(selectedHours) + " h × " + unit(rates.reserved) + " plus " + count(remainingHours) + " h PAYG",
    fleet: count(sum("hosts") * MONTH) + " h × " + unit(rates.reserved),
    savings: (sum("baseline") ? unit(sum("baseline") * rates.savings) + "/h committed × 730 h plus " : "No hourly commitment · ") + count(remainingHours) + " h PAYG",
  };
  const planHelp: Record<Plan, string> = {
    payg: "Pay as you go for the hours each host runs. A host running only during a 220-hour peak incurs 220 hours of compute.",
    baseline: "Reserve only the hosts that stay on all month. With 10 peak hosts and 2 always on, reserve 2 and pay hourly for the other 8.",
    fleet: "Commit to every peak host for the full term. Reserving 10 hosts costs 7,300 equivalent hours a month even if you run them for fewer hours.",
    savings: "Commit to hourly spend based on the always-on hosts. If the hourly commitment is CAD 1 and eligible usage is CAD 0.80, the remaining CAD 0.20 expires.",
  };
  return <div className={s.explorer} id="avd-calculator">
    <header className={s.header}>
      <h1>Azure Virtual Desktop costing</h1>
      <p>Size two host pools, compare purchasing options and trace each cost from session hosts to user access.</p>
      <nav aria-label="AVD costing sections">
        <a href="#avd-identity">Identity &amp; security</a>
        {children && <a href="#avd-architecture">Full architecture</a>}
        <a href="#avd-pools">Host pools</a><a href="#avd-compute">Compute options</a>
        <a href="#avd-storage">Storage &amp; services</a><a href="#avd-allowances">Extra allowances</a>
        <a href="#avd-budget">Budget</a><a href="#avd-guide">Deployment guide</a>
      </nav>
    </header>
    <div className={s.rateBar}>
      <div>
        <strong>{name} · D8s v5 · CAD</strong>
        <span role="status">{busy && regional ? "Checking Azure prices. Showing " : ""}{source}{retail?.cached ? " · cached up to 6 h" : ""}</span>
      </div>
      <div className={s.controls}>
        <label className={s.region}>
          <span>Azure region</span>
          <select aria-label="Azure region" aria-describedby="avd-region-help" className="text-input" value={region} onChange={event => selectRegion(event.target.value)}>
            {!region && <option value="" disabled>Select an Azure region</option>}
            {groups.map(group => <optgroup key={group.geography} label={group.geography}>
              {group.regions.map(item => <option key={item.id} value={item.id}>{item.name}{item.access && " · " + item.access}</option>)}
            </optgroup>)}
          </select>
        </label>
        <label className={s.region}>
          <span>Price source</span>
          <select aria-label="Price source" aria-describedby="avd-source-help" className="text-input" value={guideShown ? "guide" : "azure"}
            disabled={!home || !card} onChange={event => chooseGuide(event.target.value === "guide")}>
            <option value="azure">Azure retail</option>
            {home && <option value="guide">Guide rates · {guideDate}</option>}
          </select>
        </label>
        <button type="button" className="btn quiet" onClick={() => void refresh(true)} disabled={busy || !region}>Refresh Azure prices</button>
      </div>
    </div>
    <div className={s.rateHelp}>
      <span id="avd-region-help">Choose the region where both pools will run. Selecting East US, for example, uses East US prices in CAD.</span>
      <span id="avd-source-help">Azure retail checks regional list prices. The dated guide lets you repeat the Canada Central example at its original rates.</span>
    </div>
    <AvdSettings region={region} config={c} restore={(settings, recheck) => {
      setResetId(id => id + 1);
      setGuide(false);
      change(settings);
      if (recheck) void refresh(false);
    }} />
    {!region && <p role="alert" className={s.caveat}>This link has no valid Azure region. Select one to price the workload.</p>}
    {access && <p role="status" className={s.caveat}>{name} {access === "restricted" ? "has restricted access" : "is in preview"}. Verify subscription access and service availability before planning a deployment.</p>}
    {error && <p role="alert" className={s.caveat}>{error} {guideShown ? "The dated guide is shown for Canada Central." : "The budget is withheld until prices are verified."}</p>}
    {retail?.externalAvailable === false && !needsAccess && <p role="status" className={s.caveat}>Some external access rates are unavailable in {name}. The current user mix does not use those rates.</p>}
    {needsAccess && <p role="alert" className={s.caveat}>External user access rates are missing for the active user mix in {name}. Review the <a href="#avd-external-users">external pool</a> or select another region.</p>}
    {needsV1 && <p role="alert" className={s.caveat}>Azure Files Premium LRS v1 rates are unavailable for {name}. Choose <a href="#avd-storage">provisioned v2</a> or another region.</p>}
    {needsV2 && <p role="alert" className={s.caveat}>Azure Files SSD LRS v2 rates are unavailable for {name}. Choose <a href="#avd-storage">provisioned v1</a> or another region.</p>}
    {rates && comparison && <p role="status" className={s.notice}>Monthly budget before refresh was {cad(comparison.before)}. Refreshed budget is {cad(comparison.after)} with the same quantities.</p>}
    {rates && <div className={s.stats} aria-label="Monthly cost components">
      <div><span>A · Infrastructure</span><b>{cad(sum("infrastructure"))}</b></div>
      <div><span>B · User access</span><b>{cad(sum("access"), "No added cost")}</b></div>
      <div><span>C · Support</span><b>{cad(sum("support"), "Not added")}</b></div>
      <div><span>Recurring / month</span><b>{cad(sum("recurring"))}</b></div>
    </div>}
    {rates && <CurrencyReview from="CAD" rows={[
      ["Monthly infrastructure",sum("infrastructure")], ["Monthly access",sum("access")], ["Monthly support",sum("support")],
      ["Recurring per month",sum("recurring")], ["Monthly budget with reserve",sum("budget")], ["One-time setup",sum("setup")],
      ["First year with setup",sum("budget") * 12 + sum("setup")],
    ]}/>}
    <AvdDiagram internal={internal} external={external} monthly={rates ? sum("budget") : null} regionName={name} />
    <p className={s.subtext}>The budget includes a {c.reserve}% reserve on infrastructure. Service allowances, internal licences, support and setup use editable assumptions. Taxes are excluded.</p>
    <section id="avd-pools" className={s.section}>
      <div className={s.heading}>
        <h2>Size the host pools</h2>
        <div className={s.actions}>
          <label className={s.helpToggle}>
            <input type="checkbox" defaultChecked aria-controls="avd-pool-fields" /> Show help and examples
          </label>
          <button type="button" className="btn quiet" onClick={reset}>{home ? "Restore guide example" : "Reset to Canada Central guide"}</button>
        </div>
      </div>
      <p>Start with the number of people in each pool. Select <b>Pool off</b> to exclude one or <b>Custom value</b> to enter your own number. Percentage choices set a headcount. Review peak sessions after changing the number of users.</p>
      <p className={s.subtext}>Both pools run Windows 11 Enterprise multi-session in separate subscriptions under one Microsoft Entra tenant.</p>
      <div className={s.jump}><a href="#avd-internal-users">Internal users</a><a href="#avd-external-users">External users</a><a href="#avd-budget">Budget</a></div>
      <div className={s.pools} id="avd-pool-fields" key={resetId}>{panels.map(pool)}</div>
    </section>
    <section id="avd-compute" className={s.section}>
      <h2>Compare compute commitments</h2>
      <p>Choose a plan to update the entire budget. Each option covers the same {count(sum("hours"))} VM-hours. Reservations and the savings plan show a monthly equivalent over a one-year term.</p>
      <div role="group" aria-label="Compute purchasing options" className={s.plans}>
        {purchase.map(key => <button type="button" key={key} aria-pressed={c.plan === key} aria-describedby={"avd-plan-" + key} onClick={() => change({ plan: key })}>
          <span>{plans[key]}</span>
          <strong>{rates ? cad(cost(key), "No billed hours") : "Unpriced"}</strong>
          <small id={"avd-plan-" + key}>{planHelp[key]}</small>
          {workings && <small className={s.working}>{workings[key]}</small>}
        </button>)}
      </div>
      {rates && <p className={s.notice}>A single reserved host breaks even at {Math.ceil(MONTH * rates.reserved / rates.payg)} hours per month when no other usage absorbs the commitment. The baseline covers {sum("baseline")} always-on hosts. The savings plan commits spend per hour. Unused hourly benefit expires.</p>}
    </section>
    <section id="avd-storage" className={s.section}>
      <h2>Size persistent storage and services</h2>
      <div className={s.settings}>
        <div className={s.files}>
          <div>
            <label className={s.numeric}>
              <span>Azure Files for FSLogix profiles</span>
              <select aria-describedby="avd-files-help avd-files-examples" className="text-input" value={c.v2 ? "v2" : "v1"} onChange={event => change({ v2: event.target.value === "v2" })}>
                <option value="v1" disabled={!!regional && !regional.files}>Premium LRS · provisioned v1</option>
                <option value="v2" disabled={!regional?.v2}>SSD LRS · provisioned v2</option>
              </select>
            </label>
            <p id="avd-files-help">FSLogix keeps user profiles on Azure Files so settings follow users across hosts. Both choices use locally redundant storage (LRS).</p>
            {rates ? <>
              <p>{count(sum("hosts"))} P10 disks × {unit(rates.disk)}/month. Disks and profiles stay billed while hosts are deallocated.</p>
              {c.v2 && rates.v2 ? <p>Each share uses Microsoft’s recommended performance for its size. Per hour, multiply provisioned GiB by {unit(rates.v2.storage)}, IOPS over {count(3000)} by {unit(rates.v2.iops)} and MiB/s over 100 by {unit(rates.v2.throughput)}. Apply 730 hours, with a 32 GiB minimum per share.</p>
                : rates.files && <p>{count(sum("profiles"))} GiB × {unit(rates.files)} per GiB-month. Each active pool has a separate share with a 100 GiB minimum. {guideShown ? "The original example uses v1. Choose Azure retail to check provisioned v2 prices." : !rates.v2 && "Provisioned v2 prices are unavailable here."}</p>}
            </> : <p>Storage rates and totals will appear once all required prices are available for {name}.</p>}
          </div>
          <div className={s.storageHelp} id="avd-files-examples">
            <strong>Provisioned v1</strong>
            <span>Capacity determines included performance. For example, a pool with one 30 GiB profile still needs a 100 GiB share.</span>
            <strong>Provisioned v2</strong>
            <span>Capacity, operations per second (IOPS) and transfer speed are priced separately. For 3,000 GiB, this estimate provisions 6,000 IOPS and 400 MiB/s.</span>
          </div>
        </div>
        <div>
          <div className={s.heading}>
            <h3>Base amounts per pool · CAD</h3>
            <label className={s.helpToggle}>
              <input type="checkbox" defaultChecked aria-controls="avd-base-fields" /> Show help and examples
            </label>
          </div>
          <p>These amounts are examples. Replace them with your costs for <b>one</b> pool. Azure price refreshes leave them unchanged.</p>
          <div className={s.fields} id="avd-base-fields" key={resetId}>
            {services.map(key => <AvdField key={key} field={key} value={c[key]} set={n => change({ [key]: n })} fraction />)}
            <AvdField field="support" value={c.support} set={support => change({ support })} fraction />
            <AvdField field="setup" value={c.setup} set={setup => change({ setup })} fraction />
            <AvdField field="reserve" max={100} value={c.reserve} set={reserve => change({ reserve })} fraction />
          </div>
          <p>Each enabled pool incurs its own monthly amounts and one setup charge. Enter shared costs once under extra allowances below.</p>
        </div>
      </div>
    </section>
    <section id="avd-allowances" className={s.section}>
      <div className={s.heading}>
        <h2>Extra allowances · CAD per month</h2>
        <button type="button" className="btn quiet" disabled={!extraKeys.some(key => c[key] > 0)}
          onClick={() => change({ extraNetwork: 0, extraSecurity: 0, audit: 0, governance: 0, recovery: 0 })}>Clear extras</button>
      </div>
      <p>Enter the uncovered amount <b>once across all pools</b>. Choose <b>No allowance</b> for costs already covered. These example amounts stay fixed when Azure prices refresh.</p>
      <div className={s.extraRows} key={resetId}>
        {extraKeys.map(key => {
          const item = extraDetails[key];
          const id = "avd-allowance-" + item.id;
          return <AvdField key={key} field={key} id={id} value={c[key]} set={n => change({ [key]: n })} fraction>
            {key === "extraSecurity" ? <strong>Identity and security in the base budget · {cad(sum("identity") + sum("security"))}</strong> : "base" in item ? <strong>{allowances[item.base]} in the base budget · {cad(sum(item.base))}</strong> : <strong>Check your support agreement before adding this charge.</strong>}
          </AvdField>;
        })}
      </div>
      <div className={s.extraSummary} role="status">
        {enabledPools ? <>
          <strong>{!extras ? "No extra allowances added" : c.reserve
            ? <>{cad(extras)} extra infrastructure + {cad(extras * c.reserve / 100)} reserve = {cad(extras * (1 + c.reserve / 100))} added to the monthly budget</>
            : <>{cad(extras)} added to the monthly budget with no reserve</>}</strong>
          <span>{enabledPools === 2 ? "Split equally across both pools. Any odd cent goes to Internal." : "The enabled pool receives the entire amount."} <a href="#avd-budget">View budget →</a></span>
        </> : <span>Both pools are off. Enable a <a href="#avd-pools">host pool</a> to include these amounts.</span>}
      </div>
    </section>
    <section id="avd-budget" className={s.section}>
      <div className={s.heading}>
        <h2>Customer budget</h2>
        <button type="button" className="btn primary" disabled={!rates || busy} onClick={() => rates && exportEstimate(avdCsv(c, rates, retail ? source : "Guide snapshot · Nov 4, 2026", name))}>Download CSV</button>
      </div>
      {rates ? <>
      <p>{name} · {source} · {plans[c.plan]} · CAD before tax. Recurring cost per registered user is {sum("users") ? cad(perUser) : "unavailable without users"}. Totals use unrounded rates.</p>
      <div className={s.scroll} role="region" aria-label="AVD budget by pool" tabIndex={0}>
        <table className={s.table}>
          <thead><tr><th scope="col">Monthly unless marked</th><th scope="col">Internal</th><th scope="col">External</th><th scope="col">Combined</th></tr></thead>
          <tbody>{ledger.filter(([, key]) => c.v2 || !["iopsCost", "throughputCost"].includes(key)).map(([group, key, label]) =>
            <tr key={key} data-total={["infrastructure", "recurring", "budget", "firstYear"].includes(key)}>
              <th scope="row">{group && group + " · "}{label}</th>
              <td>{cad(internal[key], !internal.users ? "Pool off" : key === "access" && !internal.newLicences ? "Already licensed" : "Not added")}</td>
              <td>{cad(external[key], !external.users ? "Pool off" : key === "access" && !external.active ? "No active users" : "Not added")}</td>
              <td>{cad(sum(key), enabledPools ? "Not added" : "Pools off")}</td>
            </tr>)}</tbody>
        </table>
      </div>
      </> : <p>{name} · No verified budget. Your inputs are preserved. <a href="#avd-calculator">Review the regional prices</a>.</p>}
      <p>Annual budget includes 12 steady months plus their reserves. First-year budget adds setup once. Add regional recovery charges under <a href="#avd-allowances">extra allowances</a>. Price migration waves, dual running and application licences separately.</p>
    </section>
    {children && <AvdContext.Provider value={{ estimate, config: c, source, rates, region, setSpares: (side, spare) => change({ [side]: { ...c[side], spare } }) }}>{children}</AvdContext.Provider>}
    <section id="avd-guide" className={s.section}>
      <h2>Deployment guide</h2>
      <details open>
        <summary>Which users need access rights?</summary>
        <p>Classify the purpose of the work. Employees and contractors working on your behalf need qualifying internal rights. Verify licences such as Microsoft 365 E3, E5 or Business Premium in the providing tenant. Assign the user or group to the correct application group.</p>
        <p>For a commercial hosted service, enrol the external subscription in per-user pricing. A customer using both RemoteApp and a desktop pays only the desktop tier. Keep internal sessions on the unenrolled subscription to avoid charging for the same access twice. Confirm rights to Office and other applications separately.</p>
        <p>This estimate uses base VM compute for registered Windows client hosts under the applicable AVD licensing benefit. Check the Windows_Client setting. Windows Server needs a separate RDS licensing assessment and does not support external commercial AVD per-user pricing.</p>
        <a href="https://learn.microsoft.com/en-us/azure/virtual-desktop/licensing">Microsoft licensing guidance</a>
        <a href="https://learn.microsoft.com/en-us/azure/virtual-desktop/enroll-per-user-access-pricing">Subscription enrolment</a>
        <a href="https://learn.microsoft.com/en-us/azure/virtual-desktop/apply-windows-license">Session host configuration</a>
      </details>
      <details>
        <summary>How do host pools, scaling and recovery work?</summary>
        <p>Users discover published applications or desktops through an AVD workspace. Session hosts run them. Size each pool by rounding peak sessions divided by tested density up to a whole host and adding running spares. A personal desktop requires its own assigned host.</p>
        <p>Allow for startup, sign-in peaks, image updates, session drain and maintenance. Confirm unused VMs actually deallocate. A spare can absorb reconnects after a host failure. This single-region model assumes no guarantee of session continuity or regional failover.</p>
        <p>Restrict application group membership, separate subnets and profile permissions, and validate network paths to identity, DNS and file shares. Test restoring a profile, rebuilding an image and reconnecting users. Quote redundant storage, a recovery region and recovery exercises before promising a recovery time.</p>
        <a href="https://learn.microsoft.com/en-us/azure/virtual-desktop/terminology">AVD terminology</a>
        <a href="https://learn.microsoft.com/en-us/azure/virtual-desktop/autoscale-create-assign-scaling-plan">Scaling plans</a>
        <a href="https://learn.microsoft.com/en-us/azure/storage/files/virtual-desktop-workloads">Profile workloads</a>
      </details>
      <details>
        <summary>How can I validate the cost?</summary>
        <p>Compare the pool schedule with AVD Insights and actual billing in Azure Cost Management. Confirm regional rates, commitment scope and eligible usage. Verify share throughput, IOPS, growth, snapshots and additional disks. Add agreement terms only once to each applicable price.</p>
        <p>Azure retail uses Microsoft’s CAD price feed. The Canada Central guide snapshot uses rates from {guideDate}. Both include illustrative operating allowances until you replace them. The CSV records assumptions, effective unit rates and the detailed budget.</p>
        <a href="https://azure.microsoft.com/en-ca/pricing/details/virtual-desktop/">AVD pricing</a>
        <a href="https://azure.microsoft.com/en-ca/pricing/details/storage/files/">Files pricing</a>
        <a href="https://learn.microsoft.com/en-us/azure/storage/files/understanding-billing">Storage billing</a>
        <a href="https://learn.microsoft.com/en-us/azure/cost-management-billing/savings-plan/savings-plan-overview">Savings plans</a>
      </details>
    </section>
    <div className={s.related}>
      <Link href="/architectures/avd">100-user reference architecture</Link>
      <Link href="/?model=avd#cost-models">Open a separate 100-user quote →</Link>
    </div>
  </div>;
}
