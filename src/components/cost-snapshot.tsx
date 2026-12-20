"use client";

import { useEffect, useState } from "react";
import { useDisplayFormat } from "@/lib/display-client";

const REGIONS = [
  { id: "canadacentral", name: "Canada Central" },
  { id: "eastus", name: "East US" },
  { id: "westeurope", name: "West Europe" },
  { id: "uksouth", name: "UK South" },
  { id: "brazilsouth", name: "Brazil South" },
];

const CURRENCIES = ["USD", "CAD", "EUR", "GBP"];

const SNAPSHOT = { payg: 0.214, ri1: 1157, ri3: 2221 };

type Live = { payg?: number; ri1?: number; ri3?: number };

export function CostSnapshot({ compact = false }: { compact?: boolean }) {
  const { money: formatMoney } = useDisplayFormat();
  const [region, setRegion] = useState("canadacentral");
  const [currency, setCurrency] = useState("USD");
  const [live, setLive] = useState<Live | null>(null);
  const [state, setState] = useState<"snapshot" | "live" | "missing">("snapshot");

  useEffect(() => {
    let cancel = false;
    void fetch(`/api/vm/Standard_D4s_v5?currency=${encodeURIComponent(currency)}`)
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error("unavailable"))))
      .then((data: { regions?: { region: string; linux?: Live }[] }) => {
        if (cancel) return;
        const row = data.regions?.find((item) => item.region === region);
        if (row?.linux?.payg != null) {
          setLive(row.linux);
          setState("live");
        } else {
          setLive(null);
          setState(region === "canadacentral" && currency === "USD" ? "snapshot" : "missing");
        }
      })
      .catch(() => {
        if (!cancel) {
          setLive(null);
          setState(region === "canadacentral" && currency === "USD" ? "snapshot" : "missing");
        }
      });
    return () => { cancel = true; };
  }, [region, currency]);

  const rates = state === "live" && live?.payg != null ? live : region === "canadacentral" && currency === "USD" ? SNAPSHOT : null;
  const regionName = REGIONS.find((item) => item.id === region)?.name ?? region;

  return (
    <aside className="snapshot" aria-label={compact ? "D4s v5 live cost" : "Instant Azure Cost Snapshot"}>
      <p className="kicker">{compact ? "Live cost" : "Instant Azure Cost Snapshot"}</p>
      <h2>{compact ? "D4s v5" : "Standard_D4s_v5"}</h2>
      <p className="snapshot-lead">{compact ? "Linux · Canada Central · 730 hours" : `Linux, one machine, 730 hours. ${regionName}.`}</p>
      {compact ? null : <div className="snapshot-controls">
        <label>
          <span>Region</span>
          <select value={region} onChange={(event) => setRegion(event.target.value)} aria-label="Snapshot region">
            {REGIONS.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <label>
          <span>Currency</span>
          <select value={currency} onChange={(event) => setCurrency(event.target.value)} aria-label="Snapshot currency">
            {CURRENCIES.map((code) => <option key={code}>{code}</option>)}
          </select>
        </label>
      </div>}
      {rates?.payg != null ? (
        <table className="data snapshot-table">
          <thead>
            <tr><th>Model</th><th>Hour</th><th>Month</th></tr>
          </thead>
          <tbody>
            <tr>
              <td>Pay as you go</td>
              <td className="num">{formatMoney(rates.payg, currency, 4)}</td>
              <td className="num">{formatMoney(rates.payg * 730, currency)}</td>
            </tr>
            <tr>
              <td>1-year RI</td>
              <td className="num">{rates.ri1 != null ? formatMoney(rates.ri1 / 8760, currency, 4) : "—"}</td>
              <td className="num">{rates.ri1 != null ? formatMoney(rates.ri1 / 12, currency) : "—"}</td>
            </tr>
            <tr>
              <td>3-year RI</td>
              <td className="num">{rates.ri3 != null ? formatMoney(rates.ri3 / 26280, currency, 4) : "—"}</td>
              <td className="num">{rates.ri3 != null ? formatMoney(rates.ri3 / 36, currency) : "—"}</td>
            </tr>
          </tbody>
        </table>
      ) : (
        <p>{compact ? "No live meter for this snapshot." : `This region did not return a Linux pay-as-you-go meter for D4s v5 in ${currency}. The size page lists every region that did.`}</p>
      )}
      {compact ? null : (
        <p className="snapshot-note">
          {state === "live"
            ? "Live Retail Prices for this region and currency."
            : "Reference snapshot for Canada Central, USD, until a live meter is on screen. Reservations are the full term, shown here per hour and per month."}
        </p>
      )}
    </aside>
  );
}
