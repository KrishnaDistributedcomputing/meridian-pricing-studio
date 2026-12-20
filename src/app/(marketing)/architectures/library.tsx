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
    <div className={s.result}><span role="status">{shown.length} of {entries.length} designs</span>
      <span>Monthly USD · Azure retail rates cached up to 6 hours</span></div>
    {!shown.length && <p>No matching designs. <button className={s.link} type="button" onClick={() => { setQuery(""); setCategory(""); }}>Clear filters</button></p>}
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
