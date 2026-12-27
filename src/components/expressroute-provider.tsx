"use client";

import { useId, useState } from "react";
import { useDisplayFormat } from "@/lib/display-client";
import { chargeLabel } from "@/lib/architecture/charge-label";
import { toCsv } from "@/lib/format";
import { circuitFee, feeBases, providerBudget, type CarrierFees, type FeeBasis, type FeeField } from "@/lib/cost-models/provider";
import { directoryOptions, directoryUrl, providerCount, providerName, locationsByName, quoteZoneConflict,
  type Selection } from "@/lib/cost-models/provider-directory";
import type { ModelQuote } from "@/lib/cost-models/types";
import s from "./operating-guide.module.css";

type Props = { quote?: ModelQuote; circuits: number; region: string; billingZone: number; currency?: string };

type Circuit = CarrierFees & Selection;
const blankFees: CarrierFees = { recurring: "", install: "", basis: {} };
const empty: Circuit = { provider: "", location: "", ...blankFees };
type Change = (patch: Partial<Circuit>) => void;

function QuoteFee({ row, label, field, change, currency }: { row: Circuit; label: string; field: FeeField; change: Change; currency: string }) {
  const id = useId();
  const { money } = useDisplayFormat();
  const monthly = field === "recurring";
  const name = monthly ? "Monthly carrier fee" : "One-time setup";
  const basis = row.basis?.[field] ?? "circuit";
  const enter = basis === "circuit" || basis === "link";
  const amount = circuitFee(row, field);
  const invalid = enter && !!row[field] && amount === undefined;
  return <div className={s.charge}>
    <label>{name} · {currency}
      <select className="text-input" aria-label={label + " " + name.toLowerCase() + " basis"}
        value={basis} aria-describedby={id} onChange={e => {
          // Never carry a circuit amount into a per-link calculation.
          change({ [field]: "", basis: { ...row.basis, [field]: e.target.value as FeeBasis } });
        }}>
        {Object.entries(feeBases).map(([value, title]) => <option key={value} value={value}>{title}</option>)}
      </select>
    </label>
    {enter && <input aria-label={label + (monthly ? " monthly carrier fee" : " setup fee") + " in " + currency}
      className="text-input" inputMode="decimal" value={row[field]} aria-invalid={invalid}
      aria-describedby={id + (invalid ? " " + id + "-error" : "")}
      placeholder={currency + (basis === "link" ? " per link" : " per circuit")}
      onChange={event => change({ [field]: event.target.value })}/>}
    <small id={id}>{basis === "pending" ? "The combined estimate will wait for this price."
      : basis === "included" ? "Use only when your provider confirms there is no separate charge."
      : monthly ? "Use the recurring access and cross-connect fees on the quote (MRC)."
      : "Use the installation and activation charges paid once (NRC)."}</small>
    {invalid && <small id={id + "-error"} role="alert">Enter up to 9 digits and 2 decimal places, without currency symbols or commas.</small>}
    {enter && amount !== undefined && <small aria-live="polite">{amount === 0 ? "Confirm the provider waived or bundled this fee."
      : basis === "link" ? chargeLabel(Number(row[field]), currency, money) + " × 2 = " + chargeLabel(amount, currency, money) + " per circuit" : ""}</small>}
  </div>;
}

function Handoff({row,index,change,currency}:{row:Circuit; index:number; change:Change; currency:string}) {
  const id = useId();
  const [filter,setFilter]=useState("");
  const {carriers,exchanges,sites,matched}=directoryOptions(row,filter);
  const label="Circuit "+(index+1);
  const zone = locationsByName.get(row.location)?.zone;
  function select(patch:Partial<Selection>) {
    // An amount already supplied for another named carrier or handoff should
    // never be silently attributed to a different provider in the download.
    const replaced = (patch.location!==undefined && row.location) || (patch.provider!==undefined && row.provider);
    change(replaced ? {...patch, ...blankFees} : patch);
    setFilter("");
  }
  return <fieldset className={s.carrier}>
    <legend>{label}</legend>
    <h3>1. Find your connection</h3>
    <div className={s.directory}>
      <label>Search (optional)
        <input className="text-input" type="search" autoComplete="off" aria-label={label+" filter providers or cities"}
          placeholder="Try Toronto or Rogers" aria-describedby={id+"-search"} value={filter} onChange={e=>setFilter(e.target.value)}/>
        <small id={id+"-search"}>Type a provider or city to narrow both lists.</small>
      </label>
      <label>ExpressRoute provider
        <select className="text-input" aria-label={label+" ExpressRoute provider"} value={row.provider} aria-describedby={id+"-provider"}
          onChange={e=>select({provider:e.target.value})}>
          <option value="">Choose a provider</option>
          {carriers.length>0 && <optgroup label="Connectivity providers">
            {carriers.map(p=><option key={p.key} value={p.key}>{p.name}</option>)}
          </optgroup>}
          {exchanges.length>0 && <optgroup label="Through an exchange">
            {exchanges.map(p=><option key={p.key} value={p.key}>{p.name} · via exchange</option>)}
          </optgroup>}
        </select>
        <small id={id+"-provider"}>Choose the company on your quote. Select “via exchange” only if it connects through an exchange.</small>
      </label>
      <label>Peering location
        <select className="text-input" aria-label={label+" peering location"} value={row.location} aria-describedby={id+"-location"}
          onChange={e=>select({location:e.target.value})}>
          <option value="">Choose a city</option>
          {sites.map(l=><option key={l.location} value={l.location}>{l.location} · Zone {l.zone}</option>)}
        </select>
        <small id={id+"-location"}>Use the city where your carrier meets Microsoft. Your office and Azure region can be elsewhere.</small>
      </label>
    </div>
    <div className={s.carrierNote} aria-live="polite">
      {!matched ? "No listed match. Clear the filter or selection, or enter fees without a provider."
        : row.provider ? providerName(row.provider)+" · "+(row.location || sites.length+" matching locations")
        : (carriers.length+exchanges.length)+" provider options"+(row.location?" in "+row.location:"")}
      {zone && <strong> · Billing zone {zone}</strong>}
      {(row.provider || row.location) && <> · Changing a selection clears its fees.</>}
    </div>
    <h3>2. Match the provider’s quote</h3>
    <div className={s.feeFields}>
      <QuoteFee row={row} label={label} field="recurring" change={change} currency={currency}/>
      <QuoteFee row={row} label={label} field="install" change={change} currency={currency}/>
    </div>
  </fieldset>;
}

export function ProviderCosts({ quote, circuits, region, billingZone, currency = "USD" }: Props) {
  const [rows, setRows] = useState<Circuit[]>([empty,empty]);
  const { money } = useDisplayFormat();
  const sites = rows.slice(0, circuits);
  const mismatch = quoteZoneConflict(sites,billingZone);
  const budget = quote && !mismatch ? providerBudget(quote.monthly, sites) : undefined;
  const sameSite = sites.length===2 && sites[0].location && sites[0].location===sites[1].location;
  const missing = sites.flatMap((row, index) => {
    const fields = (["recurring", "install"] as const).filter(field => circuitFee(row, field) === undefined);
    return fields.length ? ["Circuit " + (index + 1) + " needs " + fields.map(f => f === "recurring" ? "a monthly fee" : "a setup fee").join(" and ")] : [];
  });
  const cost = (amount: number) => chargeLabel(amount, currency, money, "Included");
  function download() {
    if (!quote || !budget) return;
    const csv = toCsv([
      ["ExpressRoute", currency], ["Azure region", region], ["Circuit billing zone", billingZone],
      ["Azure rate timestamp", quote.pricedAt], ["Meter", "Monthly " + currency, "Calculation"],
      ...quote.lines.map(line => [line.role, line.monthly, line.usage]),
      ["Azure subtotal", quote.monthly], [],
      ["Provider quote", "Monthly " + currency, "One-time " + currency, "Provider", "Peering location", "Location zone", "Monthly basis", "Setup basis"],
      ...sites.map((row, i) => ["Circuit " + (i + 1), circuitFee(row, "recurring")!, circuitFee(row, "install")!,
        providerName(row.provider), row.location || "Unspecified", locationsByName.get(row.location)?.zone ?? "Unconfirmed",
        feeBases[row.basis?.recurring ?? "circuit"], feeBases[row.basis?.install ?? "circuit"]]),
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
    <h2>ExpressRoute providers and costs</h2>
    <p>The Azure estimate includes {circuits === 1 ? "one circuit" : "two circuits"} in billing zone {billingZone} and one gateway in {region}.
      Enter the provider’s charges in {currency} to see the full budget. Changing currency clears the provider entries.</p>
    <details className={s.quoteGuide}>
      <summary>What should I ask the provider for?</summary>
      <p>Ask for a quote in {currency} for each Standard 1 Gbps circuit. Confirm the peering city, whether both links are included, the monthly fee and any one-time setup charge. If the links cost different amounts, add them together and choose “Total for both links”.</p>
      <p>Choose “Waiting for a quote” if the carrier hasn’t confirmed the price. A provider name alone cannot supply a negotiated rate.
        You can still compare Azure costs while you wait.</p>
      <p>Check availability with your carrier. The directory lists {providerCount} names from <a href={directoryUrl} target="_blank" rel="noopener noreferrer">Microsoft’s commercial directory</a> (December 2026).</p>
    </details>
    {sites.map((row,i)=><Handoff key={i} row={row} index={i} currency={currency}
      change={patch=>setRows(previous=>previous.map((item,n)=>n===i?{...item,...patch}:item))}/>)}
    {sameSite && <p role="status">Both circuits use the same peering location. Choose independent locations for site redundancy.</p>}
    {mismatch && <p role="alert">The selected handoff or provider is outside billing zone {billingZone}. <a href="#expressroute-billing-zone">Choose the matching zone, compare prices and apply</a> or
      choose a different site. This quote uses one billing zone for both circuits. Price mixed-zone circuits separately.</p>}
    <h3>3. Review the budget</h3>
    {missing.length > 0 && <p role="status">{missing.join(". ")}. Choose “Included or waived” only if the provider confirms there is no extra fee.</p>}
    <div className={s.numbers} aria-live="polite">
      <div><span>Azure / month</span><b>{quote ? cost(quote.monthly) : "Awaiting prices"}</b></div>
      <div><span>Azure + provider / month</span><b>{budget ? cost(budget.combined) : "Pending"}</b></div>
      <div><span>First year including setup</span><b>{budget ? cost(budget.firstYear) : "Pending"}</b></div>
    </div>
    {budget && <p>Monthly carrier fees · <strong>{cost(budget.recurring)}</strong> &nbsp; One-time setup · <strong>{cost(budget.setup)}</strong></p>}
    <p>Provider selections and fees stay in this tab and the combined CSV. Saved and shared Azure estimates include only Microsoft charges.
      The first year assumes 12 identical months and excludes taxes.</p>
    <div className={s.buttons}>
      <button className="btn" type="button" disabled={!budget} onClick={download}>Download combined CSV</button>
      <a href="#scenario">Compare one or two circuits ↓</a>
      <a href="#expressroute-ecmp">Simulate active-active links ↑</a>
    </div>
  </section>;
}
