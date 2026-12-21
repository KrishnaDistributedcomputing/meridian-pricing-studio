"use client";

import { useDisplayFormat, useFormatProfile } from "../../lib/display-client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { calculatorLine, newDraft, type Draft } from "@/lib/calculator-builder";
import { calculatorSection, calculatorViewPath } from "@/lib/calculator-links";
import { designFor } from "@/lib/architecture/catalog";
import { CostField } from "../cost-field";
import { CalculatorLink } from "../calculator-link";
import { ArchitectureCatalog } from "../architecture-catalog";
import { ArchitectureDemo } from "../architecture-demo";
import { GuidedDemo } from "./guided-demo";
import { HubExplorer } from "./hub-explorer";
import { hubSettings, exampleCosts, hubCharges, type HubId } from "../../lib/calculator/hub";
import { projectOutcomes } from "../../lib/calculator/outcomes";
import { OutcomeStudio, defaultOutcome, type OutcomeInputs } from "./outcome-studio";
import { ChangeRegister } from "./change-register";
import { PLAN_LABEL, PLAN_SHORT } from "../../lib/commitment-plan";
import { Traffic } from "./traffic";
import { zoneLabels, type Zone } from "@/lib/topology";
import { sampleNodes, sampleEdges, origins, withSource, type Origin } from "@/lib/calculator/blueprint";
import type { Point } from "@/lib/architecture-layout";
import { REGIONS, regionLabel } from "@/lib/azure/regions";
import type { CanvasDraft } from "@/lib/calculator/canvas-file";
import { suggestNetwork, type NetworkBox } from "@/lib/calculator/networks";
import { NetworkEditor } from "./network-editor";
import { CanvasDialog, type SavedCanvas } from "./canvas-dialog";
import type { PlanOption } from "@/lib/commitment-plan";
import { importedLine, importedPrice, prepareBook, sourceIcon, sourceServices, type Books, type SourceBook } from "@/lib/calculator/imports";
import { compare, scenarioLine, selectedScenario, quoteProblem } from "@/lib/calculator/comparison";
import { Architecture, nextPosition } from "./architecture";
import { Configuration } from "./configuration";
import { defaults, EstimateSettings, pricingTerms, type Settings } from "./estimate-settings";
import { CopyForm } from "./copy-form";
import { ImportPanel } from "./import-panel";
import { Topology } from "./topology";
import { Guide } from "./guide";
import { Icon } from "./icons";
import { Pricing } from "./pricing";
import { usePrices } from "./use-prices";
import s from "./builder.module.css";

type Resource = { id: string; draft: Draft; x: number; y: number; origin?: Origin; zone?: Zone; hubTarget?: HubId };
type Edge = { from: string; to: string };
type Stage = "Design" | "Compare" | "Guide & export";
const stages: Stage[] = ["Design", "Compare", "Guide & export"];

type Mode = "Model" | "Architectures" | "Outcomes" | "Change requests" | "Guided demo";
const modes: Mode[] = ["Model", "Architectures", "Outcomes", "Change requests", "Guided demo"];
const sampleAmount = hubCharges(exampleCosts).subtotal;

export function CalculatorBuilder({ initialCustomer = "", startDemo = false, initialDesign = "" }: { initialCustomer?: string; startDemo?: boolean; initialDesign?: string }) {
  const { money: formatMoney, settings: display } = useDisplayFormat();
  const profile = useFormatProfile();
  const currencyChosen = useRef(!!initialCustomer);
  // On Back, Next can restore the original server props after a local design switch.
  const section = calculatorSection(usePathname());
  const firstDesign = section === null ? initialDesign : section === "demo" ? "" : section;
  const demo = section === null ? startDemo : section === "demo";
  const [mode,setMode] = useState<Mode>(demo ? "Guided demo" : firstDesign ? "Architectures" : "Model");
  const [view,setView] = useState<"canvas" | "hub" | "diagram">("canvas");
  const [reference,setReference] = useState<"hub" | "web" | "samples">("hub");
  const [choice, setChoice] = useState<PlanOption>("payg");
  const [outcomeInputs, setOutcomes] = useState<OutcomeInputs>(defaultOutcome);
  const [includeOutcomes, include] = useState(false);
  const [illustration,setIllustration] = useState(defaultOutcome);
  const [workbook, setWorkbook] = useState(true);
  const [bookVersion, bumpVersion] = useState(0);
  const [visited, visit] = useState(!!firstDesign);
  const [activeDesign, setActiveDesign] = useState(firstDesign);
  const [books, setBooks] = useState<Books>({});
  const [apply, setApply] = useState(false);
  const [settings, setSettings] = useState(() => initialCustomer ? defaults : { ...defaults, currency: display.currency });
  useEffect(() => {
    if (initialCustomer) return;
    try {
      const selected = localStorage.getItem("meridian.calculator.region");
      if (selected && REGIONS.some(r=>r.id===selected && selected!=="global")) {
        setSettings(current => ({...current,region:selected}));
      }
    } catch { /* Browser storage can be disabled. */ }
  }, [initialCustomer]);
  const [resources, setResources] = useState<Resource[]>([]);
  const [edges, setEdges] = useState<Edge[]>([]);
  const [networks, setNetworks] = useState<NetworkBox[]>([]);
  const [network, setNetwork] = useState<NetworkBox>();
  const [pendingSubnet, setPendingSubnet] = useState(false);
  const [file, setFile] = useState<"save"|"open">();
  const [saved, setSaved] = useState<SavedCanvas>();
  const [fileNotice, setFileNotice] = useState("");
  const [canvasVersion, setCanvasVersion] = useState(0);
  const [selection, setSelection] = useState<Resource | null>(null);
  const [stage, setStage] = useState<Stage>("Design");
  const [removed, setRemoved] = useState<{ resources: Resource[]; networks: NetworkBox[]; edges: Edge[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [lastSave, setLastSave] = useState<"canvas" | "excel" | null>(null);
  const panel = useRef<HTMLElement>(null);
  const serial = useRef(0);
  // A late profile response must never reprice a draft or an opened canvas.
  useEffect(() => {
    if (currencyChosen.current || profile?.status === "loading") return;
    currencyChosen.current = true;
    if (!initialCustomer && !selection && !network && !books.payg && !resources.length && !networks.length) {
      setSettings(current => ({ ...current, currency: display.currency }));
    }
  }, [profile?.status, display.currency, initialCustomer, selection, network, books.payg, resources.length, networks.length]);
  const region = settings.region;
  const currency = books.payg?.currency ?? settings.currency;
  const services = books.payg ? sourceServices(books.payg) : undefined;
  const { states: retail, refresh } = usePrices(workbook ? [] : resources.map((r) => r.draft), currency);
  const states = workbook ? resources.map((r) => importedPrice(books, r.draft)) : retail;
  const terms = pricingTerms(settings);
  if (terms && workbook) {
    if (!apply) { terms.discountPct = 0; terms.discountCommitments = false; }
    if (!settings.customerId) terms.agreement = books.payg?.agreement || "As exported";
  }
  const comparison = terms ? compare(states, terms, currency) : null;
  if (workbook && comparison) comparison.basis = {
    files: Object.fromEntries(Object.entries(books).map(([key, book]) => [key, book.fileName])),
    applyDiscount: apply && comparison.terms.discountPct > 0,
  };
  const lines = resources.map(({ draft, id, zone, origin, hubTarget }) => {
    const line = workbook ? importedLine(books, draft) : calculatorLine(draft);
    const links = edges.filter(edge => edge.from === id).map(edge => {
      const box = networks.find(n=>n.id===edge.to);
      return box ? box.name+" ("+box.cidr+")" : String(resources.findIndex(r=>r.id===edge.to)+1);
    });
    if (hubTarget) line.settings.push(...hubSettings(hubTarget));
    if (origin) line.settings.push({ label: "Traffic source", value: origins[origin] });
    if (zone && zone !== "unassigned") line.settings.push({ label: "Logical security zone", value: zoneLabels[zone] });
    if (links.length) line.settings.push({ label: "Connects to", value: links.join(", ") });
    return line;
  });
  const plan = { name: settings.name.trim(), currency, lines, canvas:{
    services:resources.map(({id,x,y},i)=>({id,x,y,name:lines[i].role})), networks, edges,
  } };
  const design:CanvasDraft = { name:plan.name, region, currency, resources, networks, edges, ...(workbook && resources.length > 0 && {workbook:true}) };
  const boxCount = resources.length + networks.length;
  const count = resources.length;
  const monthly = comparison?.scenarios[0].monthly;
  const selected = comparison && selectedScenario(comparison, choice);
  const priceModel = selected?.model ?? choice;
  const selectedMonthly = selected?.monthly;
  const fallback = priceModel !== choice;
  const missing = comparison?.lines.filter((line) => line.state.error).length ?? states.filter((item) => item.error).length;
  const stale = states.some((item) => item.quote?.source === "stale");
  const warnOnLeave = (!lastSave && boxCount > 0) || !!selection || !!network;
  useEffect(() => {
    const path = calculatorViewPath(window.location.pathname, mode, activeDesign);
    if (!path) return;
    // Change the address without remounting the editor or losing workbook assignments.
    if (window.location.pathname !== path || window.location.search || window.location.hash) {
      window.history.replaceState(null, "", path);
    }
    const title = mode === "Architectures" ? designFor(activeDesign)?.title : mode === "Guided demo" ? mode : undefined;
    document.title = (title || "Azure cost calculator") + " · Meridian";
  }, [mode, activeDesign]);
  useEffect(() => {
    if (!warnOnLeave) return;
    function warn(event: BeforeUnloadEvent) { event.preventDefault(); event.returnValue = true; }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [warnOnLeave]);

  const update = useCallback((patch: Partial<Settings>) => {
    if (patch.currency !== undefined || patch.customerId !== undefined) currencyChosen.current = true;
    if (patch.customerId !== undefined) setApply(false);
    setSettings((old) => ({ ...old, ...patch }));
    setLastSave(null);
  }, []);
  function focusPanel() {
    requestAnimationFrame(() => {
      panel.current?.focus({ preventScroll: true });
      panel.current?.scrollIntoView({ block: "start" });
    });
  }
  function show(next: Stage) {
    setStage(next);
    setSelection(null);
    setError("");
    setRemoved(null);
    focusPanel();
  }
  function configure(item: Resource) {
    setSelection(item);
    setLastSave(null);
    setRemoved(null);
    focusPanel();
  }
  function edit(i: number) { configure(resources[i]); }
  function change(next: Resource[], links = edges, boxes = networks) {
    setNetworks(boxes);
    setResources(next);
    setEdges(links);
    setLastSave(null);
    setRemoved(null);
    setError("");
  }
  function resetModel(mode: boolean) {
    change([], [], []);
    setSaved(undefined);
    setFileNotice("");
    setCanvasVersion(v=>v+1);
    bumpVersion(v => v + 1);
    setBooks({});
    setChoice("payg");
    setOutcomes(defaultOutcome);
    include(false);
    setWorkbook(mode);
    setApply(false);
    setView("canvas");
    update({ name: defaults.name, discountCommitments: false });
    setStage("Design");
  }
  function source(mode: boolean) {
    if (mode === workbook) return;
    if ((boxCount || books.payg) && !window.confirm("Switching the price source clears this model and its connections. Continue?")) return;
    resetModel(mode);
  }
  function onImport(model: PlanOption, input: SourceBook) {
    const book = prepareBook(model, input, books.payg);
    if (typeof book === "string") return book;
    if (model === "payg") {
      bumpVersion(v => v + 1);
      update({ name: book.name.slice(0, 90) });
      setView("canvas");
      include(false);
      setApply(false);
    }
    setBooks((previous) => ({ ...previous, [model]: book }));
    setLastSave(null);
    return null;
  }
  function removeBook(model: PlanOption) {
    if (model === "payg") return resetModel(true);
    if (model === choice) setChoice("payg");
    const next = { ...books };
    delete next[model];
    setBooks(next);
    setLastSave(null);
  }
  function addAll() {
    if (!services || count) return;
    const placed: Point[] = [...networks];
    change(services.map(service=>{
      const position = nextPosition(placed);
      placed.push(position);
      return {id:String(++serial.current),draft:newDraft(service,region),...position};
    }));
    setView("canvas");
    focusPanel();
  }
  function save(draft: Draft) {
    if (!selection) return;
    const item = { ...selection, draft };
    change(item.id ? resources.map((r) => r.id === item.id ? item : r) :
      [...resources, { ...item, id: String(++serial.current) }]);
    show(stage);
  }
  function addNetwork(kind:NetworkBox["kind"], point:Point, parentId?:string) {
    const first = kind === "subnet" && !networks.some(box=>box.kind==="vnet");
    setPendingSubnet(first);
    setNetwork({...suggestNetwork(first ? "vnet" : kind, networks, region, parentId), ...point});
  }
  function saveNetwork(box:NetworkBox) {
    const item = {...box, id:box.id || String(++serial.current)};
    const boxes = box.id ? networks.map(n => n.id === item.id ? item :
      n.parentId===item.id ? {...n,region:item.region} : n) : [...networks,item];
    change(resources, edges, boxes);
    setNetwork(pendingSubnet ? {...suggestNetwork("subnet",boxes,item.region,item.id), ...nextPosition([...resources,...boxes])} : undefined);
    setPendingSubnet(false);
  }
  function removeBox(id:string) {
    const children = networks.filter(n=>n.parentId===id);
    if (children.length && !window.confirm("Remove this VNet, its "+children.length+" subnet(s) and their links? Services will stay on the canvas.")) return;
    const removedIds = new Set([id,...children.map(n=>n.id)]);
    change(resources.filter(r=>r.id!==id), edges.filter(edge=>!removedIds.has(edge.from)&&!removedIds.has(edge.to)),
      networks.filter(n=>!removedIds.has(n.id)));
    setRemoved({resources, networks, edges});
  }
  function openCanvas(data:CanvasDraft, record?:SavedCanvas): string | undefined {
    const next = data.resources.slice();
    if (data.workbook) {
      if (!books.payg || !services) return "Load the original PAYG workbook first, then open this design.";
      if (currency!==data.currency) return "Load the original workbook in "+data.currency+" to open this design.";
      for (const [i,r] of next.entries()) {
        const service = services[Number(r.draft.service.id)];
        if (!service || service.name !== r.draft.service.name) return "The service rows differ. Load the original PAYG workbook before opening this design.";
        next[i] = {...r,draft:{...r.draft,service}};
      }
    }
    if ((warnOnLeave || (!data.workbook && books.payg)) &&
        !window.confirm("Replace the current model with this saved design? Unsaved changes will be lost.")) return "Opening cancelled. Your current design is unchanged.";
    if (!data.workbook) {
      setBooks({});
      bumpVersion(v=>v+1);
    }
    serial.current = Math.max(0,...[...next,...data.networks].map(n=>Number(n.id)));
    setWorkbook(!!data.workbook);
    currencyChosen.current = true;
    setSettings({...defaults, name:data.name, region:data.region, currency:data.currency});
    setApply(false);
    setChoice("payg");
    setOutcomes(defaultOutcome);
    include(false);
    change(next,data.edges,data.networks);
    refresh();
    show("Design");
    setView("canvas");
    setSaved(record);
    setCanvasVersion(v=>v+1);
    setLastSave("canvas");
    setFileNotice(data.workbook?"Opened design. Check price inputs against the current workbook.":"Opened design. Retail prices are recalculated for the saved regions.");
    setFile(undefined);
    return undefined;
  }
  async function download(quote = false) {
    if (!count || !plan.name || selection || busy || !comparison || (quote && quoteProblem(comparison, choice))) return;
    setBusy(true);
    setError("");
    try {
      const { buildCalculatorWorkbook, buildPlanningQuote } = await import("@/lib/calculator-workbook");
      const bytes = quote ? await buildPlanningQuote(plan, comparison, choice)
        : await buildCalculatorWorkbook(plan, comparison, includeOutcomes && projection ? outcomeInputs : undefined, choice);
      const url = URL.createObjectURL(new Blob([Uint8Array.from(bytes)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      const link = document.createElement("a");
      link.download = `${plan.name.replace(/[^\p{L}\p{N}_-]+/gu, "-").slice(0, 80)}-${currency}${quote ? "-quote-" + choice : ""}.xlsx`;
      link.href = url;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
      if (!quote) {
        setLastSave("excel");
        setFileNotice("Excel workbook exported");
      }
    } catch {
      setError("Excel export failed. Your selections are still here. Try downloading again.");
    } finally {
      setBusy(false);
    }
  }
  const nodes = resources.map((r, index) => {
    const price = comparison && scenarioLine(comparison, index, priceModel)?.monthly;
    const share = price != null && selectedMonthly != null && selectedMonthly > 0 ? price / selectedMonthly : undefined;
    return { ...r, line: lines[index], share, price: price != null ? formatMoney(price, currency) + "/mo" :
      !terms ? "Check discount" : comparison?.lines[index].state.error ? "Unpriced" : "Pricing…" };
  });

  const scene = withSource([...nodes.map(({ id, draft, x, y, line, price, origin, zone }) => ({
    id, x, y, origin, zone, name: line.role, region: line.region, sku: line.quantity + " × " + line.sku, price, kind: sourceIcon(draft.service),
  })), ...networks.map(box=>({
    id:box.id,x:box.x,y:box.y,name:box.name,kind:"network",region:regionLabel(box.region),price:"",
    sku:(box.kind==="vnet"?"VNet":"Subnet in "+networks.find(n=>n.id===box.parentId)?.name)+" · "+box.cidr,
  }))], edges);
  const ready = !workbook || !!books.payg;
  const priceSource = workbook ? books[priceModel]?.fileName ?? "Calculator export" : "Retail sandbox";
  const pricedView = <HubExplorer currency={currency}
    options={<CostField label="Diagram purchase option" help="Choose the monthly costs shown on the diagram." example="Start with pay as you go, then select a one-year reservation to check the difference.">
      <select aria-label="Diagram purchase option" value={priceModel} onChange={(event) => setChoice(event.target.value as PlanOption)}>
        {comparison?.scenarios.map(({ model, monthly }) => <option value={model} disabled={monthly == null} key={model}>{PLAN_LABEL[model]}</option>)}
      </select>
    </CostField>}
    priceSource={priceSource + " · " + PLAN_LABEL[priceModel] + (priceModel === "payg" ? "" : " · monthly equivalent") + (stale ? " · verify stale rates" : "")}
    lines={resources.map(({ id, hubTarget }, i) => {
      const amounts = comparison?.lines[i].scenarios;
      const current = amounts?.find((item) => item.model === priceModel)?.monthly;
      const price = current ?? (workbook ? null : amounts?.[0].monthly ?? null);
      return { id, name: lines[i].role, detail: [lines[i].quantity + " × " + lines[i].sku, lines[i].region,
        current == null && price != null ? "PAYG retained" : ""].filter(Boolean).join(" · "), monthly: price, target: hubTarget };
    })}
    onAssign={(id,hubTarget) => change(resources.map((r) => r.id === id ? { ...r, hubTarget } : r))}
  />;
  const projection = monthly != null && outcomeInputs.unit.trim() ? projectOutcomes({ ...outcomeInputs, monthly }) : null;
  const pcr = count ? {
    name: plan.name, currency, monthly: monthly != null && !stale ? Number(monthly.toFixed(6)) : null,
    upfront: includeOutcomes && projection ? outcomeInputs.upfront : 0,
    source: (books.payg?.fileName ?? "Retail sandbox") + " · Net PAYG · " + count + " canvas lines",
    outcome: includeOutcomes && projection ? Math.round(projection.outcomes).toLocaleString("en-US") + " successful outcomes in year one (" + outcomeInputs.unit + ")" : "",
    impact: includeOutcomes && projection ? "At the modeled adoption rate, phased capacity costs " + formatMoney(projection.staged,currency) +
      " in year one versus " + formatMoney(projection.full,currency) + " from day one. The proposed monthly amount is the full-scale PAYG cost." : "",
  } : undefined;
  function switchMode(next: Mode) {
    if (next === mode) return;
    if (next === "Architectures") visit(true);
    setMode(next);
    document.querySelector('[aria-label="Model tools"]')?.scrollIntoView({ block: "start" });
  }
  return (
    <div className={`page ${s.builder}`}>
      {network && <NetworkEditor key={network.id+network.kind} initial={network} boxes={networks}
        save={saveNetwork} close={()=>{setPendingSubnet(false);setNetwork(undefined);}}/>}
      {file && <CanvasDialog mode={file} canvas={design} saved={saved} close={()=>setFile(undefined)}
        onSaved={(name,record)=>{
          setSettings(prev=>({...prev,name}));
          if(record) setSaved(record);
          setFileNotice(record?"Saved privately · "+name+" · revision "+record.revision:"Downloaded "+name+" as an editable design.");
          setLastSave("canvas");
          setFile(undefined);
        }} onOpen={openCanvas}/>}
      <div className={s.top}>
        <Link href={initialCustomer ? `/studio?customer=${initialCustomer}` : "/studio"} onNavigate={(event) => {
          if (warnOnLeave && !window.confirm("Leave this draft? Unsaved changes will be lost.")) event.preventDefault();
        }}><Icon name="back" size={15} /> New estimate</Link>
        {mode === "Model" && <nav className={s.steps} aria-label="Estimate steps">
          {stages.map((item, i) => (
            <button key={item} aria-current={stage === item ? "step" : undefined} disabled={busy || !!selection || (i > 0 && (!count || !terms))}
              onClick={() => show(item)}><span>{i + 1}</span>{item}</button>
          ))}
        </nav>}
      </div>
      <div className={s.row}>
        <h1>Azure cost modeling</h1>
        <div className={s.row}>
          <span className={s.note}>{lastSave ? "Design · "+plan.name : saved ? "Unsaved changes · "+saved.name : "Save your design before leaving"}</span>
          {mode==="Model" && !selection && (!ready || stage!=="Design" || view!=="canvas") &&
            <button type="button" className="btn" disabled={busy} onClick={()=>setFile("open")}>Open canvas</button>}
          {mode==="Model" && !selection && !!boxCount && (stage!=="Design" || view!=="canvas") &&
            <button type="button" className="btn primary" disabled={busy} onClick={()=>setFile("save")}>Save</button>}
          <CalculatorLink section={mode === "Guided demo" ? "demo" : undefined} />
        </div>
      </div>
      <div className={s.row}>
        <nav className={s.sources} aria-label="Model tools">
          {modes.map((value) => <button key={value} type="button" disabled={busy || !!selection} aria-pressed={mode === value} onClick={() => switchMode(value)}>{value}</button>)}
        </nav>
        <Link href="/docs/cost-modeling" target="_blank" rel="noopener noreferrer">Self-help guide ↗</Link>
      </div>
      {mode === "Model" && stage === "Design" && !selection && <>
        <div className={s.sources} role="group" aria-label="Price source">
          <button aria-pressed={workbook} onClick={() => source(true)}>Calculator exports</button>
          <button aria-pressed={!workbook} onClick={() => source(false)}>Explore retail prices</button>
        </div>
        {workbook ? <ImportPanel books={books} onImport={onImport} onRemove={removeBook} /> :
          <p className={s.note}>Retail sandbox · Azure Retail Prices API estimates are separate from the customer’s calculator exports.</p>}
      </>}
      <div hidden={!ready || mode !== "Model"}><EstimateSettings settings={settings} initialCustomer={initialCustomer} onChange={update} locked={busy || !!selection}
        workbookCurrency={workbook ? currency : undefined} apply={apply} toggle={(enabled) => { setApply(enabled); update({ discountCommitments: false }); }} /></div>
      <section tabIndex={-1} ref={panel} className={s.panel} aria-label="Estimate workspace">
        {visited && <div hidden={mode !== "Architectures"}>
          <ArchitectureCatalog key={bookVersion} initialId={activeDesign} onDesignChange={setActiveDesign}
            context={{ customer: settings.customerId, currency }}
            workbook={books.payg ? {
              name: books.payg.fileName, currency, lines: books.payg.lines.map((row, i) => ({
                id: String(i + 1), name: services?.[i].name || row.service,
                detail: services?.[i].description || row.label, monthly: row.monthlyCost === null ? null : Number(row.monthlyCost),
              })),
            } : undefined} />
        </div>}
        {mode === "Architectures" ? null : mode === "Guided demo" ? <GuidedDemo close={() => switchMode("Model")} /> :
          mode === "Change requests" ? <ChangeRegister proposal={pcr} /> :
          mode === "Outcomes" ? <>
            <OutcomeStudio monthly={ready ? monthly ?? null : sampleAmount} currency={ready ? currency : "CAD"}
              source={!ready ? "Fictional hub budget · no customer prices" : (books.payg?.fileName ?? "Retail sandbox") + " · all canvas lines · net PAYG" + (stale ? " · stale rates" : "")}
              value={ready ? outcomeInputs : illustration}
              onChange={ready ? (value) => { setOutcomes(value); setLastSave(null); } : setIllustration} />
            {ready && count > 0 && <div className={s.terms}>
              <CostField label="Include this outcome model in Excel and proposed changes" help="Attach the current projection to the proposal and workbook." example="Include completed orders to show cost per successful order.">
                <input type="checkbox" checked={includeOutcomes} disabled={!projection && !includeOutcomes}
                  onChange={(e) => { include(e.target.checked); setLastSave(null); }} />
              </CostField>
              {!projection && <span role="alert">Complete the pricing and outcome inputs before including the projection.</span>}
              <button type="button" className="btn" disabled={!projection} onClick={() => { include(true); setLastSave(null); switchMode("Change requests"); }}>Propose a change</button>
            </div>}
            <button type="button" className="btn" onClick={() => switchMode("Model")}>Return to model</button>
          </> :
        !ready ? <>
          <div className={s.sources} role="group" aria-label="Reference designs">
            <button aria-pressed={reference === "hub"} onClick={() => setReference("hub")}>Hub and spoke</button>
            <button aria-pressed={reference === "web"} onClick={() => setReference("web")}>Web application</button>
            <button aria-pressed={reference === "samples"} onClick={() => setReference("samples")}>Sample workloads</button>
          </div>
          {reference === "samples" ? <ArchitectureDemo /> : reference === "hub" ? <HubExplorer currency="CAD" /> : <div className={s.sample}>
          <div className={s.row}><h2>Explore a prebuilt web application</h2><span className={s.note}>3D example · No customer prices</span></div>
          <Topology nodes={sampleNodes} edges={sampleEdges} currency="" />
        </div>}
        </> : selection ? (
          <div className={s.configure}>
            {workbook ? <CopyForm books={books} initial={selection.draft} editing={!!selection.id} onSave={save} onCancel={() => show(stage)} /> :
              <Configuration initial={selection.draft} editing={!!selection.id} onSave={save} onCancel={() => show(stage)} />}
            <aside className={s.tip}>
              <h2>Pricing this service</h2>
              {workbook ? <p>Use the service exactly as exported. Each copy repeats the complete monthly charge. Editing the card leaves your source workbook unchanged.</p> :
              <p>Choose your region, size and usage. Add the service to see matching Azure retail prices in {currency}.</p>}
              {selection.draft.values.osDisk && <p>Include an LRS OS disk here or add a separate disk card. Avoid counting the disk twice.</p>}
              <p>Compare PAYG, reservations and savings plans after adding your services. Check quota and licensing before committing.</p>
            </aside>
          </div>
        ) : <>
          <div className={s.toolbar}>
            {stage !== "Design" && <button className="btn" disabled={busy} onClick={() => show(stage === "Compare" ? "Design" : "Compare")}>
              <Icon name="back" size={16} />{stage === "Compare" ? "Back to canvas" : "Back to comparison"}
            </button>}
            <div className={s.summary} role="status">
              <span>{PLAN_SHORT[priceModel]} · {currency} / month</span>
              <strong>{!count ? "Add a service" : !terms ? "Check discount" : selectedMonthly != null ? formatMoney(selectedMonthly, currency) :
                missing ? `${missing} unpriced` : "Pricing…"}</strong>
              {stale && <span>Stale rates · verify</span>}
              {fallback && <span>{PLAN_LABEL[choice]} unavailable. Showing PAYG. <button type="button" className="text-btn" onClick={() => setChoice("payg")}>Use PAYG</button></span>}
            </div>
            {stage !== "Guide & export" && <button className="btn primary" disabled={!count || !terms}
              onClick={() => show(stage === "Design" ? "Compare" : "Guide & export")}>
              {stage === "Design" ? "Compare costs" : "Create costing sheet"} <Icon name="arrow" size={16} />
            </button>}
          </div>
          {stage === "Design" && <>
            {removed && <div className={s.undo}>Removed from canvas. <button onClick={() => change(removed.resources, removed.edges,removed.networks)}>Undo</button></div>}
            {lastSave && fileNotice && <p role="status" className={s.note}>{fileNotice}</p>}
            <div className={s.view}>
              <div role="group" aria-label="Architecture view" className={s.sources}>
                <button aria-pressed={view === "canvas"} onClick={() => setView("canvas")}>Design canvas</button>
                <button aria-pressed={view === "diagram"} onClick={() => setView("diagram")}>{boxCount ? "3D view" : "3D example"}</button>
                <button aria-pressed={view === "hub"} onClick={() => setView("hub")}>Hub and spoke</button>
              </div>
              {workbook && !count && <button className="btn" onClick={addAll}>Add all services</button>}
            </div>
            {count > 0 && view !== "hub" && <Traffic nodes={nodes.map(({ id, origin, zone, line }) => ({ id, origin, zone, name: line.role }))}
              setOrigin={(id, origin) => change(resources.map((item) => ({ ...item, origin: item.id === id ? origin : undefined })))}
              setZone={(id, zone) => change(resources.map((item) => item.id === id ? { ...item, zone } : item))} />}
            {view === "hub" ? pricedView : view === "diagram" ? <Topology nodes={boxCount ? scene.nodes : sampleNodes} edges={boxCount ? scene.edges : sampleEdges} currency={count ? currency : ""} /> :
            <Architecture key={canvasVersion} services={services} nodes={nodes} edges={edges}
              networks={networks} onNetwork={addNetwork} onFile={setFile}
              onAdd={(service, point) => configure({ id: "", draft: newDraft(service, region), ...point })}
              onEdit={id=>{
                const box=networks.find(item=>item.id===id);
                if (box) setNetwork(box);
                else edit(resources.findIndex(r=>r.id===id));
              }}
              onDuplicate={(id) => {
                const { draft, zone, hubTarget } = resources.find((item) => item.id === id)!;
                change([...resources, { id: String(++serial.current), ...nextPosition([...resources,...networks]), zone, hubTarget,
                  draft: { ...draft, role: draft.role.trim().slice(0, 93) + " (copy)" } }]);
              }}
              onRemove={removeBox}
              onMove={positions=>change(resources.map(item=>({...item,...positions[item.id]})), edges,
                networks.map(box=>({...box,...positions[box.id]})))}
              onEdges={(links) => change(resources, links)} />}
            {missing > 0 && <p className={s.error}>Open Compare costs to check the missing prices and retry.</p>}
          </>}
          {stage === "Compare" && comparison && <Pricing active={priceModel} onSelect={setChoice} data={comparison} currency={currency} lines={lines} edit={edit}
            refresh={() => { refresh(); setLastSave(null); }} />}
          {stage === "Guide & export" && comparison && <Guide plan={plan} data={comparison} edit={edit} requested={choice} download={quote => void download(quote)}
            busy={busy} downloaded={lastSave==="excel"} error={error} />}
        </>}
      </section>
    </div>
  );
}
