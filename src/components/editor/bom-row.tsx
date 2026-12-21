import Link from "next/link";
import { useState } from "react";
import { lineSupportsModel } from "@/lib/pricing/engine";
import { ENVIRONMENTS, ENVIRONMENT_LABEL, MODEL_SHORT, type BomLine, type Environment, type PricingModel } from "@/lib/pricing/types";
import { useDisplayFormat } from "@/lib/display-client";
import { fieldRules, type NumberField } from "@/lib/pricing/line-input";
import { logicalQuantity } from "@/lib/pricing/workload";
import { regionLabel, REGIONS } from "@/lib/azure/regions";
import type { WorkDraft } from "@/lib/azure/resolve";
import { CAPACITY_GUIDE_URL, capacityTips, costSteps } from "@/lib/vm-capacity";
import { environmentOf, isHourly } from "@/lib/finops/plan";
import { Money, Percent, Tip } from "../ui";
import { CostField, CostHelpToggle } from "../cost-field";
import { billing, commitment, lineGuide, recovery, volumes } from "./field-guide";
import { MODELS } from "./pricing-models";

/** Reservation terms a pay-as-you-go line could move to, for the "Reservation available" hint. */
function reservable(line: BomLine, sheetHybridBenefit: boolean): string {
  if (line.model !== "payg") return "";
  const terms = (["ri-1m", "ri-1", "ri-3"] as const).filter((model) => lineSupportsModel(line, model, sheetHybridBenefit));
  return terms.map((model) => MODEL_SHORT[model]).join(", ");
}

export function BomRow({
  sheetId,
  index,
  line,
  cost,
  currency,
  sheetTerms,
  expanded,
  readOnly,
  draggable,
  onOpen,
  onChange,
  onDuplicate,
  onDelete,
  onDrop,
  onRequote,
  invalid,
  onNumber,
}: {
  invalid?: Partial<Record<NumberField, string>>;
  onNumber: (field: NumberField, value: string) => void;
  sheetId: string;
  index: number;
  line: BomLine;
  cost: { upfront: number; monthly: number; annual: number; savingsPct: number | null; unpriced: boolean; missingCompute?: boolean };
  currency: string;
  sheetTerms: { eaDiscountPct: number; devTest: boolean; hybridBenefit: boolean };
  expanded: boolean;
  readOnly: boolean;
  draggable: boolean;
  onOpen: () => void;
  onChange: (patch: Partial<BomLine>) => void;
  onRequote: (patch: WorkDraft) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onDrop: (from: number) => void;
}) {
  const terms = reservable(line, sheetTerms.hybridBenefit);
  const numberInput = (field: NumberField) => {
    const rules = fieldRules(line, field);
    const value = field === "quantity" ? logicalQuantity(line) : line.hoursPerMonth;
    const error = invalid?.[field] !== undefined;
    const id = `line-${line.id}-${field}`;
    return <div style={{ minWidth: 0 }}>
      <CostField compact alwaysInput label={rules.label} {...lineGuide(line, field === "hoursPerMonth")} onPick={raw => onNumber(field, raw)}>
        <input id={id} className="text-input" type="number" required disabled={readOnly}
          step={rules.integer ? 1 : "any"} min={0} max={rules.max}
          value={invalid?.[field] ?? value} aria-invalid={error} aria-describedby={error ? id + "-error" : undefined}
          onChange={event => onNumber(field, event.target.value)} />
      </CostField>
      {error && <span className="warn small" id={id + "-error"}>{rules.error}</span>}
      {!error && line.kind === "vm" && field === "quantity" && value === 0 &&
        <span className="small muted">Zero VMs. Separate disks and traffic can still incur charges.</span>}
    </div>;
  };
  return (
    <article
      className="bom-row"
      draggable={draggable}
      onDragStart={(event) => event.dataTransfer.setData("text/plain", String(index))}
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => onDrop(Number(event.dataTransfer.getData("text/plain")))}
      data-line={line.id}
      data-cost-section=""
    >
      <button type="button" className="handle" aria-label="Drag to reorder" disabled={!draggable}>⋮⋮</button>
      <div>
        <header>
          <input className="role" aria-label={`Role for ${line.serviceName} · ${line.id.slice(0, 8)}`} disabled={readOnly} value={line.role} onChange={(event) => onChange({ role: event.target.value })} />
          <span className="pill">{line.serviceFamily}</span>
          {line.priceSource === "unpriced" || cost.unpriced ? <span className="pill warn">{cost.missingCompute ? "VM compute rate unavailable" : "Price unavailable"}</span> : null}
          {line.priceSource === "reference" ? <span className="pill warn">Reference rate</span> : null}
          {line.priceSource === "stale" ? <span className="pill warn" title="Azure prices could not be refreshed. Verify this rate before sharing.">Stale rate</span> : null}
          {terms ? <span className="pill" title={`Reservations published for this meter: ${terms}. Change the commitment under Edit.`}>Reservation available</span> : null}
        </header>
        <p className="spec">
          {line.spec} <Tip label={line.spec} />
        </p>
        <div className="row-actions">
          <button type="button" onClick={onOpen}>{expanded ? "Close" : "Edit"}</button>
          {line.sku ? <Link href={`/vm/${encodeURIComponent(line.sku)}`}>{line.sku}</Link> : null}
          <button type="button" disabled={readOnly} onClick={onDuplicate}>Duplicate</button>
          <button type="button" disabled={readOnly} onClick={onDelete}>Delete</button>
        </div>
        {expanded && <CostHelpToggle />}
        {expanded ? (
          <div className="expand">
            {(isHourly(line) || line.prices.standard?.unit === "day") && numberInput("hoursPerMonth")}
            {numberInput("quantity")}
            <CostField compact label="Commitment" {...commitment}>
              <select className="text-input" disabled={readOnly} value={line.model} onChange={(event) => onChange({ model: event.target.value as PricingModel })}>
                {MODELS.filter((model) => model === "payg" || model === line.model || lineSupportsModel(line, model, sheetTerms.hybridBenefit)).map((model) => <option key={model} value={model}>{MODEL_SHORT[model]}</option>)}
              </select>
            </CostField>
            {line.model.startsWith("ri-") && <CostField compact label="Reservation billing" {...billing}>
              <select className="text-input" disabled={readOnly} value={line.riBilling} onChange={event => onChange({ riBilling: event.target.value === "upfront" ? "upfront" : "monthly" })}>
                <option value="monthly">Monthly</option>
                <option value="upfront">Upfront</option>
              </select>
            </CostField>}
            {line.kind === "vm" ? <SiteRecoveryFields line={line} readOnly={readOnly} onRequote={onRequote} /> : null}
            {line.kind === "vm" ? <VmGuide line={line} sheetTerms={sheetTerms} currency={currency} /> : null}
            <CostField compact label="Group tag" help="Use the same name to group costs and schedule a migration wave." example="Group the API and database as Checkout."><input className="text-input" disabled={readOnly} value={line.group} onChange={(event) => onChange({ group: event.target.value })} /></CostField>
            <CostField compact label="Environment" help="Used for schedules, Dev/Test suggestions and cost allocation. Leave on Auto to infer it from the workload name and group." example="Mark a staging API as Non-production.">
              <select className="text-input" disabled={readOnly} value={line.environment ?? ""} onChange={(event) => onChange({ environment: (event.target.value || undefined) as Environment | undefined })}>
                <option value="">{guessLabel(line)}</option>
                {ENVIRONMENTS.map((env) => <option key={env} value={env}>{ENVIRONMENT_LABEL[env]}</option>)}
              </select>
            </CostField>
            <CostField compact label="Cost centre" help="Use the costCenter tag from your billing records." example="Enter CC-420 for the operations budget."><input className="text-input" disabled={readOnly} value={line.costCenter ?? ""} maxLength={80} onChange={(event) => onChange({ costCenter: event.target.value })} /></CostField>
            <CostField compact label="Owner" help="Who is responsible for this cost?" example="Enter Platform team for shared services."><input className="text-input" disabled={readOnly} value={line.owner ?? ""} maxLength={120} onChange={(event) => onChange({ owner: event.target.value })} /></CostField>
            {line.kind === "aks" ? <TeamSplitField line={line} readOnly={readOnly} onChange={(teamSplit) => onChange({ teamSplit })} /> : null}
            {line.prices?.ahb || line.components.some(part => part.followParent && part.prices.ahb) ? (
              <CostField compact label="Hybrid Benefit" help="Override the sheet default for eligible licences only." example="Use Off when Azure should include the Windows licence.">
                <select className="text-input" disabled={readOnly} value={line.hybridBenefit == null ? "" : line.hybridBenefit ? "on" : "off"} onChange={(event) => onChange({ hybridBenefit: event.target.value === "" ? null : event.target.value === "on" })}>
                  <option value="">Sheet default</option>
                  <option value="on">On</option>
                  <option value="off">Off</option>
                </select>
              </CostField>
            ) : null}
            <CostField compact label="Notes" help="Record the assumptions behind this charge." example="Record “Load test uses four VMs in June.”"><textarea className="text-input" disabled={readOnly} value={line.notes} onChange={(event) => onChange({ notes: event.target.value })} /></CostField>
            <p className="muted">{regionLabel(line.region)} · {line.pricedCurrency} · {line.priceSource}</p>
            <p className="muted line-feedback">
              Missing an option, or does a price look wrong?{" "}
              <Link href={`/feedback?${new URLSearchParams({ category: "wrong-price", sheet: sheetId, page: `/s/${sheetId}`, service: line.serviceName, sku: line.sku ?? "", region: line.region, summary: `${line.role || line.serviceName}: ` }).toString()}`}>Tell us</Link>
            </p>
          </div>
        ) : null}
        {line.components.length ? (
          <ul className="muted" style={{ margin: "6px 0 0", paddingLeft: 18 }}>
            {line.components.map((component) => <li key={component.id}>{component.label}: {component.spec}</li>)}
          </ul>
        ) : null}
      </div>
      <Figure label="Upfront" value={cost.unpriced ? null : cost.upfront} currency={currency} />
      <Figure label="Monthly" value={cost.unpriced ? null : cost.monthly} currency={currency} extra={cost.savingsPct} />
      <Figure label="Annual" value={cost.unpriced ? null : cost.annual} currency={currency} />
    </article>
  );
}

function Figure({ label, value, currency, extra }: { label: string; value: number | null; currency: string; extra?: number | null }) {
  return (
    <div className="figure">
      <span>{label}</span>
      <b>{value == null ? "—" : <Money value={value} currency={currency} />}</b>
      {extra != null && extra > 0.004 ? <span className="good"><Percent value={extra} /></span> : null}
      {extra != null && extra < -0.004 ? <span className="warn"><Percent value={-extra} /> above PAYG</span> : null}
    </div>
  );
}

function guessLabel(line: BomLine): string {
  const guess = environmentOf({ ...line, environment: undefined });
  return guess.environment ? `Auto: ${ENVIRONMENT_LABEL[guess.environment]}` : "Not set";
}

/** AKS: split the cluster's cost across teams or namespaces, one "name percent" per line. */
function TeamSplitField({ line, readOnly, onChange }: { line: BomLine; readOnly: boolean; onChange: (split: { team: string; pct: number }[] | undefined) => void }) {
  const toText = (split?: { team: string; pct: number }[]) => (split ?? []).map((part) => `${part.team} ${part.pct}`).join("\n");
  const [text, setText] = useState(toText(line.teamSplit));
  const parsed = text.split("\n").map((row) => row.trim().match(/^(.+?)[\s:=,]+(\d+(?:\.\d+)?)\s*%?$/)).filter((match): match is RegExpMatchArray => Boolean(match)).map((match) => ({ team: match[1].trim(), pct: Number(match[2]) }));
  const total = parsed.reduce((sum, part) => sum + part.pct, 0);
  return (
    <>
      <CostField compact label="Split by team or namespace" help="Enter one team and percentage per line. The owner receives the unassigned share." example="Use “payments 40” for a 40% share.">
        <textarea className="text-input" rows={3} disabled={readOnly} value={text} placeholder={"payments 40\nsearch 35"} onChange={(event) => setText(event.target.value)} onBlur={() => onChange(parsed.length ? parsed : undefined)} />
      </CostField>
      {total > 100 ? <p className="warn small span-all">Shares add up to {total}%; only the first 100% is used.</p> : parsed.length ? <p className="muted small span-all">{total}% split{total < 100 ? `, ${100 - total}% to the owner` : ""}.</p> : null}
    </>
  );
}

/** Azure Site Recovery on a VM line: pick a target region and the data that changes each month. */
function SiteRecoveryFields({ line, readOnly, onRequote }: { line: BomLine; readOnly: boolean; onRequote: (patch: WorkDraft) => void }) {
  const current = (line.draft?.siteRecovery ?? null) as { targetRegion?: string; changeGb?: number } | null;
  const target = current?.targetRegion ?? "";
  const [changeGb, setChangeGb] = useState(String(current?.changeGb ?? 50));
  function priceChanges(raw: string) {
    const value = Number(raw);
    if (!raw.trim() || !Number.isFinite(value) || value < 0) {
      setChangeGb(String(current?.changeGb ?? 50));
      return;
    }
    setChangeGb(raw);
    if (value !== (current?.changeGb ?? 50)) onRequote({ siteRecovery: { targetRegion: target, changeGb: value } });
  }
  return (
    <>
      <CostField compact label="Site Recovery" {...recovery}>
        <select className="text-input" disabled={readOnly} value={target} onChange={(event) => onRequote({ siteRecovery: event.target.value ? { targetRegion: event.target.value, changeGb: Number(changeGb) || 0 } : null })}>
          <option value="">Off</option>
          {REGIONS.filter((region) => region.id !== line.region && region.id !== "global").map((region) => <option key={region.id} value={region.id}>{region.name}</option>)}
        </select>
      </CostField>
      {target ? (
        <CostField compact label="Changed data per VM (GB / month)" help="Monthly disk changes replicated from one VM."
          example="2 GB of writes a day for 30 days = 60 GB." presets={[...volumes, 60].sort((a,b) => a-b)} onPick={priceChanges}>
          <input className="text-input" type="number" min={0} step="any" disabled={readOnly} value={changeGb}
            onChange={event => setChangeGb(event.target.value)} onBlur={event => priceChanges(event.target.value)} />
        </CostField>
      ) : null}
    </>
  );
}

/** For a VM line: how its cost is reached, and how to design for capacity (Microsoft Well-Architected). */
function VmGuide({ line, sheetTerms, currency }: { line: BomLine; sheetTerms: { eaDiscountPct: number; devTest: boolean; hybridBenefit: boolean }; currency: string }) {
  const { rate } = useDisplayFormat();
  const steps = costSteps(line, sheetTerms, (value) => rate(value, currency, value > 0 && value < 1 ? 4 : 2));
  const tips = capacityTips(line);
  return (
    <div className="vm-guide span-all">
      <details>
        <summary>How this cost is arrived at</summary>
        <ol>{steps.map((step) => <li key={step}>{step}</li>)}</ol>
      </details>
      <details>
        <summary>Design for capacity ({tips.length} checks)</summary>
        <ul>
          {tips.map((tip) => (
            <li key={tip.title}><b>{tip.title}.</b> {tip.detail}{tip.href ? <> <a href={tip.href} target="_blank" rel="noopener noreferrer">Learn more</a></> : null}</li>
          ))}
        </ul>
        <p className="muted">From Microsoft&apos;s <a href={CAPACITY_GUIDE_URL} target="_blank" rel="noopener noreferrer">How to design for capacity resilience</a>. Need the cores? <Link href="/capacity">Request capacity</Link>.</p>
      </details>
    </div>
  );
}
