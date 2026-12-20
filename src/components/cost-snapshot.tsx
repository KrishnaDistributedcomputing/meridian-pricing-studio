"use client";

import Link from "next/link";
import { useDisplayFormat } from "@/lib/display-client";
import { regionLabel } from "@/lib/azure/regions";
import { vmQuery, type VmMarket } from "@/lib/vm/market";
import { useVmMarket, useVmRates, VmControls } from "./vm-controls";

const SNAPSHOT = { payg: 0.214, ri1: 1157, ri3: 2221 };

type Live = { payg?: number; ri1?: number; ri3?: number };

type SnapshotView = VmMarket & { regions: { region: string; linux: Live }[]; source: string };

export function CostSnapshot({ compact = false, initialMarket }: { compact?: boolean; initialMarket?: VmMarket }) {
  const { money: formatMoney } = useDisplayFormat();
  const controls = useVmMarket(initialMarket);
  const { market } = controls;
  const { region, currency } = market;
  const { data, error } = useVmRates<SnapshotView>("Standard_D4s_v5", controls);
  const live = data?.regions.find(item => item.region === region)?.linux;
  const rates = live?.payg != null ? live : !data && region === "canadacentral" && currency === "USD" ? SNAPSHOT : null;

  return (
    <aside className="snapshot" aria-label={compact ? "D4s v5 live cost" : "Instant Azure Cost Snapshot"}>
      <p className="kicker">{compact ? "Live cost" : "Instant Azure Cost Snapshot"}</p>
      <h2>{compact ? "D4s v5" : "Standard_D4s_v5"}</h2>
      <p className="snapshot-lead">Linux · {region ? regionLabel(region) : "Choose a region"} · 730 hours · {currency}</p>
      {(!compact || !region) && <VmControls {...controls} snapshot />}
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
        <p>{!region ? "" : error || (data ? `No Linux pay-as-you-go meter for D4s v5 in ${regionLabel(region)} (${currency}).` : "Retrieving Azure retail prices…")}</p>
      )}
      {rates && (
        <p className="snapshot-note">
          {rates === SNAPSHOT
            ? "Reference snapshot for Canada Central, USD. The live rate is unavailable or still being retrieved."
            : `Azure Retail Prices · ${data?.source}. Reservations are averaged over their full term.`}
        </p>
      )}
      {region && <Link href={`/vm/Standard_D4s_v5${vmQuery(market)}`}>View D4s v5 prices</Link>}
    </aside>
  );
}
