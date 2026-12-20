import Link from "next/link";
import { useState } from "react";
import { lineSupportsModel } from "@/lib/pricing/engine";
import { ENVIRONMENTS, ENVIRONMENT_LABEL, MODEL_SHORT, type BomLine, type Environment, type PricingModel } from "@/lib/pricing/types";
import { formatMoney } from "@/lib/format";
import { regionLabel, REGIONS } from "@/lib/azure/regions";
import type { WorkDraft } from "@/lib/azure/resolve";
import { CAPACITY_GUIDE_URL, capacityTips, costSteps } from "@/lib/vm-capacity";
import { environmentOf } from "@/lib/finops/plan";
import { Field, Money, Percent, Tip } from "../ui";
import { MODELS } from "./pricing-models";

/** Reservation terms a pay-as-you-go line could move to, for the "Reservation available" hint. */
function reservable(line: BomLine): string {
  if (line.model !== "payg") return "";
  const terms = (["ri-1m", "ri-1", "ri-3"] as const).filter((model) => lineSupportsModel(line, model));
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
}: {
  sheetId: string;
  index: number;
  line: BomLine;
  cost: { upfront: number; monthly: number; annual: number; savingsPct: number | null; unpriced: boolean };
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
  return (
    <article
      className="bom-row"
      draggable={draggable}
      onDragStart={(event) => event.dataTransfer.setData("text/plain", String(index))}
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => onDrop(Number(event.dataTransfer.getData("text/plain")))}
      data-line={line.id}
    >
      <button type="button" className="handle" aria-label="Drag to reorder" disabled={!draggable}>⋮⋮</button>
      <div>
        <header>
          <input className="role" disabled={readOnly} value={line.role} onChange={(event) => onChange({ role: event.target.value })} />
          <span className="pill">{line.serviceFamily}</span>
          {line.priceSource === "unpriced" || cost.unpriced ? <span className="pill warn">Price unavailable</span> : null}
          {line.priceSource === "reference" ? <span className="pill warn">Reference rate</span> : null}
          {reservable(line) ? <span className="pill" title={`Reservations published for this meter: ${reservable(line)}. Change the commitment under Edit.`}>Reservation available</span> : null}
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
        {expanded ? (
          <div className="expand">
            <Field label="Hours / month"><input className="text-input" type="number" disabled={readOnly} value={line.hoursPerMonth} onChange={(event) => onChange({ hoursPerMonth: Number(event.target.value) })} /></Field>
            <Field label="Quantity"><input className="text-input" type="number" disabled={readOnly} value={line.quantity} onChange={(event) => onChange({ quantity: Number(event.target.value) })} /></Field>
            <Field label="Commitment">
              <select className="text-input" disabled={readOnly} value={line.model} onChange={(event) => onChange({ model: event.target.value as PricingModel })}>
                {MODELS.filter((model) => model === "payg" || model === line.model || lineSupportsModel(line, model)).map((model) => <option key={model} value={model}>{MODEL_SHORT[model]}</option>)}
              </select>
            </Field>
            {line.kind === "vm" ? <SiteRecoveryFields line={line} readOnly={readOnly} onRequote={onRequote} /> : null}
            {line.kind === "vm" ? <VmGuide line={line} sheetTerms={sheetTerms} currency={currency} /> : null}
            <Field label="Group tag" hint="The workload this line belongs to. Budget & forecast plans migration waves by this tag."><input className="text-input" disabled={readOnly} value={line.group} onChange={(event) => onChange({ group: event.target.value })} /></Field>
            <Field label="Environment" hint="Drives scheduling and Dev/Test advice and the environment showback. Left blank, it is read from the group tag and name.">
              <select className="text-input" disabled={readOnly} value={line.environment ?? ""} onChange={(event) => onChange({ environment: (event.target.value || undefined) as Environment | undefined })}>
                <option value="">{guessLabel(line)}</option>
                {ENVIRONMENTS.map((env) => <option key={env} value={env}>{ENVIRONMENT_LABEL[env]}</option>)}
              </select>
            </Field>
            <Field label="Cost centre" hint="Use the value of your Azure costCenter tag so showback matches the invoice."><input className="text-input" disabled={readOnly} value={line.costCenter ?? ""} maxLength={80} onChange={(event) => onChange({ costCenter: event.target.value })} /></Field>
            <Field label="Owner" hint="The team or person accountable for this spend."><input className="text-input" disabled={readOnly} value={line.owner ?? ""} maxLength={120} onChange={(event) => onChange({ owner: event.target.value })} /></Field>
            {line.kind === "aks" ? <TeamSplitField line={line} readOnly={readOnly} onChange={(teamSplit) => onChange({ teamSplit })} /> : null}
            {line.prices?.ahb ? (
              <Field label="Hybrid Benefit" hint="Bring your own Windows Server or SQL Server licences with Software Assurance.">
                <select className="text-input" disabled={readOnly} value={line.hybridBenefit == null ? "" : line.hybridBenefit ? "on" : "off"} onChange={(event) => onChange({ hybridBenefit: event.target.value === "" ? null : event.target.value === "on" })}>
                  <option value="">Sheet default</option>
                  <option value="on">On</option>
                  <option value="off">Off</option>
                </select>
              </Field>
            ) : null}
            <Field label="Notes"><textarea className="text-input" disabled={readOnly} value={line.notes} onChange={(event) => onChange({ notes: event.target.value })} /></Field>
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
      <Field label="Split by team or namespace" hint="One team or namespace per line with its share, e.g. payments 40. Showback by Team / namespace splits this line's cost this way; anything left goes to the owner.">
        <textarea className="text-input" rows={3} disabled={readOnly} value={text} placeholder={"payments 40\nsearch 35"} onChange={(event) => setText(event.target.value)} onBlur={() => onChange(parsed.length ? parsed : undefined)} />
      </Field>
      {total > 100 ? <p className="warn small span-all">Shares add up to {total}%; only the first 100% is used.</p> : parsed.length ? <p className="muted small span-all">{total}% split{total < 100 ? `, ${100 - total}% to the owner` : ""}.</p> : null}
    </>
  );
}

/** Azure Site Recovery on a VM line: pick a target region and the data that changes each month. */
function SiteRecoveryFields({ line, readOnly, onRequote }: { line: BomLine; readOnly: boolean; onRequote: (patch: WorkDraft) => void }) {
  const current = (line.draft?.siteRecovery ?? null) as { targetRegion?: string; changeGb?: number } | null;
  const target = current?.targetRegion ?? "";
  const [changeGb, setChangeGb] = useState(String(current?.changeGb ?? 50));
  return (
    <>
      <Field label="Site Recovery" hint="Replicate these VMs to another region with Azure Site Recovery: a per-VM fee, replica disks there, and transfer of changed data. Failover compute is billed only during a failover or test.">
        <select className="text-input" disabled={readOnly} value={target} onChange={(event) => onRequote({ siteRecovery: event.target.value ? { targetRegion: event.target.value, changeGb: Number(changeGb) || 0 } : null })}>
          <option value="">Off</option>
          {REGIONS.filter((region) => region.id !== line.region).map((region) => <option key={region.id} value={region.id}>{region.name}</option>)}
        </select>
      </Field>
      {target ? (
        <Field label="Changed data per VM (GB / month)" hint="Replication sends the data that changes on each VM's disks to the target region.">
          <input className="text-input" type="number" min={0} disabled={readOnly} value={changeGb} onChange={(event) => setChangeGb(event.target.value)} onBlur={() => { if (Number(changeGb) !== current?.changeGb) onRequote({ siteRecovery: { targetRegion: target, changeGb: Number(changeGb) || 0 } }); }} />
        </Field>
      ) : null}
    </>
  );
}

/** For a VM line: how its cost is reached, and how to design for capacity (Microsoft Well-Architected). */
function VmGuide({ line, sheetTerms, currency }: { line: BomLine; sheetTerms: { eaDiscountPct: number; devTest: boolean; hybridBenefit: boolean }; currency: string }) {
  const steps = costSteps(line, sheetTerms, (value) => formatMoney(value, currency, value > 0 && value < 1 ? 4 : 2));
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
