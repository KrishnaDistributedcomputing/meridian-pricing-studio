"use client";

import { useState } from "react";
import { useDisplayFormat } from "@/lib/display-client";
import { toCsv } from "@/lib/format";
import { providerBudget, type CarrierFees } from "@/lib/cost-models/provider";
import { directoryOptions, directoryUrl, providerCount, providerName, locationsByName, quoteZoneConflict,
  type Selection } from "@/lib/cost-models/provider-directory";
import type { ModelQuote } from "@/lib/cost-models/types";
import s from "./operating-guide.module.css";

type Props = { quote?: ModelQuote; circuits: number; region: string; billingZone: number };

type Circuit = CarrierFees & Selection;
const empty:Circuit = {provider:"", location:"", recurring:"", install:""};

function Handoff({row,index,change}:{row:Circuit; index:number; change:(patch:Partial<Circuit>)=>void}) {
  const [filter,setFilter]=useState("");
  const {carriers,exchanges,sites,matched}=directoryOptions(row,filter);
  const label="Circuit "+(index+1);
  function select(patch:Partial<Selection>) {
    // An amount already supplied for another named carrier or handoff should
    // never be silently attributed to a different provider in the download.
    const replaced = (patch.location!==undefined && row.location) || (patch.provider!==undefined && row.provider);
    change(replaced ? {...patch, recurring:"",install:""} : patch);
    setFilter("");
  }
  return <fieldset className={s.carrier}>
    <legend>{label}</legend>
    <div className={s.directory}>
      <label>Filter directory
        <input className="text-input" type="search" autoComplete="off" aria-label={label+" filter providers or cities"}
          placeholder="Provider or city" value={filter} onChange={e=>setFilter(e.target.value)}/>
      </label>
      <label>ExpressRoute provider
        <select className="text-input" aria-label={label+" ExpressRoute provider"} value={row.provider}
          onChange={e=>select({provider:e.target.value})}>
          <option value="">Choose a provider</option>
          {carriers.length>0 && <optgroup label="Connectivity providers">
            {carriers.map(p=><option key={p.key} value={p.key}>{p.name}</option>)}
          </optgroup>}
          {exchanges.length>0 && <optgroup label="Through an exchange">
            {exchanges.map(p=><option key={p.key} value={p.key}>{p.name} · via exchange</option>)}
          </optgroup>}
        </select>
      </label>
      <label>Peering location
        <select className="text-input" aria-label={label+" peering location"} value={row.location}
          onChange={e=>select({location:e.target.value})}>
          <option value="">All locations</option>
          {sites.map(l=><option key={l.location} value={l.location}>{l.location} · Zone {l.zone}</option>)}
        </select>
      </label>
    </div>
    <div className={s.carrierNote} aria-live="polite">
      {!matched ? "No listed match. Clear the filter or selection, or enter fees without a provider."
        : row.provider ? providerName(row.provider)+" · "+(row.location || sites.length+" matching locations")
        : (carriers.length+exchanges.length)+" provider options"+(row.location?" in "+row.location:"")}
      {(row.provider || row.location) && <> · Changing a selection clears its fees.</>}
    </div>
    <div className={s.feeFields}>
      {(["recurring","install"] as const).map(field =>
        <label key={field}>{field === "recurring" ? "Monthly carrier fee" : "One-time setup"} · USD
          <input aria-label={label + (field === "recurring" ? " monthly carrier fee" : " setup fee") + " in USD"}
            className="text-input" inputMode="decimal" value={row[field]} placeholder="Provider quote"
            onChange={event=>change({[field]:event.target.value})}/>
        </label>)}
    </div>
  </fieldset>;
}

export function ProviderCosts({ quote, circuits, region, billingZone }: Props) {
  const [rows, setRows] = useState<Circuit[]>([empty,empty]);
  const { money } = useDisplayFormat();
  const sites = rows.slice(0, circuits);
  const mismatch = quoteZoneConflict(sites,billingZone);
  const budget = quote && !mismatch ? providerBudget(quote.monthly, sites) : undefined;
  const sameSite = sites.length===2 && sites[0].location && sites[0].location===sites[1].location;
  const complete = sites.every(row => row.recurring && row.install);
  const usd = (amount: number) => amount ? money(amount, "USD") : "Included";
  function download() {
    if (!quote || !budget) return;
    const csv = toCsv([
      ["ExpressRoute", "USD"], ["Azure region", region], ["Circuit billing zone", billingZone],
      ["Azure rate timestamp", quote.pricedAt], ["Meter", "Monthly USD", "Calculation"],
      ...quote.lines.map(line => [line.role, line.monthly, line.usage]),
      ["Azure subtotal", quote.monthly], [],
      ["Provider quote", "Monthly USD", "One-time USD", "Provider", "Peering location", "Location zone"],
      ...sites.map((row, i) => ["Circuit " + (i + 1), Number(row.recurring), Number(row.install),
        providerName(row.provider), row.location || "Unspecified", locationsByName.get(row.location)?.zone ?? "Unconfirmed"]),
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
    <p>Azure covers {circuits === 1 ? "one circuit" : "two circuits"} in billing zone {billingZone} and a shared gateway in {region}.
      Enter the carrier’s quote for both links of each circuit, including access and cross-connect fees.
      Use 0 only for a waived or bundled charge.</p>
    <p>Search {providerCount} provider names or choose a peering location to narrow the list. Confirm availability and fees with the carrier.
      {" "}<a href={directoryUrl} target="_blank" rel="noopener noreferrer">Microsoft’s commercial directory</a> · December 2026 snapshot</p>
    {sites.map((row,i)=><Handoff key={i} row={row} index={i}
      change={patch=>setRows(previous=>previous.map((item,n)=>n===i?{...item,...patch}:item))}/>)}
    {sameSite && <p role="status">Both circuits use the same peering location. Choose independent locations for site redundancy.</p>}
    {mismatch && <p role="alert">The selected handoff or provider is outside billing zone {billingZone}. <a href="#scenario">Compare and apply the matching zone</a> or
      choose a different site. This quote uses one billing zone for both circuits. Price mixed-zone circuits separately.</p>}
    <div className={s.numbers} aria-live="polite">
      <div><span>Azure / month</span><b>{quote ? usd(quote.monthly) : "Awaiting prices"}</b></div>
      <div><span>Azure + provider / month</span><b>{budget ? usd(budget.combined) : "Pending"}</b></div>
      <div><span>First year including setup</span><b>{budget ? usd(budget.firstYear) : "Pending"}</b></div>
    </div>
    {quote && complete && !mismatch && !budget && <p role="alert">Use non-negative fees with up to nine digits and two decimal places.</p>}
    <p>Provider selections and fees stay in this tab and the combined CSV. Saved and shared Azure estimates include only Microsoft charges.
      The first year assumes 12 identical months and excludes taxes.</p>
    <div className={s.buttons}>
      <button className="btn" type="button" disabled={!budget} onClick={download}>Download combined CSV</button>
      <a href="#scenario">Compare one or two circuits ↓</a>
      <a href="#expressroute-ecmp">Simulate active-active links ↑</a>
    </div>
  </section>;
}
