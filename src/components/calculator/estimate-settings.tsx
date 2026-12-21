import { useEffect, useState } from "react";
import { REGIONS } from "@/lib/azure/regions";
import { AGREEMENT_LABEL, type Customer } from "@/lib/customer-terms";
import { CURRENCIES } from "@/lib/pricing/types";
import { useOrgTerms } from "@/lib/session-client";
import type { Terms } from "@/lib/calculator/types";
import { api } from "../api";
import { CostField, CostHelpToggle } from "../cost-field";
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
    <fieldset data-cost-section disabled={locked} className={s.meta} data-workbook={!!workbookCurrency}>
      <legend className="sr-only">Estimate settings</legend>
      <div className={s.metaHeading}>
        <h2>Estimate settings</h2>
        <CostHelpToggle />
      </div>
      <CostField label="Estimate name" help="Name the scenario for your design and Excel export." example="Orders portal · production">
        <input className="text-input" maxLength={90} required value={settings.name} onChange={(e) => onChange({ name: e.target.value })} />
      </CostField>
      <CostField label={terms.record + " pricing"}
        help={workbookCurrency ? "Keep the exported costs or choose an agreement to model a further discount." : "Start at list price, load account terms or enter a discount."}
        example={workbookCurrency ? "Use As exported when the workbook already includes discounts." : "Choose Public retail if you have no agreed discount."}>
        <select className="text-input" disabled={pending} value={customerId} onChange={(e) => {
          const id = e.target.value;
          onChange(choose(customers.find((c) => c.id === id), id));
          setMessage("");
        }}>
          <option value="">{workbookCurrency ? "As exported" : "Public retail"}</option>
          {customers.map((c) => <option value={c.id} key={c.id}>{c.name} · {c.discountPct}%</option>)}
          <option value="custom">Custom discount</option>
        </select>
      </CostField>
      {workbookCurrency ? <strong className={s.currency}>{workbookCurrency} · From calculator</strong> : <>
      <CostField label="Default region for new services" help="New services start in this location. Existing lines keep their regions." example="Choose Canada Central, then set a backup line to Canada East.">
        <select className="text-input" value={settings.region} onChange={e => {
          onChange({ region:e.target.value });
          try { localStorage.setItem("meridian.calculator.region",e.target.value); } catch { /* Keep the selection for this tab. */ }
        }}><Regions /></select>
      </CostField>
      <CostField label="Currency" help="Price the full estimate in one currency." example="CAD for Canadian dollars.">
        <select className="text-input" value={settings.currency} onChange={(e) => onChange({ currency: e.target.value })}>
          {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
        </select>
      </CostField>
      </>}
      {customerId && <div className={s.terms}>
        {custom ? <>
          <CostField label="Customer name (optional)" help="Identify who the pricing assumption is for." example="Contoso Canada">
            <input className="text-input" maxLength={140} value={settings.customer} onChange={(e) => onChange({ customer: e.target.value })} />
          </CostField>
          <CostField label="PAYG discount (%)" help="Enter your agreed percentage off pay-as-you-go charges." example="10% off 200 reduces the amount to 180."
            presets={[0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50].map(value => ({ value, label: value + "%" }))}
            onPick={discount => onChange({ discount })}>
            <input className="text-input" type="number" min={0} max={50} step={0.01} required value={discount} onChange={(e) => onChange({ discount: e.target.value })} />
          </CostField>
        </> : <strong>{settings.agreement} · {discount}% {workbookCurrency && !apply ? "available, not applied" : "off PAYG"}</strong>}
        {workbookCurrency && Number(discount) > 0 && <CostField label="Apply an additional discount"
          help="Select only if the exported prices exclude the agreement discount." example="Leave this off if your workbook already includes the same 10%.">
          <input type="checkbox" checked={apply} onChange={(e) => toggle(e.target.checked)} />
        </CostField>}
        {Number(discount) > 0 && (!workbookCurrency || apply) && <CostField label="Also discount commitments"
          help="Select only when the agreement covers reservations and savings plans." example="Keep this off for a PAYG-only discount.">
          <input type="checkbox" checked={settings.discountCommitments} onChange={(e) => onChange({ discountCommitments: e.target.checked })} />
        </CostField>}
      </div>}
      {message && <p className={s.full} role="status">{message}</p>}
      {!pricingTerms(settings) && <p className={s.error} role="alert">Use a discount from 0 to 50% with up to two decimal places.</p>}
      {!settings.name.trim() && <p className={s.error} role="alert">Enter an estimate name before export.</p>}
    </fieldset>
  );
}
