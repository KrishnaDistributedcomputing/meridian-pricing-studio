"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState, type ReactNode } from "react";
import { regionLabel, regionsByGeography } from "@/lib/azure/regions";
import { catalogSelection } from "@/lib/catalog-links";
import { bookHas } from "@/lib/pricing/engine";
import { CURRENCIES, HOURS_PER_MONTH, type BomLine, type PricingModel } from "@/lib/pricing/types";
import { useDisplayFormat, useFormatProfile } from "@/lib/display-client";
import { vmMarket, vmRouteMarket, vmQuery, type VmMarket } from "@/lib/vm/market";
import { api } from "./api";

const groups = regionsByGeography().filter(group => group.geography !== "Global");

export function useVmMarket(initial?: VmMarket) {
  const { settings } = useDisplayFormat();
  const profile = useFormatProfile();
  const [market, setMarket] = useState(initial);
  useEffect(() => {
    if (initial) return;
    const params = new URLSearchParams(window.location.search);
    setMarket(vmRouteMarket({ region: params.getAll("region").length > 1 ? params.getAll("region") : params.get("region"), currency: params.get("currency") }));
  }, [initial]);

  function change(next: VmMarket) {
    setMarket(next);
    const url = new URL(window.location.href);
    url.searchParams.set("region", next.region);
    url.searchParams.set("currency", next.currency);
    window.history.replaceState(null, "", url);
  }
  const ready = !!market && (!!market.currency || profile?.status !== "loading");
  return { market: { ...(market ?? vmMarket()), currency: market?.currency || settings.currency }, ready, change };
}

export function VmControls({ market, change, snapshot = false }: { market: VmMarket; change: (next: VmMarket) => void; snapshot?: boolean }) {
  const { region, currency } = market;
  const hint = useId();
  return <>
    <div className={snapshot ? "snapshot-controls" : "btn-row"} style={{ alignItems: "center" }}>
      <label className="field" style={{ minWidth: 0 }}>
        <span className="field-label">Region</span>
        <select className="text-input" aria-describedby={hint} aria-label={snapshot ? "Snapshot region" : "Region"} value={region} onChange={event => change({ ...market, region: event.target.value })}>
          {!region && <option disabled value="">Choose a region</option>}
          {groups.map(({ geography, regions }) => <optgroup key={geography} label={geography}>
            {regions.map(item => <option key={item.id} value={item.id}>{item.name}{item.access ? ` (${item.access})` : ""}</option>)}
          </optgroup>)}
        </select>
      </label>
      <label className="field">
        <span className="field-label">Currency</span>
        <select className="text-input" aria-describedby={hint} aria-label={snapshot ? "Snapshot currency" : "Currency"} value={currency} onChange={event => change({ ...market, currency: event.target.value })}>
          {CURRENCIES.map(code => <option key={code}>{code}</option>)}
        </select>
      </label>
      {!snapshot && region && <Link href={catalogSelection("/catalog", "", "Virtual Machines", region, currency)}>VM prices by service</Link>}
    </div>
    <p className="small muted" id={hint}>Select a VM location and currency. For example, East US with CAD shows East US rates in Canadian dollars.</p>
    {!region && <p role="alert" className="warn">Choose an Azure region to price this size.</p>}
  </>;
}

// Key the response as well as aborting the request. A prior region's prices
// must disappear immediately, even before React runs the effect cleanup.
export function useVmRates<T extends VmMarket>(sku: string, { market, ready }: ReturnType<typeof useVmMarket>) {
  const { region, currency } = market;
  const url = ready && sku && region ? `/api/vm/${encodeURIComponent(sku)}${vmQuery(market)}` : "";
  const [result, setResult] = useState<{ url: string; data?: T; error?: string }>();
  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    void api<T>(url, { signal: controller.signal }).then(data => {
      if (controller.signal.aborted) return;
      if (data.region !== region || data.currency !== currency) throw new Error("The response did not match the requested region and currency.");
      setResult({ url, data });
    }).catch((reason: Error) => {
      if (!controller.signal.aborted) setResult({ url, error: reason.message });
    });
    return () => controller.abort();
  }, [url, region, currency]);
  return result?.url === url ? result : { data: undefined, error: undefined };
}

export function VmSheetButton({ market, sku, os = "linux", model = "payg", disabled, children, primary = false }: {
  market: VmMarket; sku: string; os?: "linux" | "windows"; model?: PricingModel; disabled: boolean; children: ReactNode; primary?: boolean;
}) {
  const router = useRouter();
  const { region, currency } = market;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function add() {
    if (!region || disabled || busy) return;
    setBusy(true);
    setError("");
    try {
      const draft = { kind: "vm", role: sku, sku, region, os, model, quantity: 1, hoursPerMonth: HOURS_PER_MONTH };
      const quote = await api<{ lines: BomLine[]; unitsPerUsd: number; fxSource: string }>("/api/prices/quote", {
        method: "POST", body: JSON.stringify({ currency, drafts: [draft] }),
      });
      const line = quote.lines[0];
      if (quote.lines.length !== 1 || line.region !== region || line.pricedCurrency !== currency || line.sku !== sku ||
          line.model !== model || line.priceSource === "unpriced" || !bookHas(line.prices.standard, model)) {
        throw new Error(`Could not confirm the selected rate for ${sku} in ${regionLabel(region)} (${currency}). No sheet was created.`);
      }
      const document = { name: sku, currency, defaultRegion: region, items: quote.lines, unitsPerUsd: quote.unitsPerUsd, fxSource: quote.fxSource };
      const created = await api<{ sheet: { id: string } }>("/api/sheets", { method: "POST", body: JSON.stringify({ document }) });
      router.push(`/s/${created.sheet.id}`);
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "Could not add that size.";
      if (/sign in/i.test(message)) router.push(`/login?next=${encodeURIComponent(window.location.pathname + vmQuery(market))}`);
      else setError(message);
    } finally {
      setBusy(false);
    }
  }
  return <>
    <button type="button" className={primary ? "btn primary" : "btn quiet"} disabled={disabled || !region || busy} onClick={() => void add()}>{busy ? "Adding…" : children}</button>
    {error && <p className="warn" role="alert">{error}</p>}
  </>;
}
