"use client";

import { useEffect, useMemo, useState } from "react";
import { CURRENCIES, ENVIRONMENTS, ENVIRONMENT_LABEL, type EstimateDocument, type SheetCost } from "@/lib/pricing/types";
import type { ModelQuote, ModelResult } from "@/lib/cost-models/types";
import { regionLabel } from "@/lib/azure/regions";
import { TEMPLATE_CATEGORIES } from "@/lib/template-categories";
import { useDisplayFormat } from "@/lib/display-client";
import { catalog, designBudget, designFor } from "@/lib/architecture/catalog";
import { chargeLabel } from "@/lib/architecture/charge-label";
import { snapshotDay } from "@/lib/architecture/snapshot";
import { AREAS, PILLARS, type Design } from "@/lib/architecture/types";
import {
  breakdown, budgetRows, componentCosts, costCsv, referenceQuote, sheetRows, sum, workbookRows,
  type Assignment, type Budget, type Row, type Tags, type Workbook,
} from "@/lib/architecture/costs";
import { api } from "./api";
import { Icon } from "./calculator/icons";
import { CalculatorLink } from "./calculator-link";
import { networkPlans } from "@/lib/architecture/network";
import { DesignMap } from "./design-map";
import s from "./architecture-catalog.module.css";

const guidance = [
  ["WAF pillars", "well-architected/"],
  ["Cost modelling · CO:02", "well-architected/cost-optimization/cost-model"],
  ["CAF overview", "cloud-adoption-framework/overview"],
  ["Cost allocation tags", "cloud-adoption-framework/ready/azure-best-practices/resource-tagging"],
  ["Landing zones", "cloud-adoption-framework/ready/landing-zone/"],
];

function Guidance({ design }: { design: Design }) {
  return <div className={s.review}>
    <div className={s.cards}>
      <article><h4>Well-Architected Framework</h4><p>{design.waf}</p></article>
      <article><h4>Cloud Adoption Framework</h4><p>{design.caf}</p></article>
      <article><h4>Cost decision</h4><p>{design.lever}</p></article>
      <article><h4>Check before quoting</h4><p>{design.exclusions}</p></article>
    </div>
    <p>Meridian assigns each component one primary WAF pillar and one CAF focus for cost analysis. The test targets are examples. Microsoft’s six CAF foundation areas support separate adoption scenarios.</p>
    <div className={s.links}><strong>Microsoft Learn</strong>
      <a href={design.source} target="_blank" rel="noopener noreferrer">Design guidance ↗</a>
      {guidance.map(([label, path]) => <a key={path} target="_blank" rel="noopener noreferrer" href={"https://learn.microsoft.com/en-us/azure/" + path}>{label} ↗</a>)}
    </div>
  </div>;
}

type CreateContext = { customer: string; currency: string };

function CreateSheet({ id, tags, context }: { id: string; tags: Tags; context: CreateContext }) {
  const [currency, setCurrency] = useState(context.currency);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [sheet, setSheet] = useState("");
  async function create() {
    setBusy(true);
    setSheet("");
    setMessage("");
    try {
      const data = await api<{ sheet: { id: string }; warnings: string[] }>("/api/sheets/template", {
        method: "POST",
        body: JSON.stringify({ templateId: id, currency, architectureTags: tags, ...(context.customer && { clientId: context.customer }) }),
      });
      setSheet(data.sheet.id);
      setMessage(data.warnings?.length ? "Check the pricing warnings and missing rates in the sheet." : "Review price sources before quoting.");
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Unable to create this sheet.");
    } finally { setBusy(false); }
  }
  return <div className={s.create}>
    <p>Studio requests Azure rates for the template quantities and copies your tags. Example amounts stay in this preview.
      {context.customer && " The customer’s currency and region apply where supported."}</p>
    <div className={s.row}>
      {!context.customer && <select aria-label="Quote currency" value={currency} disabled={busy} onChange={e => setCurrency(e.target.value)}>
        {CURRENCIES.map(c => <option key={c}>{c}</option>)}</select>}
      <button className={s.primary} type="button" onClick={create} disabled={busy || !tags.owner.trim() || !tags.costCenter.trim()}>
        {busy ? "Requesting prices…" : sheet ? "Create another sheet" : "Create priced sheet"}</button>
      {sheet && <a target="_blank" rel="noopener" href={"/s/" + sheet}>Open created sheet ↗</a>}
    </div>
    {message && <p role="status">{message}</p>}
  </div>;
}

type Changes = { tags?: Tags; amounts?: Budget; baseline?: ModelQuote | null };
type ViewerProps = {
  id: string; design: Design; rows: Row[]; currency: string; source: string;
  tags?: Tags; update?: (changes: Changes) => void; amounts?: Budget; context?: CreateContext;
  planName?: string; publicView?: boolean; pricedAt?: string;
  assignments?: Record<string, Assignment>; assign?: (line: string, node: number) => void;
};

function Viewer({ id, design, rows, currency, source, tags, update, amounts, context, assignments, assign, planName, publicView, pricedAt }: ViewerProps) {
  const { money: formatMoney, date, dateTime } = useDisplayFormat();
  const [editing, setEditing] = useState(!publicView);
  const [selected, select] = useState<number | null>(null);
  const [tab, switchTab] = useState("Costs");
  const [by, setBy] = useState<"pillar" | "area">("pillar");
  const book = !!assign;
  const onSheet = !tags;
  const connected = rows.filter(row => row.node >= 0);
  const counted = book ? connected : rows;
  const hasPrice = counted.some(row => row.monthly !== null);
  const partial = counted.some(row => row.monthly === null);
  const total = sum(counted);
  const split = breakdown(connected.filter(row => row.monthly !== null), design, by);
  const components = useMemo(() => componentCosts(design, rows), [design, rows]);
  const regions = [...new Set(counted.map(row => row.region).filter(r => r && r !== "Global"))];
  const amountsChanged = amounts && Object.keys(amounts).length > 0;
  const designLink = "/architectures/" + id + (pricedAt && currency!=="USD" ? "?currency="+currency : "");
  const money = (v: number | null, zero?: string) => chargeLabel(v, currency, formatMoney, zero);
  const unassigned = rows.filter(row => !assignments?.[row.id]);
  const show = (index: number) => { select(current => current === index ? null : index); switchTab("Costs"); };
  const visible = rows.filter(row => selected === null || row.node === selected || (book && row.node === -1));
  const tabs = ["Costs", "WAF & CAF", ...(tags ? [context && !book ? "Tags & pricing" : "Cost tags"] : [])];
  function download() {
    const data = costCsv(counted, id, design, currency, source, tags);
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob(["\uFEFF", data], { type: "text/csv;charset=utf-8" }));
    link.download = "Meridian-" + id + "-" + currency + ".csv";
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  return <section className={s.content} aria-label="Architecture cost model">
    <header className={s.head}>
      <div className={s.intro}>
        <div className={s.kicker}>{onSheet ? "Saved quote" : book ? "PAYG workbook" : planName ? "Excel budget" : amountsChanged ? "Edited budget" : pricedAt ? "Azure retail" : "Retail snapshot"} · {currency}
          {regions.length > 0 && " · " + regions.join(" + ")}</div>
        <h2>{design.title}</h2>
        <p>{design.purpose}</p>
        {publicView && !book && !planName && <small>
          {pricedAt ? "Oldest rate · " + dateTime(pricedAt) : "Snapshot · " + date(snapshotDay(id))}
          {amountsChanged && " · Includes your edits"}
        </small>}
      </div>
      <div className={s.total} aria-live="polite">
        <span>{book ? "Assigned" : partial ? "Priced subtotal" : "Monthly"} · {currency}</span>
        <strong data-cost-total="">{book && !counted.length ? "No lines assigned" : money(hasPrice ? total : null, "No net charge")}</strong>
        {hasPrice && total !== 0 && <span>{money(total * 12)} / year</span>}
      </div>
    </header>
    <DesignMap designId={id} network={networkPlans[id]}
      ingestion={counted.some(row => row.service === "Log Analytics" && row.monthly !== null)}
      nodes={components} selected={selected} onSelect={show} currency={currency}
      operationsHref={publicView ? designLink + "#operations" : undefined} />
    <div className={s.bar}>
      <div role="group" aria-label="Architecture details" className={s.tab}>
        {tabs.map(t => <button key={t} type="button" aria-pressed={tab === t} onClick={() => switchTab(t)}>{t}</button>)}
      </div>
      <div className={s.row}>
      {publicView && <>
        <a href={designLink} target="_blank" rel="noopener noreferrer">Sizing &amp; security ↗</a>
        <a href={"/calculator/" + id} target="_blank" rel="noopener noreferrer" title="Open the original design in Studio. Local edits and workbook data stay in this tab.">Open template ↗</a>
      </>}
      {(context || onSheet) && <CalculatorLink section={id} />}
      <button type="button" className={s.export} onClick={download} disabled={!counted.length || !!partial}>
        <Icon name="download" size={15} />{book ? "Assigned CSV" : "Tagged CSV"}</button>
      </div>
    </div>
    {partial && <p className={s.alert} role="alert">Missing prices are excluded from the subtotal. Fill them in before exporting the CSV.</p>}
    {tab === "Costs" && <div className={s.section}>
      <div className={s.bar}>
        <h3>{selected === null ? (book ? "Assign workbook lines" : "Cost by component") : design.nodes[selected][0]}</h3>
        {selected !== null && <button className={s.text} type="button" onClick={() => select(null)}>Show all components</button>}
        {publicView && amounts && <button type="button" className={s.text} disabled={partial && editing}
          onClick={() => setEditing(value => !value)}>{editing ? "Done editing" : "Edit budget"}</button>}
        {amountsChanged && <button type="button" className={s.text} onClick={() => update?.({ amounts: {} })}>Reset amounts</button>}
      </div>
      {book ? <>
        <p><b>{source}</b> · {connected.length} of {rows.length} lines here · Unassigned {unassigned.length
          ? money(unassigned.some(row => row.monthly === null) ? null : sum(unassigned), "No net charge") : "None"}
          {" · "}Workbook {money(rows.some(row => row.monthly === null) ? null : sum(rows), "No net charge")}.</p>
        <p>Select one component per charge. Reassigning a line moves it between designs. This view uses the original monthly amounts.</p>
      </> : onSheet ? <>
        <p>Monthly service charges before support and upfront purchases. Each tile follows the current price of its linked lines. Edit tags in the sheet.</p>
        {connected.length < rows.length && <p className={s.alert}>{rows.length - connected.length} lines outside this design are included in the sheet subtotal.</p>}
      </> : <p>{planName ? "Budget from " + planName + ". Unchanged rows use the workbook samples. " : pricedAt ? "Based on Azure retail prices for the default workload. " : `Starting amounts use Microsoft Azure retail prices from ${date(snapshotDay(id))}. `}{editing ? "Edit a monthly amount using a decimal point." : "Select a component to see its charges."} Totals use unrounded amounts and 12 identical months.</p>}
      {selected !== null && <p className={s.chips}><b>{PILLARS[design.nodes[selected][5]]}</b><b>{AREAS[design.nodes[selected][6]]}</b>
        <span>{design.nodes[selected][3].join(" · ")}</span></p>}
      <div className={s.table} role="table" aria-label="Tagged costs">
        <div className={s.th} role="row"><span role="columnheader">Service and basis</span><span role="columnheader">Component · WAF / CAF</span><span role="columnheader">Monthly · {currency}</span></div>
        {visible.map(row => {
          const node = design.nodes[row.node];
          const elsewhere = assignments?.[row.id];
          return <div key={row.id} className={s.tr} role="row">
            <div role="cell"><strong>{row.name}</strong><small>{[row.service, row.region, row.detail].filter(Boolean).join(" · ")}</small>
              {row.tags && <small>{[row.tags.costCenter, row.tags.owner, row.tags.environment, row.source].filter(Boolean).join(" · ")}</small>}</div>
            <div role="cell">
              {book ? <select aria-label={"Assign " + row.name + " · " + row.id} value={row.node}
                onChange={e => assign?.(row.id, Number(e.target.value))}>
                <option value="-1">{elsewhere && !node ? "In " + designFor(elsewhere.designId)?.title : "Unassigned"}</option>
                {design.nodes.map(([label], i) => <option value={i} key={i}>{label}</option>)}
              </select> : <strong>{node?.[0] || "Outside design"}</strong>}
              {node && <small>{PILLARS[node[5]]} / {AREAS[node[6]]}</small>}
            </div>
            <div role="cell" className={s.number}>
              {amounts && editing ? <input aria-label={row.name + " monthly " + currency} inputMode="decimal" maxLength={15}
                aria-invalid={row.monthly === null} value={amounts[row.id] ?? (row.monthly && Math.abs(row.monthly) < .01
                  ? String(row.monthly) : row.monthly?.toFixed(2) ?? "")}
                onChange={e => update?.({ amounts: { ...amounts, [row.id]: e.target.value } })} />
                : <strong>{money(row.monthly)}</strong>}
            </div>
          </div>;
        })}
        {!visible.length && <p>No linked lines for this component.</p>}
      </div>
      <p className={s.note}><b>Check before quoting</b> · {design.exclusions}</p>
    </div>}
    {tab === "WAF & CAF" && <div className={s.section}>
      <div className={s.bar}><h3>Monthly cost by review focus</h3>
        <select value={by} aria-label="Group cost by" onChange={e => setBy(e.target.value as "pillar" | "area")}>
          <option value="pillar">WAF pillar</option><option value="area">CAF focus</option>
        </select></div>
      <p>Each view counts the linked charges once. Use either view to analyse the same spend.</p>
      {split.map(part => <div className={s.alloc} key={part.label}>
        <span>{part.label}</span><span className={s.track}><i style={{ width: (sum(connected) ? 100 * part.monthly / sum(connected) : 0) + "%" }} /></span>
        <b>{money(part.monthly)}</b></div>)}
      {!split.length && <p>Link a charge to see its share of the budget.</p>}
      <Guidance design={design} />
    </div>}
    {tab === tabs[2] && tags && <div className={s.section}>
      <h3>Cost allocation tags</h3>
      <p>These tags identify {id} in Meridian and its export. You can apply your organization’s own cost centre and owner. Azure resources stay unchanged.</p>
      <div className={s.fields}>
        <label>Cost centre<input value={tags.costCenter} maxLength={80} onChange={e => update?.({ tags: { ...tags, costCenter: e.target.value } })} /></label>
        <label>Owner<input value={tags.owner} maxLength={120} onChange={e => update?.({ tags: { ...tags, owner: e.target.value } })} /></label>
        <label>Environment<select value={tags.environment} onChange={e => update?.({ tags: { ...tags, environment: e.target.value } })}>
          {ENVIRONMENTS.map(t => <option key={t} value={t}>{ENVIRONMENT_LABEL[t]}</option>)}</select></label>
      </div>
      <p>Each exported line also includes its component, primary WAF pillar and CAF focus. Export before leaving to keep a copy of your changes.</p>
      {context && !book && <CreateSheet id={id} tags={tags} context={context} />}
    </div>}
  </section>;
}

type CatalogProps = { retail?: Record<string, ModelResult>; plan?: { name: string; data: Record<string, Changes> }; workbook?: Workbook; initialId?: string; context?: CreateContext; onDesignChange?: (id: string) => void };
const entries = catalog.map(item => {
  const design = designBudget(item.id);
  return {
    ...item, design,
    search: [item.id, item.name, item.summary, design.title, design.owner, design.costCenter, design.purpose,
      ...design.lines.map(row => [row.component, row.role, row.service, row.region, row.pillar, row.area].join(" "))].join(" ").toLowerCase(),
  };
});
const fallback = entries.find(item => item.id === "private-app")!;

export function ArchitectureCatalog({ retail, workbook, initialId, context, plan, onDesignChange }: CatalogProps) {
  const [choice, choose] = useState(initialId || fallback.id);
  const [filter, query] = useState("");
  const [category, setCategory] = useState("");
  const [edits, edit] = useState<Record<string, Changes>>({});
  const [assignments, setAssignments] = useState<Record<string, Assignment>>({});
  const shown = entries.filter(entry => (!category || entry.category === category) &&
    filter.toLowerCase().trim().split(/\s+/).every(word => entry.search.includes(word)));
  const { id, design } = shown.find(item => item.id === choice) || shown[0] || fallback;
  const visibleId = shown.length ? id : "";
  useEffect(() => { onDesignChange?.(visibleId); }, [visibleId, onDesignChange]);
  const tags = edits[id]?.tags ?? plan?.data[id]?.tags ??
    { owner: design.owner, costCenter: design.costCenter, environment: design.environment };
  const amounts = edits[id]?.amounts ?? {};
  // Pin the base prices on the first edit so a late response cannot silently
  // reprice the rest of this budget. Resetting it follows current prices again.
  const baseline = edits[id]?.baseline;
  const quote = workbook || plan ? undefined : baseline === undefined
    ? referenceQuote(design, retail?.[id]?.quote) : baseline ?? undefined;
  const original = workbook?.name || plan?.name || (quote ? "Azure retail · " + quote.pricedAt : "Retail snapshot · " + snapshotDay(id));
  const source = Object.keys(amounts).length ? original + " · edited budget" : original;
  function update(patch: Changes) {
    const pin = patch.amounts && Object.keys(patch.amounts).length ? quote ?? null : undefined;
    edit(prev => ({ ...prev, [id]: { ...prev[id], ...patch, ...(patch.amounts ? { baseline: pin } : {}) } }));
  }
  const rows: Row[] = workbook ? workbookRows(workbook, assignments, id) :
    budgetRows(design, amounts, plan?.data[id]?.amounts, quote);
  function assign(line: string, node: number) {
    const next = { ...assignments };
    if (node < 0) delete next[line];
    else next[line] = { designId: id, node };
    setAssignments(next);
  }
  return <div className={s.container}>
    <div className={s.layout}>
      <aside className={s.library} aria-label="Architecture library">
        <div className={s.bar}><h3>Architectures</h3><span role="status">{shown.length} of {entries.length}</span></div>
        <div className={s.filters}>
          <label className={s.search}><Icon name="search" size={16} />
            <input type="search" placeholder="Search designs or services" aria-label="Search designs or services"
              value={filter} onChange={e => query(e.target.value)} /></label>
          <select aria-label="Architecture category" value={category} onChange={e => setCategory(e.target.value)}>
            <option value="">All workloads</option>
            {TEMPLATE_CATEGORIES.map(cat => <option key={cat.id} value={cat.id}>{cat.label}</option>)}
          </select>
        </div>
        {shown.length > 0 && <>
          <select className={s.mobile} aria-label="Select architecture" value={id} onChange={e => choose(e.target.value)}>
            {shown.map(item => <option key={item.id} value={item.id}>{item.design.title}</option>)}
          </select>
          <div className={s.list}>
            {shown.map(item => <button key={item.id} type="button" data-design={item.id}
              aria-pressed={item.id === id} onClick={() => choose(item.id)}>
              <strong>{item.design.title}</strong>
              <small>{regionLabel(item.region)} · {item.lines} lines
                {assignments && workbook && Object.values(assignments).some(a => a.designId === item.id) && " · Linked"}
              </small></button>)}
          </div>
        </>}
      </aside>
      {shown.length === 0 ? <div className={s.section}>
        <h3>No designs match these filters</h3><button type="button" className={s.text} onClick={() => { setCategory(""); query(""); }}>Clear filters</button>
      </div> : <Viewer key={id} id={id} design={design} currency={workbook?.currency || quote?.currency || "USD"}
        rows={rows} planName={plan?.name} source={source} tags={tags} publicView={!!retail} pricedAt={quote?.pricedAt}
        update={update}
        assignments={assignments} assign={workbook ? assign : undefined} amounts={workbook ? undefined : amounts}
        context={context} />}
    </div>
  </div>;
}

export function SheetArchitecture({ doc, cost }: { doc: EstimateDocument; cost: SheetCost }) {
  const id = doc.architectureId;
  const design = id ? designFor(id) : undefined;
  if (!id || !design) return null;
  return <div className={s.container}><Viewer key={id} id={id} design={design} rows={sheetRows(doc, cost, design)}
    currency={doc.currency} source={doc.name} /></div>;
}
