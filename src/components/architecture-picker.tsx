import { useId, useMemo, useRef, useState } from "react";
import { families, groupedArchitectures } from "@/lib/cost-models/families";
import type { Walkthrough } from "./meridian-library";
import { ServiceIcon } from "./meridian-service-icon";
import s from "./architecture-picker.module.css";

const normalized = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");

export function ArchitecturePicker({ models, current, onChoose }: {
  models: Walkthrough[];
  current: Walkthrough;
  onChoose: (model: Walkthrough) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const heading = useId();
  const [term, setTerm] = useState("");
  const [family, setFamily] = useState("all");
  const groups = useMemo(() => groupedArchitectures(models).map(group => {
    const tags = families.find(f => f.id === group.id)?.members;
    return { ...group, items: group.items.map(item => {
      const services = [...item.graph.nodes, ...(item.graph.supporting ?? [])];
      const words = [item.id, item.title, item.label, tags?.[item.id], item.location, group.label,
        ...services.map(n => n.label + " " + (n.action?.text ?? ""))];
      return { item, keywords: normalized(words.join(" ")) };
    }) };
  }), [models]);
  const category = groups.find(g => g.items.some(x => x.item.id === current.id));
  const terms = term.trim().split(/\s+/).map(normalized);
  const results = groups.filter(g => family === "all" || family === g.id)
    .map(g => ({ ...g, items: g.items.filter(({ keywords }) => terms.every(t => keywords.includes(t))) }))
    .filter(g => g.items.length);
  const total = results.reduce((n, g) => n + g.items.length, 0);

  function filter(group: string, text: string) {
    setFamily(group);
    setTerm(text);
    if (list.current) list.current.scrollTop = 0;
  }
  function choose(model: Walkthrough) {
    dialog.current?.close();
    onChoose(model);
  }

  return <>
    <div className={s.picker}>
      <button className={s.browse} type="button" aria-haspopup="dialog" onClick={() => {
        filter("all", "");
        dialog.current?.showModal();
        search.current?.focus({ preventScroll: true });
      }}>
        <svg width="17" height="17" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
          <circle cx="7.5" cy="7.5" r="5.5"/><path d="m12 12 4 4" strokeLinecap="round"/>
        </svg>
        Browse all {models.length} architectures
      </button>
      <div className={s.current} aria-live="polite">
        <span>{category?.label}</span>
        <strong>{current.title}</strong>
      </div>
    </div>
    <dialog className={s.dialog} aria-labelledby={heading} ref={dialog}
      onClick={event => { if (event.currentTarget === event.target) dialog.current?.close(); }}>
      <div className={s.shell}>
        <header>
          <h2 id={heading}>Choose an architecture</h2>
          <button type="button" className={s.close} aria-label="Close architecture picker" onClick={() => dialog.current?.close()}>×</button>
        </header>
        <div className={s.fields}>
          <input ref={search} type="search" aria-label="Search architectures" placeholder="Search by design or service, e.g. SQL" value={term}
            onChange={e => filter(family, e.target.value)}
            onKeyDown={e => {
              if (e.key === "Enter" && total === 1) { e.preventDefault(); choose(results[0].items[0].item); }
              if (e.key === "ArrowDown" && total) { e.preventDefault(); list.current?.querySelector("button")?.focus(); }
            }} />
          <select aria-label="Workload group" value={family} onChange={e => filter(e.target.value, term)}>
            <option value="all">All groups ({models.length})</option>
            {groups.map(g => <option key={g.id} value={g.id}>{g.label} ({g.items.length})</option>)}
          </select>
        </div>
        <div className={s.status}>
          <span role="status">{total} of {models.length} architectures</span>
          {(term || family !== "all") && <button type="button" onClick={() => {
            filter("all", "");
            search.current?.focus();
          }}>Clear filters</button>}
        </div>
        <div ref={list} className={s.list}>
          {results.map(g => (
            <section key={g.id} aria-label={g.label}>
              <h3>{g.label} <span>{g.items.length}</span></h3>
              <div className={s.grid}>
                {g.items.map(({ item }) => (
                  <button type="button" key={item.id} data-model={item.id} aria-pressed={item.id === current.id}
                    className={s.choice} onClick={() => choose(item)}>
                    <ServiceIcon kind={item.graph.nodes[1].kind} />
                    <span><strong>{item.title}</strong><small>{item.location}</small></span>
                    <span aria-hidden="true">{item.id === current.id ? "✓" : "→"}</span>
                  </button>
                ))}
              </div>
            </section>
          ))}
          {!total && <p>No architectures match. Try another service or clear the filters to see all groups.</p>}
        </div>
      </div>
    </dialog>
  </>;
}
