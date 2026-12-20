"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { REGIONS } from "@/lib/azure/regions";
import { useDisplayFormat } from "@/lib/display-client";
import { formatPercent } from "@/lib/format";
import { HOURS_PER_MONTH } from "@/lib/pricing/types";
import { computeDetail, getVmSpec } from "@/lib/vm/specs";
import { Pager, SortTh, useTable, type Sorters } from "./data-table";
import { DiffBar, HBars } from "./charts";
import { api } from "./api";
import { Field, Segmented } from "./ui";

type Rates = { payg?: number; spot?: number; low?: number; sp1?: number; sp3?: number; ri1?: number; ri3?: number };
type RegionRow = { region: string; name: string; geography: string; linux: Rates; windows: Rates };
type View = {
  spec: {
    sku: string;
    vcpus: number;
    memoryGiB: number;
    memorySource: string;
    architecture: string;
    generation: string;
    gpus: number;
    gpuName: string | null;
    tempDiskGiB: number;
    tempSource: string;
    maxDataDisks: number;
    premiumStorage: boolean;
    iops: number;
    throughputMiBps: number;
    ioSource: string;
    maxNics: number;
    acceleratedNetworking: boolean | null;
    networkSource: string;
    chips: { token: string; meaning: string }[];
    family: string;
    familyBlurb: string;
    computeClass?: string;
    seriesTag?: string;
    computeNote?: string;
    computeDetail?: string;
    advertisedVcpus?: number;
    constrainedVcpus?: number | null;
  };
  currency: string;
  source: string;
  fetchedAt: string;
  regions: RegionRow[];
  stats: { min: number | null; max: number | null; median: number | null; spreadPct: number | null; regionCount: number };
  cheaper: { sku: string; diffPct: number | null } | null;
  alternatives: { sku: string; vcpus: number; memoryGiB: number; architecture: string; why: string; linuxHourly: number | null; windowsHourly: number | null; diffPct: number | null }[];
};

type Offered = { region: string; zones: string[] }[] | null;

type PricedRegion = RegionRow & { price: number };
type Alternative = View["alternatives"][number];
const NO_ALTERNATIVES: Alternative[] = [];

const REGION_SORTERS: Sorters<PricedRegion> = {
  name: (row) => row.name,
  geography: (row) => row.geography,
  price: (row) => row.price,
};

const ALT_SORTERS: Sorters<Alternative> = {
  sku: (alt) => alt.sku,
  why: (alt) => alt.why,
  vcpus: (alt) => alt.vcpus,
  memory: (alt) => alt.memoryGiB,
  linux: (alt) => alt.linuxHourly,
  windows: (alt) => alt.windowsHourly,
  diff: (alt) => alt.diffPct,
};

export function VmPage({ sku, focusRegion = "", offered = null, offeredAsOf = null }: { sku: string; focusRegion?: string; offered?: Offered; offeredAsOf?: string | null }) {
  const { money, rate, dateTime, settings } = useDisplayFormat();
  const router = useRouter();
  const focusGeo = REGIONS.find((region) => region.id === focusRegion)?.geography ?? "all";
  const [currency, setCurrency] = useState("USD");
  const [period, setPeriod] = useState<"hour" | "month" | "year">("month");
  const [os, setOs] = useState<"linux" | "windows">("linux");
  const [tier, setTier] = useState<"standard" | "spot" | "low">("standard");
  const [model, setModel] = useState<"payg" | "ri-1" | "ri-3" | "sp-1" | "sp-3">("payg");
  const [viewMode, setViewMode] = useState<"chart" | "table">("chart");
  const [geo, setGeo] = useState(focusGeo);
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setBusy(true);
    void api<View>(`/api/vm/${encodeURIComponent(sku)}?currency=${currency}&region=canadacentral`)
      .then((data) => { setView(data); setError(""); })
      .catch((reason: Error) => setError(reason.message))
      .finally(() => setBusy(false));
  }, [sku, currency]);

  const rows = useMemo(() => {
    if (!view) return [];
    return view.regions
      .filter((row) => geo === "all" || row.geography === geo)
      .map((row) => ({ ...row, price: priceOf(os === "linux" ? row.linux : row.windows, tier, model) }))
      .filter((row) => row.price != null)
      .sort((a, b) => (a.region === focusRegion ? -1 : b.region === focusRegion ? 1 : 0)) as (RegionRow & { price: number })[];
  }, [view, geo, os, tier, model, focusRegion]);

  const spec = view?.spec ?? localSpec(sku);
  const focus = rows[0];
  const start = view?.stats.min ?? null;
  const priceCurrency = view?.currency ?? currency;
  const hourly = (value: number) => rate(value, priceCurrency, value >= 1 ? 3 : 4);
  const formatPrice = (value: number) => period === "hour" ? hourly(value) : money(value, priceCurrency);
  const month = (value: number) => money(extend(value, "month"), priceCurrency);
  const geos = [...new Set((view?.regions ?? []).map((row) => row.geography))];
  const regionTable = useTable(rows, REGION_SORTERS, { resetKey: `${geo}|${os}|${tier}|${model}` });
  const altTable = useTable(view?.alternatives ?? NO_ALTERNATIVES, ALT_SORTERS);

  async function addToSheet() {
    try {
    const quoted = await api<{ lines: unknown[]; unitsPerUsd: number; fxSource: string }>("/api/prices/quote", {
      method: "POST",
      body: JSON.stringify({ currency, drafts: [{ kind: "vm", role: spec.sku, sku: spec.sku, region: focus?.region || "canadacentral", os, model: tier === "spot" ? "spot" : tier === "low" ? "low" : model, quantity: 1, hoursPerMonth: 730 }] }),
    });
    const created = await api<{ sheet: { id: string } }>("/api/sheets", {
      method: "POST",
      body: JSON.stringify({ document: { name: spec.sku, currency, defaultRegion: focus?.region || "canadacentral", items: quoted.lines, unitsPerUsd: quoted.unitsPerUsd, fxSource: quoted.fxSource } }),
    });
    router.push(`/s/${created.sheet.id}`);
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "Could not add that size.";
      if (message.toLowerCase().includes("sign in")) {
        router.push(`/login?next=${encodeURIComponent(`/vm/${sku}`)}`);
        return;
      }
      setError(message);
    }
  }

  const shortName = spec.sku.replace("Standard_", "");
  return (
    <div className="page">
      <header className="vm-head">
        <div className="crumbs"><span>Microsoft Azure</span><span>/</span><span>{spec.sku}</span></div>
        <div className="vm-title-row">
          <h1 className="sku-title">{shortName}</h1>
          <button type="button" className="btn primary" onClick={() => void addToSheet()}>Add to a what-if sheet</button>
        </div>
        <p className="vm-sub">
          {spec.vcpus} vCPU, {spec.memoryGiB} GiB{view ? `, priced in ${view.stats.regionCount} regions` : ""}.
          {start != null ? ` From ${month(start)} a month on Linux pay as you go.` : ""}
        </p>
        <p className="faint vm-stamp">{view ? `Prices ${view.source === "live" ? "read live" : view.source} · ${dateTime(view.fetchedAt)}` : "Regional rates load from the public Azure Retail Prices API."}</p>
        {error ? <p className="warn">{error}</p> : null}
      </header>
      <div className="chips">
        {spec.chips.map((chip, index) => (
          <span key={`${chip.token}-${index}`} style={{ display: "contents" }}>
            {index > 0 ? <span className="chip-arrow">→</span> : null}
            <span className="chip"><b>{chip.token}</b><span>{chip.meaning}</span></span>
          </span>
        ))}
      </div>
      <section className={`sku-note ${spec.computeClass || "dedicated"}`} aria-label="Key facts">
        <div className="section-label">{spec.seriesTag || spec.family}</div>
        <p>{spec.computeDetail || spec.computeNote}</p>
        <KeyFacts view={view} month={month} sku={spec.sku} />
      </section>
      {offered ? <OfferedRegions offered={offered} asOf={offeredAsOf} /> : null}
      <div className="split">
        <section className="card pad">
          <div className="section-label">Compute and network</div>
          <div className="kpi-grid">
            <Gauge label="vCPU" value={`${spec.vcpus}`} width={Math.min(100, spec.vcpus * 4)} note={spec.family} />
            <Gauge label="Memory" value={`${spec.memoryGiB}`} unit="GiB" width={Math.min(100, spec.memoryGiB)} note={spec.memorySource} />
            <Gauge label="Temp disk" value={spec.tempDiskGiB ? `${spec.tempDiskGiB}` : "None"} unit={spec.tempDiskGiB ? "GiB" : undefined} width={Math.min(100, spec.tempDiskGiB / 4)} note={spec.tempSource} />
            <Gauge label="NICs" value={`${spec.maxNics}`} width={Math.min(100, spec.maxNics * 12)} note={spec.acceleratedNetworking ? "accelerated" : "standard"} />
          </div>
          <p className="muted">{spec.familyBlurb}. Architecture {spec.architecture}. Network figures are {spec.networkSource}.</p>
        </section>
        <section className="card pad">
          <div className="section-label">Storage and IOPS · {spec.ioSource}</div>
          <div className="kpi-grid">
            <Gauge label="Data disks" value={`${spec.maxDataDisks}`} width={Math.min(100, spec.maxDataDisks * 3)} note={spec.premiumStorage ? "premium capable" : "standard"} />
            <Gauge label="IOPS" value={spec.iops.toLocaleString(settings.locale)} width={Math.min(100, spec.iops / 800)} note={spec.ioSource === "catalog" ? "Microsoft, uncached" : "derived band"} />
            <Gauge label="Throughput" value={`${spec.throughputMiBps}`} unit="MiB/s" width={Math.min(100, spec.throughputMiBps / 4)} note={spec.ioSource === "catalog" ? "Microsoft, uncached" : "derived band"} />
            <Gauge label="GPU" value={spec.gpus ? `${spec.gpus}× ${spec.gpuName}` : "None"} width={spec.gpus ? 70 : 4} note={spec.gpus ? "catalog" : "none"} />
          </div>
        </section>
      </div>

      <section className="card pad" style={{ marginTop: 16 }}>
        <div className="panel-title">
          <h2>Regional prices</h2>
          <span className="muted">{busy ? "Refreshing…" : `${rows.length} regions`}</span>
        </div>
        <div className="btn-row" style={{ marginBottom: 12 }}>
          <Field label="Currency"><select className="text-input" value={currency} onChange={(event) => setCurrency(event.target.value)}>{["USD", "CAD", "EUR", "GBP", "AUD", "JPY", "INR"].map((code) => <option key={code}>{code}</option>)}</select></Field>
          <Field label="Period"><Segmented value={period} onChange={setPeriod} label="Period" options={[{ value: "hour", label: "Hour" }, { value: "month", label: "Month" }, { value: "year", label: "Year" }]} /></Field>
          <Field label="OS"><Segmented value={os} onChange={setOs} label="Operating system" options={[{ value: "linux", label: "Linux" }, { value: "windows", label: "Windows" }]} /></Field>
          <Field label="Tier"><Segmented value={tier} onChange={setTier} label="Tier" options={[{ value: "standard", label: "Standard" }, { value: "spot", label: "Spot" }, { value: "low", label: "Low priority" }]} /></Field>
          <Field label="Payment" hint="Reserved prices are the full term commitment, shown here as an hourly or monthly equivalent.">
            <select className="text-input" value={model} onChange={(event) => setModel(event.target.value as typeof model)}>
              <option value="payg">Pay as you go</option>
              <option value="sp-1">1 year savings plan</option>
              <option value="sp-3">3 year savings plan</option>
              <option value="ri-1">1 year reserved</option>
              <option value="ri-3">3 year reserved</option>
            </select>
          </Field>
          <Field label="Geography">
            <select className="text-input" value={geo} onChange={(event) => setGeo(event.target.value)}>
              <option value="all">All</option>
              {geos.map((item) => <option key={item}>{item}</option>)}
            </select>
          </Field>
          <Segmented value={viewMode} onChange={setViewMode} label="View" options={[{ value: "chart", label: "Chart" }, { value: "table", label: "Table" }]} />
        </div>
        {!view ? <p>The table below is the hardware context for this size. Pay-as-you-go, reservation, and savings-plan rates appear here after the Retail Prices response returns.</p> : null}
        {view && view.stats.min != null && view.stats.max != null ? (
          <p className="muted num">Cheapest {formatPrice(extend(view.stats.min, period))} · median {view.stats.median != null ? formatPrice(extend(view.stats.median, period)) : "—"} · highest {formatPrice(extend(view.stats.max, period))} · spread {view.stats.spreadPct != null ? formatPercent(view.stats.spreadPct) : "—"}</p>
        ) : view ? <p className="warn">No published rate for this combination.</p> : null}
        {viewMode === "chart" ? (
          <>
            {rows.length > 1 ? <p className="muted">Bar length is the spread from the cheapest region to the highest. Green is cheapest, blue is near the median, and amber is highest.</p> : null}
            <HBars scale="spread" rows={[...rows].sort((a, b) => a.price - b.price).map((row) => ({ label: row.name, value: extend(row.price, period) }))} format={formatPrice} />
          </>
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead><tr><SortTh table={regionTable} sortKey="name">Region</SortTh><SortTh table={regionTable} sortKey="geography">Geography</SortTh><SortTh table={regionTable} sortKey="price" numeric className="right">Price</SortTh></tr></thead>
              <tbody>
                {regionTable.rows.map((row) => <tr key={row.region}><td>{row.name}</td><td>{row.geography}</td><td className="right num">{formatPrice(extend(row.price, period))}</td></tr>)}
              </tbody>
            </table>
            <Pager table={regionTable} label="regions" />
          </div>
        )}
      </section>

      {focus ? (
        <section className="card pad" style={{ marginTop: 16 }}>
          <h2>Ways to pay · {focus.name}</h2>
          <HBars
            rows={modelRows(os === "linux" ? focus.linux : focus.windows).map((row) => ({ label: row.label, value: extend(row.hourly, "month"), tone: row.tone }))}
            format={(value) => money(value, priceCurrency)}
          />
        </section>
      ) : null}

      <section style={{ marginTop: 16 }}>
        <h2>Similar sizes</h2>
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <SortTh table={altTable} sortKey="sku">Size</SortTh>
                <SortTh table={altTable} sortKey="why">Why</SortTh>
                <SortTh table={altTable} sortKey="vcpus" numeric>vCPU</SortTh>
                <SortTh table={altTable} sortKey="memory" numeric>Memory</SortTh>
                <SortTh table={altTable} sortKey="linux" numeric className="right">Linux</SortTh>
                <SortTh table={altTable} sortKey="windows" numeric className="right">Windows</SortTh>
                <SortTh table={altTable} sortKey="diff" numeric>Versus this size</SortTh>
              </tr>
            </thead>
            <tbody>
              {altTable.rows.map((alt) => (
                <tr key={alt.sku}>
                  <td><Link href={`/vm/${encodeURIComponent(alt.sku)}`}>{alt.sku.replace("Standard_", "")}</Link> <Link className="muted" href={`/compare/${encodeURIComponent(spec.sku)}-vs-${encodeURIComponent(alt.sku)}`}>compare</Link></td>
                  <td style={{ whiteSpace: "normal" }}>{alt.why}</td>
                  <td className="num">{alt.vcpus}</td>
                  <td className="num">{alt.memoryGiB} GiB</td>
                  <td className="right num">{alt.linuxHourly != null ? hourly(alt.linuxHourly) : "—"}</td>
                  <td className="right num">{alt.windowsHourly != null ? hourly(alt.windowsHourly) : "—"}</td>
                  <td><DiffBar ratio={alt.diffPct} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pager table={altTable} label="sizes" />
        </div>
      </section>
    </div>
  );
}

type Fact = { label: string; value: string; note: string; tone?: "good"; href?: string };

function keyFacts(view: View, month: (hourly: number) => string): Fact[] {
  const priced = view.regions.filter((row) => row.linux.payg != null);
  if (!priced.length) return [];
  const lowest = Math.min(...priced.map((row) => row.linux.payg as number));
  const cheapest = priced.filter((row) => row.linux.payg === lowest);
  const home = cheapest[0];
  const facts: Fact[] = [{
    label: "Lowest price",
    value: `${month(lowest)}/mo`,
    note: `Linux pay as you go · ${home.name}${cheapest.length > 1 ? ` +${cheapest.length - 1} more` : ""}`,
  }];
  const commitments = [
    { name: "3 year reserved", hourly: home.linux.ri3 != null ? home.linux.ri3 / 26280 : null },
    { name: "3 year savings plan", hourly: home.linux.sp3 ?? null },
    { name: "1 year reserved", hourly: home.linux.ri1 != null ? home.linux.ri1 / 8760 : null },
  ].filter((item): item is { name: string; hourly: number } => item.hourly != null && item.hourly < lowest);
  if (commitments.length) {
    const best = commitments.reduce((a, b) => (b.hourly < a.hourly ? b : a));
    facts.push({ label: "Best commitment", value: `${month(best.hourly)}/mo`, note: `${best.name} · saves ${formatPercent(1 - best.hourly / lowest)}`, tone: "good" });
  }
  if (home.windows.payg != null) {
    const extra = home.windows.payg - lowest;
    facts.push({
      label: "Windows",
      value: `${month(home.windows.payg)}/mo`,
      note: extra > 0 ? `+${month(extra)}/mo license · Hybrid Benefit removes it` : "Same as Linux here",
    });
  }
  if (view.cheaper && view.cheaper.diffPct != null) {
    facts.push({
      label: "Cheaper alternative",
      value: view.cheaper.sku.replace("Standard_", ""),
      note: `${formatPercent(Math.abs(view.cheaper.diffPct))} less on Linux`,
      tone: "good",
      href: `/vm/${encodeURIComponent(view.cheaper.sku)}`,
    });
  } else if (home.linux.spot != null) {
    facts.push({ label: "Spot", value: `${month(home.linux.spot)}/mo`, note: "Can be evicted · batch and dev only" });
  }
  return facts;
}

function KeyFacts({ view, month, sku }: { view: View | null; month: (hourly: number) => string; sku: string }) {
  if (!view) return <p className="muted vm-facts-empty">Loading prices for {sku.replace("Standard_", "")}…</p>;
  const facts = keyFacts(view, month);
  if (!facts.length) return <p className="muted vm-facts-empty">No published Linux pay-as-you-go rate for this size.</p>;
  return (
    <dl className="vm-facts">
      {facts.map((fact) => (
        <div key={fact.label} className={fact.tone === "good" ? "vm-fact good-fact" : "vm-fact"}>
          <dt>{fact.label}</dt>
          <dd className="num">{fact.href ? <Link href={fact.href}>{fact.value}</Link> : fact.value}</dd>
          <dd className="vm-fact-note">{fact.note}</dd>
        </div>
      ))}
    </dl>
  );
}

function localSpec(sku: string): View["spec"] {
  const spec = getVmSpec(sku);
  return {
    sku: spec.sku,
    vcpus: spec.vcpus,
    memoryGiB: spec.memoryGiB,
    memorySource: spec.memorySource,
    architecture: spec.architecture,
    generation: spec.generation,
    gpus: spec.gpus,
    gpuName: spec.gpuName,
    tempDiskGiB: spec.tempDiskGiB,
    tempSource: spec.tempSource,
    maxDataDisks: spec.maxDataDisks,
    premiumStorage: spec.premiumStorage,
    iops: spec.iops,
    throughputMiBps: spec.throughputMiBps,
    ioSource: spec.ioSource,
    maxNics: spec.maxNics,
    acceleratedNetworking: spec.acceleratedNetworking,
    networkSource: spec.networkSource,
    chips: spec.decode.chips,
    family: spec.decode.familyLabel,
    familyBlurb: spec.decode.familyBlurb,
    computeClass: spec.computeClass,
    seriesTag: spec.seriesTag,
    computeNote: spec.computeNote,
    computeDetail: computeDetail(spec),
    advertisedVcpus: spec.advertisedVcpus,
    constrainedVcpus: spec.constrainedVcpus,
  };
}

function Gauge({ label, value, unit, width, note }: { label: string; value: string; unit?: string; width: number; note: string }) {
  return (
    <div className="kpi">
      <span>{label}</span>
      <b className="num">{value}{unit ? <small>{unit}</small> : null}</b>
      <div className="gauge" aria-hidden="true"><i style={{ width: `${Math.max(4, width)}%` }} /></div>
      <span>{note}</span>
    </div>
  );
}

function priceOf(rates: Rates, tier: string, model: string): number | null {
  if (tier === "spot") return rates.spot ?? null;
  if (tier === "low") return rates.low ?? null;
  if (model === "sp-1") return rates.sp1 ?? null;
  if (model === "sp-3") return rates.sp3 ?? null;
  if (model === "ri-1") return rates.ri1 != null ? rates.ri1 / 8760 : null;
  if (model === "ri-3") return rates.ri3 != null ? rates.ri3 / 26280 : null;
  return rates.payg ?? null;
}

function extend(hourly: number, period: "hour" | "month" | "year"): number {
  if (period === "month") return hourly * HOURS_PER_MONTH;
  if (period === "year") return hourly * 8760;
  return hourly;
}

function modelRows(rates: Rates): { label: string; hourly: number; tone?: "good" | "warn" }[] {
  const rows: { label: string; hourly: number; tone?: "good" | "warn" }[] = [];
  if (rates.payg != null) rows.push({ label: "Pay as you go", hourly: rates.payg });
  if (rates.sp1 != null) rows.push({ label: "1 year savings plan", hourly: rates.sp1, tone: "good" });
  if (rates.sp3 != null) rows.push({ label: "3 year savings plan", hourly: rates.sp3, tone: "good" });
  if (rates.ri1 != null) rows.push({ label: "1 year reserved", hourly: rates.ri1 / 8760, tone: "good" });
  if (rates.ri3 != null) rows.push({ label: "3 year reserved", hourly: rates.ri3 / 26280, tone: "good" });
  if (rates.spot != null) rows.push({ label: "Spot", hourly: rates.spot, tone: "warn" });
  if (rates.low != null) rows.push({ label: "Low priority", hourly: rates.low, tone: "warn" });
  return rows;
}

/** Where Microsoft offers this size, from the Resource SKUs snapshot; zones show where a size can be zonal. */
function OfferedRegions({ offered, asOf }: { offered: NonNullable<Offered>; asOf: string | null }) {
  const { date } = useDisplayFormat();
  const names = new Map(REGIONS.map((region) => [region.id, region]));
  const zonal = offered.filter((row) => row.zones.length > 0).length;
  const groups = new Map<string, { region: string; name: string; zones: string[] }[]>();
  for (const row of offered) {
    const known = names.get(row.region);
    const geography = known?.geography ?? "Other";
    groups.set(geography, [...(groups.get(geography) ?? []), { ...row, name: known?.name ?? row.region }]);
  }
  return (
    <section className="card pad offered-regions" aria-labelledby="offered-title">
      <div className="section-label" id="offered-title">Offered in {offered.length} regions · {zonal} with availability zones</div>
      {offered.length === 0 ? <p className="muted">Microsoft lists no region where this size can be deployed.</p> : (
        <div className="offered-groups">
          {[...groups].map(([geography, rows]) => (
            <div key={geography}>
              <h3>{geography}</h3>
              <ul>
                {rows.map((row) => (
                  <li key={row.region} title={row.zones.length ? `Zones ${row.zones.join(", ")}` : "No availability zones"}>
                    {row.name}{row.zones.length ? <small> · {row.zones.length} zones</small> : null}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
      <p className="muted">From Microsoft&apos;s Resource SKUs API{asOf ? `, ${date(asOf)}` : ""}. A size listed here can still be short of capacity; request it on the <Link href="/capacity">Capacity</Link> page.</p>
    </section>
  );
}
