"use client";

import { CURRENCIES, type CurrencyCode } from "@/lib/pricing/types";

export function EstimateCurrency({value, onChange, disabled}: {
  value: CurrencyCode;
  onChange: (next: CurrencyCode) => void;
  disabled?: boolean;
}) {
  return <label style={{display:"grid",gap:4,maxWidth:"16rem",marginBlock:"0.75rem"}}>
    Estimate currency
    <select className="text-input" aria-label="Estimate currency" disabled={disabled}
      value={value} onChange={event=>onChange(event.target.value as CurrencyCode)}
      title="Request Azure retail rates in this currency. For example, choose CAD for a Canadian-dollar estimate.">
      {CURRENCIES.map(code=><option key={code}>{code}</option>)}
    </select>
  </label>;
}
