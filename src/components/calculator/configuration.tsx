import { useEffect, useRef, useState } from "react";
import type { CatalogRow } from "@/lib/azure/catalog-rows";
import { REGIONS } from "@/lib/azure/regions";
import { activeFields, validateDraft, type Draft } from "@/lib/calculator-builder";
import { api } from "../api";
import { CostField, CostHelpToggle } from "../cost-field";
import { calculatorGuidance } from "@/lib/calculator/field-guidance";
import { VmSkuSelect } from "../vm-sku-select";
import { Icon, ServiceIcon } from "./icons";
import styles from "./builder.module.css";

export function Regions({ global = false }: { global?: boolean }) {
  return REGIONS.filter((r) => global || r.id !== "global").map((r) => <option key={r.id} value={r.id}>{r.name}{r.access ? " · "+r.access : ""}</option>);
}

function MeterSearch({ region, onSelect }: { region: string; onSelect: (row: CatalogRow) => void }) {
  const [term, setTerm] = useState("");
  const [results, setResults] = useState<CatalogRow[]>([]);
  const [status, setStatus] = useState("");
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);

  async function search() {
    controller.current?.abort();
    controller.current = new AbortController();
    const { signal } = controller.current;
    setResults([]);
    setStatus("Searching Azure retail meters…");
    try {
      const query = new URLSearchParams({ region, q: term.trim(), currency: "USD" });
      const { items } = await api<{ items: CatalogRow[] }>(`/api/catalog/rates?${query}`, { signal });
      if (signal.aborted) return;
      const found = items.filter((item) => item.armRegionName?.toLowerCase() === region || (region === "global" && !item.armRegionName));
      setResults(found);
      setStatus(found.length ? "Choose a meter to fill the fields below." : "No match in this region. Try a different name or type the details below.");
    } catch {
      if (!signal.aborted) setStatus("Catalog unavailable. Enter the meter details below.");
    }
  }

  return (
    <div className={styles.lookup}>
      <div className={styles.searchRow}>
        <CostField label="Search retail meters" help="Match a service in this region, then pick a result to fill the exact billing fields." example="Search Key Vault and look for the Operations meter.">
          <input className="text-input" placeholder="e.g. Key Vault"
            value={term} maxLength={140} onChange={(e) => {
              controller.current?.abort();
              setTerm(e.target.value);
              setResults([]);
              setStatus("");
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                if (term.trim().length >= 2) void search();
              }
            }} />
        </CostField>
        <button type="button" className="btn" disabled={term.trim().length < 2} onClick={() => void search()}>Search meters</button>
      </div>
      <p role="status">{status}</p>
      {results.length > 0 && <div className={styles.results}>
        {results.map((item, index) => (
          <button key={index} type="button" onClick={() => {
            onSelect(item);
            setResults([]);
            setStatus("Meter selected. Confirm the billing unit and monthly usage below.");
          }}>
            <strong>{item.productName} · {item.armSkuName || item.skuName}</strong>
            <span>{item.meterName} · {item.unitOfMeasure}</span>
          </button>
        ))}
      </div>}
    </div>
  );
}

type Props = {
  initial: Draft;
  editing: boolean;
  onSave: (draft: Draft) => void;
  onCancel: () => void;
};

export function Configuration({ initial, editing, onSave, onCancel }: Props) {
  const [draft, setDraft] = useState(initial);
  const [error, setError] = useState("");
  const { service, values } = draft;
  function patch(next: Partial<Draft>) {
    setDraft({ ...draft, ...next });
    setError("");
  }
  function change(key: string, value: string) {
    patch({ values: { ...values, [key]: value } });
  }
  const custom = service.id === "catalog";
  return (
    <form data-cost-section className={styles.form} onSubmit={(event) => {
      event.preventDefault();
      const problem = validateDraft(draft);
      if (problem) return setError(problem);
      onSave(draft);
    }}>
      <div className={styles.heading}>
        <ServiceIcon id={service.id} />
        <div><h2>{service.name}</h2><p>{editing ? "Edit this line" : "Configure a new line"}</p></div>
        <CostHelpToggle />
      </div>
      <div className={styles.fields}>
        <CostField label="Workload name" help="Use a unique name to find this resource on the canvas and in the export." example="Orders · production">
          <input className="text-input" required maxLength={100} placeholder="e.g. Application tier" value={draft.role} onChange={(e) => patch({ role: e.target.value })} />
        </CostField>
        <CostField label="Region" help={service.id === "network" ? "Choose where the traffic starts. Rates depend on the route." : "Choose the location used to look up this service’s price."}
          example={custom ? "Use Global only for a meter billed independently of region." : "Choose Canada Central for resources hosted in that region."}>
          <select className="text-input" value={draft.region} onChange={(e) => patch({ region: e.target.value })}><Regions global={custom} /></select>
        </CostField>
        {custom && <MeterSearch key={draft.region} region={draft.region} onSelect={(item) => patch({
          role: draft.role || item.serviceName,
          values: { ...values, service: item.serviceName, sku: item.armSkuName || item.skuName || item.meterName,
            product: item.productName, meter: item.meterName, unit: item.unitOfMeasure },
        })} />}
        {activeFields(draft).map((field) => {
          const { key, label } = field;
          const value = values[key];
          const guide = calculatorGuidance(draft, key);
          if (field.kind === "vm") return (
            <CostField className={styles.full} key={key} label={service.id === "aks" ? "Node VM size" : label} {...guide}>
              <VmSkuSelect id="calculator-vm" aria-label={service.id === "aks" ? "Node VM size" : label} value={value} onChange={(v) => change(key, v)} />
            </CostField>
          );
          return (
            <CostField key={key} label={label} {...guide} onPick={raw => change(key, raw)}>
              {field.kind === "choice" ? (
                <select className="text-input" value={value} onChange={(e) => change(key, e.target.value)}>
                  {field.options?.map((option) => <option key={option}>{option}</option>)}
                </select>
              ) : (
                <input className="text-input" type={field.kind} min={field.min} max={field.max} step={field.step} maxLength={180} required value={value} onChange={(e) => change(key, e.target.value)} />
              )}
            </CostField>
          );
        })}
        <CostField label={`Quantity · ${service.units}`} {...calculatorGuidance(draft, "quantity")} onPick={quantity => patch({ quantity })}>
          <input className="text-input" type="number" required min={1} max={1000000} step={1} value={draft.quantity} onChange={(e) => patch({ quantity: e.target.value })} />
        </CostField>
        <div className={styles.full}>
          <CostField label="Notes (optional)" help="Record assumptions for the person reviewing this line. Notes do not change the price." example="Usage based on the last 30 days. Review after the next rollout.">
            <textarea className="text-input" rows={2} maxLength={600} value={draft.notes} onChange={(e) => patch({ notes: e.target.value })} placeholder="Add sizing assumptions or other calculator settings" />
          </CostField>
        </div>
      </div>
      {error && <p role="alert" className={styles.error}>{error}</p>}
      {service.id === "disk" && values.sku.startsWith("E") && <p className={styles.note}>Count one transaction per 256 KiB of I/O, rounded up per operation. Hourly caps assume even use over 730 hours.</p>}
      {service.id === "disk" && values.sku.startsWith("S") && <p className={styles.note}>Enter billable transactions after any regional I/O sizing and hourly caps.</p>}
      {service.id === "disk" && values.sku.startsWith("P") && <p className={styles.note}>Premium SSD includes standard operations. On-demand bursting and shared disk mounts are excluded.</p>}
      {values.plan && <p className={styles.note}>Your purchase option goes into the calculator guide. The comparison models all five options separately.</p>}
      <div className={styles.formActions}>
        <button type="button" className="btn" onClick={onCancel}>Cancel</button>
        <button className="btn primary" type="submit"><Icon name={editing ? "check" : "plus"} />{editing ? "Save changes" : "Add to estimate"}</button>
      </div>
    </form>
  );
}
