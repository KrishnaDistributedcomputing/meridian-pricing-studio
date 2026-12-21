"use client";

import { useEffect, useId, useState } from "react";
import Link from "next/link";
import { useDisplayFormat, useFormatProfile } from "@/lib/display-client";
import { CURRENCIES, type CurrencyCode } from "@/lib/pricing/types";
import { convertAmount, currencyCsv, type CurrencyRow, type RetailRatio } from "@/lib/currency-review";
import s from "./currency-review.module.css";

export function WorkingCurrency() {
  const profile = useFormatProfile();
  const { settings } = useDisplayFormat();
  if (profile?.username) return <Link href="/settings#formats">Currency settings · {settings.currency}</Link>;
  if (profile?.status !== "signedOut") return null;
  return <label className={s.preference}>New estimates
    <select className="text-input" value={settings.currency} aria-label="Preferred currency on this device"
      title="Default currency for new quotes on this browser. For example, CAD for Canadian dollars."
      onChange={event => profile.update({currency: event.target.value as CurrencyCode})}>
      {CURRENCIES.map(code => <option key={code}>{code}</option>)}
    </select>
  </label>;
}

/** On-demand comparison only. Never rewrite a quote, its manual amounts or its original exports. */
export function CurrencyReview({ from, rows }: { from:string; rows:CurrencyRow[] }) {
  const { settings, money, dateTime } = useDisplayFormat();
  const id = useId();
  const [open,setOpen] = useState(false);
  const [choice,setChoice] = useState("");
  const [retry,setRetry] = useState(0);
  const [result,setResult] = useState<RetailRatio | "error" | null>(null);
  const preferred = settings.currency;
  const to = choice && choice !== from ? choice : preferred !== from ? preferred : from === "USD" ? "CAD" : "USD";
  const valid = CURRENCIES.some(c => c === from);
  useEffect(() => {
    setResult(null);
    if (!open || !valid) return;
    const ctl = new AbortController();
    fetch("/api/prices/display-fx?" + new URLSearchParams({from,to}), {signal:ctl.signal,cache:"no-store"})
      .then(async res => {
        if (!res.ok) throw Error();
        const data: RetailRatio = await res.json();
        if (data.from !== from || data.to !== to || !(data.rate > 0) || !Number.isFinite(data.rate) ||
          !Number.isFinite(Date.parse(data.fetchedAt))) throw Error();
        if (!ctl.signal.aborted) setResult(data);
      }).catch(() => { if (!ctl.signal.aborted) setResult("error"); });
    return () => ctl.abort();
  },[open,from,to,valid,retry]);
  if (!valid || !rows.length) return null;
  const fx = result && result !== "error" && result.to === to && result.from === from ? result : null;
  function download() {
    if (!fx) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\ufeff", currencyCsv(rows,fx)], { type:"text/csv;charset=utf-8" }));
    a.download = "Meridian-" + from + "-" + to + "-comparison.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  return <details className={s.review} onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary>Compare in {to}</summary>
    {open && <>
      <label className={s.preference}>Compare {from} with
        <select aria-describedby={id} className="text-input" value={to} onChange={e=>setChoice(e.target.value)}>
          {CURRENCIES.filter(c=>c!==from).map(c=><option key={c}>{c}</option>)}
        </select>
      </label>
      <p id={id}>For planning, compare the same costs in another currency. The original quote stays in {from}. For example, a rate of 1.25 converts 100 to 125.</p>
      {result === "error" ? <p role="alert">Conversion unavailable. Original prices are unchanged. <button type="button" className="btn" onClick={()=>setRetry(n=>n+1)}>Retry conversion</button></p>
        : !fx ? <p role="status">Checking Microsoft retail rates…</p> : <>
          <p role="status">1 {from} ≈ {fx.rate.toLocaleString(settings.locale,{maximumSignificantDigits:7})} {to}. Based on Microsoft’s East US D2s v5 Linux PAYG prices via USD. Oldest rate fetched {dateTime(fx.fetchedAt)}. Billing rates can differ.</p>
          <div className={s.table}><table><thead><tr><th>Cost</th><th>{from}</th><th>≈ {to}</th></tr></thead>
            <tbody>{rows.map(([label,amount],i)=><tr key={i}><th scope="row">{label}</th><td>{money(amount,from)}</td><td>{money(convertAmount(amount,fx.rate),to)}</td></tr>)}</tbody>
          </table></div>
          <button type="button" className="btn" onClick={download}>Download comparison CSV</button>
        </>}
    </>}
  </details>;
}
