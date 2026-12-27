"use client";

import { snapshotDay } from "@/lib/architecture/snapshot";
import Link from "next/link";
import { useState } from "react";
import type { StartingModel } from "@/lib/cost-models/types";
import { EstimateCurrency } from "@/components/estimate-currency";
import { useStartingCurrency, useStartingQuotes } from "@/components/starting-quotes";
import { ArchitectureCatalog } from "@/components/architecture-catalog";
import { ArchitectureExamples } from "@/components/architecture-examples";
import { ArchitectureWorkbook, type LibraryFile } from "@/components/architecture-workbook";
import { Icon } from "@/components/calculator/icons";
import { useDisplayFormat } from "@/lib/display-client";
import { TEMPLATE_CATEGORIES, type TemplateCategory } from "@/lib/template-categories";
import s from "./architectures.module.css";

type Entry = {
  id: string; title: string; purpose: string; pattern: string; category: TemplateCategory;
  icons: string[]; search: string; monthly: number;
};

export function Library({ entries, order }: { entries: Entry[]; order: StartingModel[] }) {
  const { money, date } = useDisplayFormat();
  const { currency, query: currencyQuery, change } = useStartingCurrency();
  const { results } = useStartingQuotes(order, "private-app", currency);
  const [current, setCurrent] = useState("private-app");
  const [file, setFile] = useState<LibraryFile>({});
  const [version, setVersion] = useState(0);
  function apply(next: LibraryFile) {
    setFile(next);
    setVersion(previous => previous + 1);
  }
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const terms = query.toLowerCase().trim().split(/\s+/);
  const shown = entries.filter(entry => (!category || entry.category === category) &&
    terms.every(term => entry.search.includes(term)));
  const fabric = (!category || category === "data") && terms.every(term =>
    "microsoft fabric capacity analytics power bi onelake warehouse data factory spark direct lake azure pricing costing calculator".includes(term));
  const avd = (!category || category === "infrastructure") && terms.every(term =>
    "avd azure virtual desktop pooled access session hosts fslogix remoteapp pricing costing calculator canada central".includes(term));
  const calculators = Number(fabric) + Number(avd);
  return <>
    <header className={s.libraryHeader} id="explore">
      <div>
        <h1>Azure architecture library</h1>
        <p>Explore {entries.length} designs with live pricing, security boundaries, audit queries, governance and recovery exercises.</p>
      </div>
      <div className={s.actions}>
        <Link className={s.link} href={"/architectures/expressroute"+currencyQuery+"#expressroute-connection"}>ExpressRoute connection and failover →</Link>
        <a href="#prices" className={s.link}>Compare retail estimates ↓</a>
        <ArchitectureWorkbook active={!!(file.workbook || file.plan)} onApply={apply} />
      </div>
    </header>
    <ArchitectureExamples key={version} workbook={file.workbook}>
      <ArchitectureCatalog initialId={file.plan?.selected || current} onDesignChange={setCurrent}
        plan={file.plan} workbook={file.workbook} retail={results} />
    </ArchitectureExamples>
    <p className={s.privacy}>Workbook data and budget edits stay in this tab. Export your changes before leaving.
      {" "}<a className={s.link} href="/docs/cost-modeling" target="_blank" rel="noopener noreferrer">Cost modeling guide ↗</a>
    </p>
    <section className={s.prices} id="prices" aria-labelledby="prices-title">
      <div className={s.subhead}>
        <h2 id="prices-title">Compare retail estimates</h2>
        <a href="#explore" className={s.link}>Back to the library ↑</a>
      </div>
      <p>These reference estimates use each design’s default sizing. Select any design to review its operating controls and compare a change. Workbook amounts and local edits stay in the interactive view.</p>
      <EstimateCurrency value={currency} onChange={change}/>
      <div className={s.tools}>
        <div className={s.categories} role="group" aria-label="Workload">
          {[{ id: "", label: "All designs" }, ...TEMPLATE_CATEGORIES].map(({ id, label }) =>
            <button type="button" key={id} aria-pressed={category === id} onClick={() => setCategory(id)}>{label}</button>)}
        </div>
        <label className={s.search}>
          <Icon name="search" />
          <input type="search" aria-label="Search designs, services or regions" placeholder="Find a service, design or region" value={query} onChange={e => setQuery(e.target.value)} />
        </label>
      </div>
      <div className={s.result}><span role="status">{!shown.length && calculators
        ? calculators + (calculators === 1 ? " matching calculator" : " matching calculators")
        : shown.length + " of " + entries.length + " reference designs"}</span>
        <span>Monthly {currency} · Azure retail rates cached up to 6 hours</span></div>
      {fabric && <p className={s.special}><Link href="/fabric">Microsoft Fabric architecture and cost calculator →</Link></p>}
      {avd && <p className={s.special}><Link href="/avd">Azure Virtual Desktop 3D costing →</Link></p>}
      {!shown.length && !calculators && <p>No matching designs. <button className={s.link} type="button" onClick={() => { setQuery(""); setCategory(""); }}>Clear filters</button></p>}
      <div className={s.grid}>
        {shown.map(entry => <Link href={"/architectures/" + entry.id + currencyQuery} prefetch={false} key={entry.id} data-category={entry.category} className={s.card}>
          <div className={s.meta}>
            <span>{TEMPLATE_CATEGORIES.find(cat => cat.id === entry.category)?.label}</span>
            <div aria-hidden="true">{entry.icons.slice(0, 4).map((icon, i) => <i key={i}><Icon name={icon} size={16} /></i>)}</div>
          </div>
          <h2>{entry.title}</h2>
          <p>{entry.purpose}</p>
          <div className={s.pattern}>{entry.pattern}</div>
          <div className={s.cardFoot}><b data-live-total={results[entry.id]?.quote?.monthly}>{results[entry.id]?.quote
            ? money(results[entry.id].quote!.monthly, currency)
            : currency !== "USD" ? (results[entry.id]?.error ? "Rates unavailable" : "Pricing…") : money(entry.monthly, "USD") + ` (${date(snapshotDay(entry.id))} snapshot)`}</b> / mo · {entry.icons.length} components <Icon name="arrow" /></div>
        </Link>)}
      </div>
    </section>
  </>;
}
