"use client";

import { useState } from "react";
import { useDisplayFormat } from "@/lib/display-client";
import { toCsv } from "@/lib/format";
import { providerBudget, type CarrierFees } from "@/lib/cost-models/provider";
import type { ModelQuote } from "@/lib/cost-models/types";
import s from "./operating-guide.module.css";

type Props = { quote?: ModelQuote; circuits: number; region: string; billingZone: number };

export function ProviderCosts({ quote, circuits, region, billingZone }: Props) {
  const [rows, setRows] = useState<CarrierFees[]>([{ recurring: "", install: "" }, { recurring: "", install: "" }]);
  const { money } = useDisplayFormat();
  const sites = rows.slice(0, circuits);
  const budget = quote && providerBudget(quote.monthly, sites);
  const complete = sites.every(row => row.recurring && row.install);
  const usd = (amount: number) => amount ? money(amount, "USD") : "Included";
  function download() {
    if (!quote || !budget) return;
    const csv = toCsv([
      ["ExpressRoute", "USD"], ["Azure region", region], ["Circuit billing zone", billingZone],
      ["Azure rate timestamp", quote.pricedAt], ["Meter", "Monthly USD", "Calculation"],
      ...quote.lines.map(line => [line.role, line.monthly, line.usage]),
      ["Azure subtotal", quote.monthly], [],
      ["Provider quote", "Monthly USD", "One-time USD"],
      ...sites.map((row, i) => ["Circuit " + (i + 1), Number(row.recurring), Number(row.install)]),
      ["Provider subtotal", budget.recurring, budget.setup],
      ["Combined monthly", budget.combined], ["First year including installation", budget.firstYear],
    ]);
    const url = URL.createObjectURL(new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "ExpressRoute-budget.csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <section id="provider-costs" className={s.panel} aria-label="ExpressRoute provider costs">
    <h2>Complete the ExpressRoute budget</h2>
    <p>Azure covers {circuits === 1 ? "one circuit" : "two circuits"} in billing zone {billingZone} and a shared gateway in {region}.
      Enter the carrier’s quote for both links of each circuit, including access and cross-connect fees.
      Use 0 only for a waived or bundled charge.</p>
    {sites.map((row, i) => <div className={s.carrier} key={i}>
      <strong>Circuit {i + 1}</strong>
      {(["recurring","install"] as const).map(field =>
        <label key={field}>{field === "recurring" ? "Monthly carrier fee" : "One-time setup"} · USD
          <input aria-label={"Circuit " + (i + 1) + (field === "recurring" ? " monthly carrier fee" : " setup fee") + " in USD"}
            className="text-input" inputMode="decimal" value={row[field]} placeholder="Provider quote"
            onChange={event => setRows(rows.map((item, index) => index === i ? { ...item, [field]: event.target.value } : item))}/>
        </label>)}
    </div>)}
    <div className={s.numbers} aria-live="polite">
      <div><span>Azure / month</span><b>{quote ? usd(quote.monthly) : "Awaiting prices"}</b></div>
      <div><span>Azure + provider / month</span><b>{budget ? usd(budget.combined) : "Pending"}</b></div>
      <div><span>First year including setup</span><b>{budget ? usd(budget.firstYear) : "Pending"}</b></div>
    </div>
    {quote && complete && !budget && <p role="alert">Use non-negative fees with up to nine digits and two decimal places.</p>}
    <p>Carrier fees stay in this tab and the combined CSV. Saved and shared Azure estimates include only Microsoft charges.
      The first year assumes 12 identical months and excludes taxes.</p>
    <div className={s.buttons}>
      <button className="btn" type="button" disabled={!budget} onClick={download}>Download combined CSV</button>
      <a href="#scenario">Compare one or two circuits ↓</a>
    </div>
  </section>;
}
