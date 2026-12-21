"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { useDisplayFormat } from "@/lib/display-client";
import { HOURS_PER_MONTH } from "@/lib/pricing/types";
import { getVmSpec } from "@/lib/vm/specs";
import { HBars } from "./charts";
import { regionLabel } from "@/lib/azure/regions";
import { vmHourlyRate, vmQuery, type VmMarket, type VmRates as Rates } from "@/lib/vm/market";
import { useVmMarket, useVmRates, VmControls, VmSheetButton } from "./vm-controls";

type Spec = {
  sku: string;
  vcpus: number;
  memoryGiB: number;
  architecture: string;
  tempDiskGiB: number;
  iops: number;
  throughputMiBps: number;
  maxDataDisks: number;
  premiumStorage: boolean;
  family: string;
};
type Side = VmMarket & { spec: Spec; source: string; regions: { region: string; linux: Rates }[] };

export function ComparePage({ pair, initialMarket }: { pair: string; initialMarket?: VmMarket }) {
  const { money, settings } = useDisplayFormat();
  const [leftSku, rightSku] = pair.split("-vs-");
  const controls = useVmMarket(initialMarket);
  const { market } = controls;
  const { region, currency } = market;
  const query = vmQuery(market);
  const { data: left, error: leftError } = useVmRates<Side>(rightSku ? leftSku : "", controls);
  const { data: right, error: rightError } = useVmRates<Side>(leftSku ? rightSku : "", controls);
  if (!leftSku || !rightSku) return <Picker query={query} />;
  const first = left?.spec ?? specFromSku(leftSku);
  const second = right?.spec ?? specFromSku(rightSku);
  const a = left?.regions.find(row => row.region === region)?.linux;
  const b = right?.regions.find(row => row.region === region)?.linux;
  const prices = payRows(short(first), a ?? {}).concat(payRows(short(second), b ?? {}));
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="kicker">Side by side</div>
          <h1>{short(first)} vs {short(second)}</h1>
          <p className="muted">Hardware figures mix a published catalog and derived bands. Linux retail prices use {HOURS_PER_MONTH} hours per month in {currency}.</p>
        </div>
        <Picker compact left={leftSku} right={rightSku} query={query} />
      </div>
      <VmControls {...controls} />
      <div className="split" style={{ marginTop: 16 }}>
        <SpecCard spec={first} query={query} />
        <SpecCard spec={second} query={query} />
      </div>
      {region && (
        <section className="card pad" style={{ marginTop: 16 }} aria-live="polite">
          <h2>Monthly cost · {regionLabel(region)}</h2>
          {(leftError || rightError) && <p role="alert" className="warn">{leftError || rightError}</p>}
          {(!left && !leftError || !right && !rightError) && <p>Retrieving Azure retail prices…</p>}
          {left && a?.payg == null && <p className="warn">No Linux pay-as-you-go rate for {short(first)} in {regionLabel(region)}.</p>}
          {right && b?.payg == null && <p className="warn">No Linux pay-as-you-go rate for {short(second)} in {regionLabel(region)}.</p>}
          {(left?.source === "stale" || right?.source === "stale") && <p className="warn">Some retail prices are stale. Refresh before quoting.</p>}
          {prices.length > 0 && <HBars rows={prices} format={value => money(value, currency)} />}
          <div className="btn-row" style={{ marginTop: 12 }} key={query}>
            <VmSheetButton sku={first.sku} market={market} disabled={a?.payg == null}>Add {short(first)} to a sheet</VmSheetButton>
            <VmSheetButton sku={second.sku} market={market} disabled={b?.payg == null}>Add {short(second)} to a sheet</VmSheetButton>
          </div>
        </section>
      )}
      <section className="card pad" style={{ marginTop: 16 }}>
        <h2>Compute, memory, and disks</h2>
        <HBars rows={[
          { label: `${short(first)} vCPU`, value: first.vcpus },
          { label: `${short(second)} vCPU`, value: second.vcpus },
          { label: `${short(first)} GiB`, value: first.memoryGiB },
          { label: `${short(second)} GiB`, value: second.memoryGiB },
          { label: `${short(first)} IOPS`, value: first.iops },
          { label: `${short(second)} IOPS`, value: second.iops },
        ]} format={(value) => value.toLocaleString(settings.locale)} />
      </section>
    </div>
  );
}

function specFromSku(sku: string): Spec {
  const spec = getVmSpec(sku);
  return {
    sku: spec.sku,
    vcpus: spec.vcpus,
    memoryGiB: spec.memoryGiB,
    architecture: spec.architecture,
    tempDiskGiB: spec.tempDiskGiB,
    iops: spec.iops,
    throughputMiBps: spec.throughputMiBps,
    maxDataDisks: spec.maxDataDisks,
    premiumStorage: spec.premiumStorage,
    family: spec.computeNote,
  };
}

function short(spec: Spec) {
  return spec.sku.replace("Standard_", "");
}

function payRows(name: string, rates: Rates) {
  const rows: { label: string; value: number; tone?: "good" }[] = [];
  if (rates.payg != null) rows.push({ label: `${name} pay as you go`, value: rates.payg * HOURS_PER_MONTH });
  for (const [model, label] of [
    ["sp-1", "1-year savings plan"], ["sp-3", "3-year savings plan"],
    ["ri-1", "1-year reserved"], ["ri-3", "3-year reserved"],
  ]) {
    const hourly = vmHourlyRate(rates, "standard", model);
    if (hourly != null) rows.push({ label: `${name} ${label}`, value: hourly * HOURS_PER_MONTH, tone: "good" });
  }
  return rows;
}

function SpecCard({ spec, query }: { spec: Spec; query: string }) {
  const { settings } = useDisplayFormat();
  const facts = [
    ["vCPU", String(spec.vcpus)],
    ["Memory", `${spec.memoryGiB} GiB`],
    ["Architecture", spec.architecture],
    ["Temp disk", spec.tempDiskGiB ? `${spec.tempDiskGiB} GiB` : "None"],
    ["Data disks", String(spec.maxDataDisks)],
    ["Premium storage", spec.premiumStorage ? "Yes" : "No"],
    ["IOPS", spec.iops.toLocaleString(settings.locale)],
    ["Throughput", `${spec.throughputMiBps} MiB/s`],
    ["Family", spec.family],
  ];
  return (
    <section className="card pad">
      <h2><Link href={`/vm/${encodeURIComponent(spec.sku)}${query}`}>{short(spec)}</Link></h2>
      <div className="stat-grid">
        {facts.map(([label, value]) => <div key={label}><span>{label}</span><b className="num">{value}</b></div>)}
      </div>
    </section>
  );
}

function Picker({ compact = false, left = "Standard_D4s_v5", right = "Standard_D8s_v5", query }: { compact?: boolean; left?: string; right?: string; query: string }) {
  const router = useRouter();
  const [a, setA] = useState(left);
  const [b, setB] = useState(right);
  function go(event: FormEvent) {
    event.preventDefault();
    router.push(`/compare/${encodeURIComponent(a.trim())}-vs-${encodeURIComponent(b.trim())}${query}`);
  }
  return (
    <form className={compact ? "btn-row" : "page stack"} onSubmit={go}>
      {compact ? null : <h1>Compare two sizes</h1>}
      <input className="text-input" aria-label="First size" value={a} onChange={(event) => setA(event.target.value)} />
      <input className="text-input" aria-label="Second size" value={b} onChange={(event) => setB(event.target.value)} />
      <button className="btn primary" type="submit">Compare</button>
    </form>
  );
}
