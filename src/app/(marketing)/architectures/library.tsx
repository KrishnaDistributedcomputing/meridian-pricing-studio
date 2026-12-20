"use client";

import Link from "next/link";
import { useState } from "react";
import { useStartingQuotes } from "@/components/starting-quotes";
import { Icon } from "@/components/calculator/icons";
import { useDisplayFormat } from "@/lib/display-client";
import { TEMPLATE_CATEGORIES, type TemplateCategory } from "@/lib/template-categories";
import s from "./architectures.module.css";

type Entry = {
  id: string; title: string; purpose: string; category: TemplateCategory;
  icons: string[]; search: string; monthly: number;
};

export function Library({ entries, order }: { entries: Entry[]; order: { id: string }[] }) {
  const { money, date } = useDisplayFormat();
  const { results } = useStartingQuotes(order);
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
      <span>Monthly USD · Azure retail rates cached up to 6 hours</span></div>
    {fabric && <p className={s.special}><Link href="/fabric">Microsoft Fabric architecture and cost calculator →</Link></p>}
    {avd && <p className={s.special}><Link href="/avd">Azure Virtual Desktop 3D costing →</Link></p>}
    {!shown.length && !calculators && <p>No matching designs. <button className={s.link} type="button" onClick={() => { setQuery(""); setCategory(""); }}>Clear filters</button></p>}
    <div className={s.grid}>
      {shown.map(entry => <Link href={"/architectures/" + entry.id} prefetch={false} key={entry.id} data-category={entry.category} className={s.card}>
        <div className={s.meta}>
          <span>{TEMPLATE_CATEGORIES.find(cat => cat.id === entry.category)?.label}</span>
          <div aria-hidden="true">{entry.icons.slice(0, 4).map((icon, i) => <i key={i}><Icon name={icon} size={16} /></i>)}</div>
        </div>
        <h2>{entry.title}</h2>
        <p>{entry.purpose}</p>
        <div className={s.cardFoot}><b data-live-total={results[entry.id]?.quote?.monthly}>{results[entry.id]?.quote
          ? money(results[entry.id].quote!.monthly, "USD")
          : money(entry.monthly, "USD") + ` (${date("2026-12-20")} snapshot)`}</b> / mo · {entry.icons.length} components <Icon name="arrow" /></div>
      </Link>)}
    </div>
  </>;
}
