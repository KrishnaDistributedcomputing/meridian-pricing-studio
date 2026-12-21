"use client";

import { useDisplayFormat } from "@/lib/display-client";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  MAX_CHANGE_AMOUNT, MAX_CHANGES, MAX_DEFERRALS, MAX_SCHEDULE_DAYS, validateChange,
  type ChangeRegister as Register, type ProjectChange,
} from "@/lib/calculator/changes";
import { api } from "../api";
import { CostField, CostHelpToggle } from "../cost-field";
import { Icon } from "./icons";
import s from "./change-register.module.css";

export type ChangeProposal = {
  name: string;
  currency: string;
  monthly: number | null;
  upfront: number;
  source: string;
  outcome: string;
  impact: string;
};

type Props = { proposal?: ChangeProposal; initialSheetId?: string };
type Sheet = { id: string; name: string; currency: string; clientName: string };
type Costs = { monthly: number; upfront: number };
const endpoint = "/api/calculator/changes";
const statusLabel = { pending: "Pending", approved: "Approved", rejected: "Rejected", deferred: "Deferred" };
const questions = [
  ["outcome", "Expected outcome", "Which measurable result should the new design achieve?", "Restore checkout within 30 minutes after a zone failure."],
  ["impact", "Business impact", "Who benefits, what changes for them and what could go wrong?", "Buyers can keep ordering during maintenance. Test that pending orders survive a switchover."],
  ["benefit", "Value of acting now", "Compare the expected benefit with the extra funding or risk.", "Avoiding one hour of lost sales could offset the extra monthly cost."],
  ["workaround", "Alternatives and deferral", "What else could work? What would waiting cost?", "A manual recovery buys time but could delay orders for two hours."],
  ["stakeholders", "Stakeholder endorsements", "List affected teams, who supports the change and whose input is pending.", "Operations supports the design. Finance still needs to confirm funding."],
  ["contracts", "Contract impact", "Check commitments, renewal dates, vendor terms and exit costs.", "Confirm spare capacity against the current reservation before renewal."],
] as const;

function amount(value: number | null): value is number {
  return value !== null && Number.isFinite(value) && value >= 0 && value <= MAX_CHANGE_AMOUNT;
}

function signed(money: ReturnType<typeof useDisplayFormat>["money"], value: number, currency: string) {
  const magnitude = money(Math.abs(value), currency);
  if (magnitude === money(0, currency)) return magnitude;
  return (value > 0 ? "+" : "−") + magnitude;
}

function firstYear({ monthly, upfront }: Costs) {
  return monthly * 12 + upfront;
}

function Variance({ baseline, proposed, currency }: { baseline: Costs; proposed: Costs | null; currency: string }) {
  const { money } = useDisplayFormat();
  const rows = [
    { label: "Monthly", base: baseline.monthly, next: proposed?.monthly },
    { label: "Upfront", base: baseline.upfront, next: proposed?.upfront },
    { label: "First year", base: firstYear(baseline), next: proposed ? firstYear(proposed) : undefined },
  ];
  return <div className={s.variance} aria-live="polite">
    {rows.map(({ label, base, next }) => <div key={label}>
      <span>{label}</span>
      <strong>{next === undefined ? "—" : money(next, currency)}</strong>
      <span>Baseline {money(base, currency)}</span>
      <b data-saving={next !== undefined && next < base}>
        {next === undefined ? "Enter both costs" : `${signed(money, next - base, currency)} variance`}
      </b>
    </div>)}
  </div>;
}

function ReviewGuide() {
  return <details className={s.guide}>
    <summary>How to evaluate this change</summary>
    <p>Compare the request with your project’s approved scope, go-live date and funding limits. Check whether smaller requests together cross a review threshold.</p>
    <p>For new requirements or a critical milestone, record the sponsor’s view. Check contract terms with procurement and compare the impact of waiting with the value of acting now.</p>
    <a href="https://support.microsoft.com/en-us/project/how-to-evaluate-project-change-requests" target="_blank" rel="noopener noreferrer">Microsoft’s guide to project change requests ↗</a>
  </details>;
}

type FormProps = { register: Register; busy: boolean; error: string; submit: (event: FormEvent<HTMLFormElement>) => void };

function RequestForm({ register, busy, error, submit, cancel, proposal }: FormProps & { cancel: () => void; proposal?: ChangeProposal }) {
  // Freeze the initial source while the user edits. A background price update must not replace their assumptions.
  const [model] = useState(proposal);
  const { currency } = register;
  const matches = model?.currency === currency;
  const priced = matches && amount(model.monthly) && amount(model.upfront);
  const [scheduleDays, setScheduleDays] = useState("0");
  const { money } = useDisplayFormat();
  function costChoices(baseline: number) {
    return [
      { value: "", label: "Choose an amount" },
      ...(baseline > 0 && amount(baseline) ? [{ value: baseline, label: "Use baseline · " + money(baseline, currency) }] : []),
      { value: 0, label: "No charge" },
      ...[100, 500, 1000, 2500, 5000, 10000, 25000, 50000, 100000].map(value => ({ value, label: money(value, currency) })),
    ];
  }
  const [monthly, setMonthly] = useState(priced ? String(model.monthly) : "");
  const [upfront, setUpfront] = useState(priced ? String(model.upfront) : model ? "" : "0");
  const proposed = monthly && upfront && amount(Number(monthly)) && amount(Number(upfront))
    ? { monthly: Number(monthly), upfront: Number(upfront) } : null;
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    form.current?.scrollIntoView({ block: "start" });
    form.current?.querySelector<HTMLInputElement>("input[name=title]")?.focus({ preventScroll: true });
  }, []);

  return <form className={s.card} data-cost-section ref={form} aria-label="New change request" onSubmit={submit}>
    <fieldset className={s.form} disabled={busy}>
      <legend className="sr-only">New change request</legend>
      <div className={s.row}><h3>New change request</h3><CostHelpToggle /></div>
      <div className={s.grid}>
        <CostField label="Request title" help="Use a short action that reviewers can recognize." example="Add a second production zone."><input className="text-input" name="title" placeholder="Add a second production zone" maxLength={140} required /></CostField>
        <CostField label="Proposed model" help="Identify the design and revision you priced." example="Checkout service · two zones · v2."><input className="text-input" name="modelName" defaultValue={model?.name.slice(0, 140)} placeholder="Design or scenario name" maxLength={140} required /></CostField>
      </div>
      <CostField label="What needs to change and why?" help="Describe the issue and what the new design changes." example="The only production zone can go offline. Add a replica in a second zone.">
        <textarea className="text-input" name="reason" placeholder="Describe the current limitation, the change and the reason for it." maxLength={1000} required />
      </CostField>
      <div className={s.section}>
        <h3>Projected costs · {currency}</h3>
        <p>Enter the full cost after the change. The first year includes 12 months of recurring costs plus one upfront payment.</p>
        {model && <p className={s.callout}>{priced
          ? "The calculator filled in these amounts. Check whether commitments are amortized in the monthly figure. Remove their monthly share if you enter the full payment upfront."
          : !matches ? `The model uses ${model.currency}. Enter verified amounts in ${currency}. No exchange rate has been applied.`
            : "The model has incomplete prices. Enter verified amounts for both costs."}</p>}
      </div>
      <div className={s.grid}>
        <CostField label="Proposed monthly cost" presets={costChoices(register.monthly)} onPick={setMonthly}
          help="Enter the new recurring total including unchanged services. Presets are illustrative."
          example={`For ${money(2500, currency)} today plus ${money(500, currency)}, enter ${money(3000, currency)}.`}>
          <input name="proposedMonthly" type="number" min={0} max={MAX_CHANGE_AMOUNT} step="any" className="text-input" required
            value={monthly} onChange={(event) => setMonthly(event.target.value)} />
        </CostField>
        <CostField label="Proposed upfront cost" presets={costChoices(register.upfront)} onPick={setUpfront}
          help="Total of one-time payments outside the monthly figure."
          example={`Setup of ${money(500, currency)} plus testing of ${money(500, currency)} costs ${money(1000, currency)} once.`}>
          <input name="proposedUpfront" type="number" min={0} max={MAX_CHANGE_AMOUNT} step="any" className="text-input" required
            value={upfront} onChange={(event) => setUpfront(event.target.value)} />
        </CostField>
      </div>
      <Variance baseline={register} proposed={proposed} currency={currency} />
      <CostField label="Pricing source and assumptions (optional)" help="Record where the amounts came from and what they cover." example="December retail estimate with two hosts running 730 hours each.">
        <input className="text-input" name="source" maxLength={300} defaultValue={priced ? model.source.slice(0, 300) : ""}
          placeholder="Reference a workbook or quote and explain any adjustments." />
      </CostField>
      <div className={s.section}>
        <h3>Scope and schedule</h3>
        <p>Use positive days for a delay, negative days for an earlier finish or zero for no change.</p>
      </div>
      <div className={s.schedule}>
        <CostField label="Schedule change (days)" help="Days the planned finish moves." example="A one-week delay adds 7 days."
          presets={[-14,-7,-1,0,1,3,5,7,14,30,60,90].map(value => ({
            value, label: value === 0 ? "No change" : Math.abs(value) + (Math.abs(value) === 1 ? " day" : " days") + (value > 0 ? " later" : " earlier"),
          }))} onPick={setScheduleDays}>
          <input className="text-input" type="number" name="scheduleDays" min={-MAX_SCHEDULE_DAYS} max={MAX_SCHEDULE_DAYS} step={1}
            value={scheduleDays} onChange={event => setScheduleDays(event.target.value)} required />
        </CostField>
        <CostField label="Changes project scope" help="Check if deliverables change." example="Add failover testing to the agreed rollout.">
          <input type="checkbox" name="scopeChange" />
        </CostField>
        <CostField label="Affects the critical path" help="Check if a task can move the delivery date." example="Cutover waits for the second zone to pass testing.">
          <input type="checkbox" name="criticalPath" />
        </CostField>
      </div>
      <div className={s.grid}>
        {questions.map(([key, label, help, example]) => <CostField key={key} label={label} help={help} example={example}>
          <textarea name={key} className="text-input" maxLength={1000} required
            defaultValue={matches && (key === "outcome" || key === "impact") ? model[key].slice(0, 1000) : ""} />
        </CostField>)}
      </div>
      <p>People with access to this sheet can read the request. Submission leaves the sheet unchanged and sends no email.</p>
      {error && <p className={s.error} role="alert">{error}</p>}
      <div className={s.actions}>
        <button className="btn quiet" type="button" onClick={cancel}>Cancel</button>
        <button className="btn primary" type="submit">Submit request</button>
      </div>
    </fieldset>
  </form>;
}

function RequestDetails({ register, change, busy, error, submit }: FormProps & { change: ProjectChange }) {
  const { dateTime } = useDisplayFormat();
  const active = change.status === "pending" || change.status === "deferred";
  const stale = change.currency !== register.currency || change.baselineUpdatedAt !== register.updatedAt ||
    change.baselineMonthly !== register.monthly || change.baselineUpfront !== register.upfront;
  const schedule = change.scheduleDays === 0 ? "No change" :
    `${Math.abs(change.scheduleDays)} day${Math.abs(change.scheduleDays) === 1 ? "" : "s"} ${change.scheduleDays > 0 ? "later" : "earlier"}`;

  return <div className={s.details}>
    <p className={s.prose}>{change.reason}</p>
    <h3>{change.modelName} · {change.currency}</h3>
    <p>Compared with the sheet saved on {dateTime(change.baselineUpdatedAt)}.</p>
    <Variance currency={change.currency} baseline={{ monthly: change.baselineMonthly, upfront: change.baselineUpfront }}
      proposed={{ monthly: change.proposedMonthly, upfront: change.proposedUpfront }} />
    {change.source && <p>{change.source}</p>}
    <dl className={s.answers}>
      <div><dt>Schedule</dt><dd>{schedule}</dd></div>
      <div><dt>Scope and critical path</dt><dd>{change.scopeChange ? "Scope changes" : "Same scope"} · {change.criticalPath ? "Critical path affected" : "Critical path unchanged"}</dd></div>
      {questions.map(([key, label]) => <div key={key}><dt>{label}</dt><dd>{change[key]}</dd></div>)}
    </dl>
    {change.history.length > 0 && <div className={s.history}>
      <h3>Decision history</h3>
      {change.history.map((entry, i) => <div key={i}>
        <b>{statusLabel[entry.status]}</b> · {entry.actor} · {dateTime(entry.at)}
        <p className={s.prose}>{entry.note}</p>
      </div>)}
    </div>}
    {active && stale && <p className={s.warning}>The baseline has changed. Submit a new request against the current sheet before approval.</p>}
    {active && register.canDecide && <form aria-label="Record decision" onSubmit={submit} key={change.revision}>
      <fieldset className={s.form} disabled={busy}>
        <legend className="sr-only">Record decision</legend>
        <div className={s.section}>
          <h3>Sheet owner decision</h3>
          <p>Confirm the required project approvals first. This records your decision only. The sheet stays unchanged.</p>
        </div>
        <CostField label="Decision" help="Record the owner’s decision on this request." example="Choose Defer if a vendor quote is outstanding.">
          <select name="action" className="text-input" defaultValue="" required>
            <option value="" disabled>Choose a decision</option>
            <option value="approve" disabled={stale || register.unpricedCount > 0}>Approve</option>
            <option value="defer" disabled={change.history.length >= MAX_DEFERRALS}>Defer</option>
            <option value="reject">Reject</option>
          </select>
        </CostField>
        <CostField label="Decision reason" help="Include the decision maker, conditions and review date." example="Finance requested a revised estimate before the January review."><textarea name="note" className="text-input" required maxLength={1000}
          placeholder="Record the rationale, who authorized it and any conditions or review date." /></CostField>
        {error && <p role="alert" className={s.error}>{error}</p>}
        <div className={s.actions}><button className="btn primary" type="submit">Record decision</button></div>
      </fieldset>
    </form>}
  </div>;
}

export function ChangeRegister({ proposal, initialSheetId = "" }: Props) {
  const { money, dateTime } = useDisplayFormat();
  const [sheets, setSheets] = useState<Sheet[]>([]);
  const [sheetId, setSheetId] = useState(initialSheetId);
  const [register, setRegister] = useState<Register>();
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const busy = reading || saving;
  const [open, setOpen] = useState("");
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setLoading(true);
    setLoadError("");
    void api<{ sheets: Sheet[] }>("/api/sheets", { signal }).then((data) => {
      if (!signal.aborted) setSheets(data.sheets);
    }).catch(() => {
      if (!signal.aborted) setLoadError("Could not load your what-if sheets. Check your workspace access and try again.");
    }).finally(() => { if (!signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [refresh]);

  useEffect(() => {
    if (!sheetId) return;
    const controller = new AbortController();
    const { signal } = controller;
    setReading(true);
    void api<Register>(`${endpoint}?sheetId=${encodeURIComponent(sheetId)}`, { signal }).then((data) => {
      if (signal.aborted) return;
      setRegister(data);
      if (!data.canEdit) setOpen((current) => current === "new" ? "" : current);
    }).catch((reason: unknown) => {
      if (signal.aborted) return;
      setRegister(undefined);
      setOpen("");
      setNotice("");
      setLoadError(reason instanceof Error ? reason.message : "Could not open the selected sheet.");
    }).finally(() => { if (!signal.aborted) setReading(false); });
    return () => controller.abort();
  }, [sheetId, refresh]);

  function show(id: string) {
    setOpen(id);
    setError("");
    setNotice("");
  }

  function select(id: string) {
    show("");
    setSheetId(id);
    setRegister(undefined);
    setLoadError("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!register || busy) return;
    const data = new FormData(event.currentTarget);
    const create = open === "new";
    const change = register.changes.find((item) => item.id === open);
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const command = validateChange(create ? {
        ...Object.fromEntries(data), action: "create", sheetId, expectedUpdatedAt: register.updatedAt, currency: register.currency,
        proposedMonthly: Number(data.get("proposedMonthly")), proposedUpfront: Number(data.get("proposedUpfront")),
        scheduleDays: Number(data.get("scheduleDays")), scopeChange: data.has("scopeChange"), criticalPath: data.has("criticalPath"),
      } : { sheetId, changeId: change?.id, revision: change?.revision, action: data.get("action"), note: data.get("note") });
      const updated = await api<Register>(endpoint, { method: "POST", body: JSON.stringify(command) });
      setRegister(updated);
      if (create) setOpen("");
      setNotice(create ? "Request submitted for owner review." : "Decision recorded. The baseline is unchanged.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save. Refresh the sheet and try again.");
    } finally {
      setSaving(false);
    }
  }

  const creating = open === "new";
  const model = sheets.find((item) => item.id === sheetId);
  const props = { submit, busy, error };
  return <section className={s.register} aria-label="Change requests">
    <div className={s.card}>
      <div className={s.row}>
        <h2>Change requests</h2>
        <button className="btn quiet" type="button" disabled={loading || busy} onClick={() => {
          setRefresh((value) => value + 1);
          setError("");
          setNotice(creating ? "Check the refreshed baseline before submitting." : "");
        }}>Refresh</button>
      </div>
      <p>Choose a saved what-if sheet as your baseline. Compare costs and record decisions with the sheet owner.</p>
      {(sheets.length > 0 || sheetId) && <div className={s.target}>
        <CostField label="What-if sheet" help="Select the saved baseline whose costs you want to compare." example="Choose the approved production sheet to compare a proposed second zone.">
          <select className="text-input" value={sheetId} disabled={busy || creating} onChange={(event) => select(event.target.value)}>
            <option value="">Choose a sheet</option>
            {sheetId && !model && <option value={sheetId}>{register?.sheetName || "Selected sheet"}</option>}
            {sheets.map((sheet) => <option value={sheet.id} key={sheet.id}>
              {sheet.clientName ? sheet.clientName + " · " : ""}{sheet.name} · {sheet.currency}
            </option>)}
          </select>
        </CostField>
        {register && <Link href={`/s/${encodeURIComponent(sheetId)}`} target="_blank" rel="noopener noreferrer">Open sheet ↗</Link>}
      </div>}
      {loadError && <p className={s.error} role="alert">{loadError}</p>}
      {(loading || reading) && <p role="status">Loading…</p>}
      {!loading && !loadError && !sheets.length && !sheetId && <div className={s.empty}>
        <Icon name="sheet" size={26} />
        <div><h3>Create your first baseline</h3><p>Save a what-if sheet in Studio, then return here and refresh the list.</p></div>
        <Link className="btn primary" href="/studio" target="_blank" rel="noopener noreferrer">Open Studio ↗</Link>
      </div>}
      {register && <>
        <div className={s.baseline}>
          <div><span>Baseline · {register.currency}</span><strong>{register.sheetName}</strong></div>
          <div><span>Monthly</span><strong>{money(register.monthly, register.currency)}</strong></div>
          <div><span>Upfront</span><strong>{money(register.upfront, register.currency)}</strong></div>
          <div><span>First year</span><strong>{money(firstYear(register), register.currency)}</strong></div>
        </div>
        <p>Saved {dateTime(register.updatedAt)} · {register.canDecide ? "Sheet owner" : register.canEdit ? "Editor · Submit for owner review" : "View only"}</p>
        {register.unpricedCount > 0 && <p className={s.warning}>{register.unpricedCount} {register.unpricedCount === 1 ? "line has" : "lines have"} no price. Totals are partial. Resolve missing prices before approval.</p>}
      </>}
      <ReviewGuide />
    </div>
    {notice && <p role="status" className={s.notice}>{notice}</p>}
    {register && <>
      {creating && <RequestForm key={register.currency} {...props} proposal={proposal} register={register} cancel={() => show("")} />}
      <div className={s.row}>
        <h3>Linked requests · {register.changes.length}</h3>
        {!creating && register.canEdit && (register.changes.length < MAX_CHANGES
          ? <button className="btn primary" type="button" disabled={busy} onClick={() => show("new")}><Icon name="plus" />New change request</button>
          : <p>This sheet has reached its limit of {MAX_CHANGES} requests.</p>)}
      </div>
      {!register.changes.length && !creating && <p className={s.blank}>No requests have been recorded for this sheet.</p>}
      {register.changes.map((item) => <article className={s.record} key={item.id}>
        <h3><button type="button" onClick={() => show(open === item.id ? "" : item.id)}
          disabled={busy || creating} aria-expanded={open === item.id}>
          <span className={s.status} data-state={item.status}>{statusLabel[item.status]}</span>
          <span className={s.name}>{item.title}<small>{item.author} · {dateTime(item.createdAt)}</small></span>
          <span className={s.delta}>{signed(money, firstYear({ monthly: item.proposedMonthly, upfront: item.proposedUpfront }) -
            firstYear({ monthly: item.baselineMonthly, upfront: item.baselineUpfront }), item.currency)}<small>First-year variance · {item.currency}</small></span>
          <Icon name="arrow" />
        </button></h3>
        {open === item.id && <RequestDetails {...props} register={register} change={item} />}
      </article>)}
    </>}
  </section>;
}
