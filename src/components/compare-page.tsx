"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import { useDisplayFormat } from "@/lib/display-client";
import { HOURS_PER_MONTH } from "@/lib/pricing/types";
import { computeDetail, getVmSpec } from "@/lib/vm/specs";
import { HBars } from "./charts";
import { api } from "./api";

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
type Rates = { payg?: number; sp1?: number; sp3?: number; ri1?: number; ri3?: number; spot?: number };
type Side = { spec: Spec; regions: { name: string; linux: Rates }[]; currency: string };

export function ComparePage({ pair }: { pair: string }) {
  const { money, settings } = useDisplayFormat();
  const [leftSku, rightSku] = pair.split("-vs-");
  const [left, setLeft] = useState<Side | null>(null);
  const [right, setRight] = useState<Side | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!leftSku || !rightSku) return;
    void Promise.all([
      api<Side>(`/api/vm/${encodeURIComponent(leftSku)}?currency=USD`),
      api<Side>(`/api/vm/${encodeURIComponent(rightSku)}?currency=USD`),
    ]).then(([a, b]) => { setLeft(a); setRight(b); }).catch((reason: Error) => setError(reason.message));
  }, [leftSku, rightSku]);
  if (!leftSku || !rightSku) return <Picker />;
  if (!left || !right) {
    const readyLeft = specFromSku(leftSku);
    const readyRight = specFromSku(rightSku);
    return (
      <div className="page">
        <div className="page-head">
          <div>
            <div className="kicker">Side by side</div>
            <h1>{short(readyLeft)} vs {short(readyRight)}</h1>
            <p>{computeDetail(getVmSpec(leftSku))} {computeDetail(getVmSpec(rightSku))}</p>
            <p className="muted">Hardware is shown from the size name immediately. Linux retail prices for pay as you go, reservations, and savings plans load from the Azure Retail Prices API.</p>
          </div>
          <Picker compact />
        </div>
        {error ? <p className="warn">{error}</p> : null}
        <div className="split">
          <SpecCard spec={readyLeft} />
          <SpecCard spec={readyRight} />
        </div>
        <section className="card pad" style={{ marginTop: 16 }}>
          <h2>Compute, memory, and disks</h2>
          <table className="data">
            <thead><tr><th>Spec</th><th>{short(readyLeft)}</th><th>{short(readyRight)}</th></tr></thead>
            <tbody>
              <tr><td>vCPU</td><td className="num">{readyLeft.vcpus}</td><td className="num">{readyRight.vcpus}</td></tr>
              <tr><td>Memory</td><td className="num">{readyLeft.memoryGiB} GiB</td><td className="num">{readyRight.memoryGiB} GiB</td></tr>
              <tr><td>Data disks</td><td className="num">{readyLeft.maxDataDisks}</td><td className="num">{readyRight.maxDataDisks}</td></tr>
              <tr><td>IOPS</td><td className="num">{readyLeft.iops.toLocaleString(settings.locale)}</td><td className="num">{readyRight.iops.toLocaleString(settings.locale)}</td></tr>
              <tr><td>Class</td><td>{readyLeft.family}</td><td>{readyRight.family}</td></tr>
            </tbody>
          </table>
        </section>
      </div>
    );
  }
  const a = left.regions.find((row) => row.linux.payg != null) ?? left.regions[0];
  const b = right.regions.find((row) => row.name === a?.name) ?? right.regions.find((row) => row.linux.payg != null);
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="kicker">Side by side</div>
          <h1>{left.spec.sku.replace("Standard_", "")} vs {right.spec.sku.replace("Standard_", "")}</h1>
          <p className="muted">Hardware figures mix a published catalog and derived bands. Prices are live Linux retail in USD.</p>
        </div>
        <Picker compact />
      </div>
      <div className="split">
        <SpecCard spec={left.spec} />
        <SpecCard spec={right.spec} />
      </div>
      <section className="card pad" style={{ marginTop: 16 }}>
        <h2>Compute, memory, and disks</h2>
        <HBars rows={[
          { label: `${short(left.spec)} vCPU`, value: left.spec.vcpus },
          { label: `${short(right.spec)} vCPU`, value: right.spec.vcpus },
          { label: `${short(left.spec)} GiB`, value: left.spec.memoryGiB },
          { label: `${short(right.spec)} GiB`, value: right.spec.memoryGiB },
          { label: `${short(left.spec)} IOPS`, value: left.spec.iops },
          { label: `${short(right.spec)} IOPS`, value: right.spec.iops },
        ]} format={(value) => value.toLocaleString(settings.locale)} />
      </section>
      {a && b ? (
        <section className="card pad" style={{ marginTop: 16 }}>
          <h2>Monthly cost · {a.name}</h2>
          <HBars rows={payRows(short(left.spec), a.linux).concat(payRows(short(right.spec), b.linux))} format={(value) => money(value, "USD")} />
          <div className="btn-row" style={{ marginTop: 12 }}>
            <AddButton sku={left.spec.sku} region="canadacentral" />
            <AddButton sku={right.spec.sku} region="canadacentral" />
          </div>
        </section>
      ) : null}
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
  if (rates.sp3 != null) rows.push({ label: `${name} 3-year savings plan`, value: rates.sp3 * HOURS_PER_MONTH, tone: "good" });
  if (rates.ri3 != null) rows.push({ label: `${name} 3-year reserved`, value: rates.ri3 / 36, tone: "good" });
  return rows;
}

function SpecCard({ spec }: { spec: Spec }) {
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
      <h2><Link href={`/vm/${encodeURIComponent(spec.sku)}`}>{short(spec)}</Link></h2>
      <div className="stat-grid">
        {facts.map(([label, value]) => <div key={label}><span>{label}</span><b className="num">{value}</b></div>)}
      </div>
    </section>
  );
}

function AddButton({ sku }: { sku: string; region: string }) {
  const router = useRouter();
  return (
    <button type="button" className="btn quiet" onClick={() => {
      void api<{ lines: unknown[]; unitsPerUsd: number; fxSource: string }>("/api/prices/quote", {
        method: "POST",
        body: JSON.stringify({ currency: "USD", drafts: [{ kind: "vm", role: sku, sku, region: "canadacentral", os: "linux", model: "payg", quantity: 1, hoursPerMonth: 730 }] }),
      }).then((quoted) => api<{ sheet: { id: string } }>("/api/sheets", {
        method: "POST",
        body: JSON.stringify({ document: { name: sku, currency: "USD", defaultRegion: "canadacentral", items: quoted.lines, unitsPerUsd: quoted.unitsPerUsd, fxSource: quoted.fxSource } }),
      })).then((created) => router.push(`/s/${created.sheet.id}`));
    }}>Add {short({ sku } as Spec)} to a sheet</button>
  );
}

function Picker({ compact = false }: { compact?: boolean }) {
  const router = useRouter();
  const [a, setA] = useState("Standard_D4s_v5");
  const [b, setB] = useState("Standard_D8s_v5");
  function go(event: FormEvent) {
    event.preventDefault();
    router.push(`/compare/${encodeURIComponent(a.trim())}-vs-${encodeURIComponent(b.trim())}`);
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
