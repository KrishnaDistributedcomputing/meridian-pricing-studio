import { useEffect, useState } from "react";
import { REGIONS } from "@/lib/azure/regions";
import { AGREEMENT_LABEL, type Customer } from "@/lib/customer-terms";
import { CURRENCIES } from "@/lib/pricing/types";
import { useOrgTerms } from "@/lib/session-client";
import type { Terms } from "@/lib/calculator/types";
import { api } from "../api";
import { Field } from "../ui";
import { Regions } from "./configuration";
import s from "./builder.module.css";

export const defaults = {
  name: "Azure estimate", currency: "USD", region: "canadacentral", customerId: "",
  discount: "0", discountCommitments: false, customer: "", agreement: "Public retail",
};
export type Settings = typeof defaults;

export function pricingTerms(settings: Settings): Terms | null {
  const { customer, agreement, discount, discountCommitments } = settings;
  if (!/^\d+(\.\d{1,2})?$/.test(discount) || Number(discount) > 50) return null;
  return { customer, agreement, discountPct: Number(discount), discountCommitments: Number(discount) > 0 && discountCommitments };
}

type PricingCustomer = Pick<Customer, "id" | "name" | "agreement" | "discountPct" | "currency" | "region">;

function choose(customer: PricingCustomer | undefined, id: string): Partial<Settings> {
  if (!customer) return { customerId: id, customer: "", agreement: id ? "Custom assumption" : "Public retail", discount: "0", discountCommitments: false };
  const region = REGIONS.find((r) => r.id === customer.region && r.id !== "global");
  return {
    customerId: id, customer: customer.name, agreement: AGREEMENT_LABEL[customer.agreement],
    discount: String(customer.agreement === "payg" ? 0 : customer.discountPct), discountCommitments: false,
    currency: customer.currency, ...(region ? { region: region.id } : {}),
  };
}

type Props = {
  initialCustomer: string;
  settings: Settings;
  onChange: (patch: Partial<Settings>) => void;
  locked: boolean;
  workbookCurrency?: string;
  apply: boolean;
  toggle: (enabled: boolean) => void;
};

export function EstimateSettings({ settings, initialCustomer, onChange, locked, workbookCurrency, apply, toggle }: Props) {
  const [customers, setCustomers] = useState<PricingCustomer[]>([]);
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(true);
  const terms = useOrgTerms();
  useEffect(() => {
    const controller = new AbortController();
    void api<{ customers: PricingCustomer[] }>("/api/calculator/customers", { signal: controller.signal, cache: "no-store" }).then((data) => {
      if (controller.signal.aborted) return;
      setCustomers(data.customers);
      if (initialCustomer) {
        const selected = data.customers.find((item) => item.id === initialCustomer);
        if (selected) onChange(choose(selected, initialCustomer));
        else setMessage("The selected account is unavailable. Using public retail prices.");
      }
    }).catch(() => {
      if (!controller.signal.aborted) setMessage("Account terms unavailable. Choose retail or a custom discount.");
    }).finally(() => {
      if (!controller.signal.aborted) setPending(false);
    });
    return () => controller.abort();
  }, [initialCustomer, onChange]);

  const { customerId, discount } = settings;
  const custom = customerId === "custom";
  return (
    <fieldset disabled={locked} className={s.meta} data-workbook={!!workbookCurrency}>
      <legend className="sr-only">Estimate settings</legend>
      <Field label="Estimate name">
        <input className="text-input" maxLength={90} required value={settings.name} onChange={(e) => onChange({ name: e.target.value })} />
      </Field>
      <Field label={terms.record + " pricing"}>
        <select className="text-input" disabled={pending} value={customerId} onChange={(e) => {
          const id = e.target.value;
          onChange(choose(customers.find((c) => c.id === id), id));
          setMessage("");
        }}>
          <option value="">{workbookCurrency ? "As exported" : "Public retail"}</option>
          {customers.map((c) => <option value={c.id} key={c.id}>{c.name} · {c.discountPct}%</option>)}
          <option value="custom">Custom discount</option>
        </select>
      </Field>
      {workbookCurrency ? <strong className={s.currency}>{workbookCurrency} · From calculator</strong> : <>
      <Field label="Default region for new services">
        <select className="text-input" value={settings.region} onChange={e => {
          onChange({ region:e.target.value });
          try { localStorage.setItem("meridian.calculator.region",e.target.value); } catch { /* Keep the selection for this tab. */ }
        }}><Regions /></select>
      </Field>
      <Field label="Currency">
        <select className="text-input" value={settings.currency} onChange={(e) => onChange({ currency: e.target.value })}>
          {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
        </select>
      </Field>
      </>}
      {customerId && <div className={s.terms}>
        {custom ? <>
          <Field label="Customer name (optional)"><input className="text-input" maxLength={140} value={settings.customer}
            onChange={(e) => onChange({ customer: e.target.value })} /></Field>
          <Field label="PAYG discount (%)"><input className="text-input" type="number" min={0} max={50} step={0.01} required
            value={discount} onChange={(e) => onChange({ discount: e.target.value })} /></Field>
        </> : <strong>{settings.agreement} · {discount}% {workbookCurrency && !apply ? "available, not applied" : "off PAYG"}</strong>}
        {workbookCurrency && Number(discount) > 0 && <label className={s.check}>
          <input type="checkbox" checked={apply} onChange={(e) => toggle(e.target.checked)} />
          Model an extra discount only if the export excludes it
        </label>}
        {Number(discount) > 0 && (!workbookCurrency || apply) && <label className={s.check}><input type="checkbox" checked={settings.discountCommitments}
          onChange={(e) => onChange({ discountCommitments: e.target.checked })} />
          Also discount commitments if the agreement allows it
        </label>}
      </div>}
      {message && <p className={s.full} role="status">{message}</p>}
      {!pricingTerms(settings) && <p className={s.error} role="alert">Use a discount from 0 to 50% with up to two decimal places.</p>}
      {!settings.name.trim() && <p className={s.error} role="alert">Enter an estimate name before export.</p>}
    </fieldset>
  );
}
