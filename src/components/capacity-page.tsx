"use client";

import { PLAN_LABEL, PLAN_SHORT, commitmentPlan, fitsTerm, type PlanOption } from "@/lib/commitment-plan";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { zonesIn } from "@/lib/reference-core";
import { liveReference, useReference } from "@/lib/reference-client";

const liveRegions = () => liveReference().regions;
const regionZones = (regionId: string) => zonesIn(liveReference(), regionId);
import {
  ACTION_LABEL,
  CAPACITY_STATUS_LABEL,
  COMMITMENT_LABEL,
  COMMITMENTS,
  ENVIRONMENT_LABEL,
  ENVIRONMENTS,
  availableActions,
  priceOptions,
  type CapacityAction,
  type CapacityCommitment,
  type CapacityEnvironment,
  type CapacityRates,
  type CapacityStatus,
  type PriceOption,
  type RegisterRow,
} from "@/lib/capacity-core";
import { useDisplayFormat } from "@/lib/display-client";
import { getVmSpec } from "@/lib/vm/specs";
import { VmSkuSelect } from "./vm-sku-select";
import { Pager, SortTh, useTable, type Sorters } from "./data-table";
import { api } from "./api";
import { Dialog, Field } from "./ui";
import { CostField, CostHelpToggle } from "./cost-field";

type Person = { id: string; name: string } | null;
type CapacityRequest = {
  id: string;
  title: string;
  sku: string;
  region: string;
  quantity: number;
  family: string;
  vcpusPerUnit: number;
  totalVcpus: number;
  environment: CapacityEnvironment;
  workload: string;
  supportTicket: string;
  placement: "regional" | "zonal";
  zone: number | null;
  justification: string;
  neededBy: string | null;
  termMonths: number;
  commitment: CapacityCommitment;
  currency: string;
  rates: CapacityRates | null;
  monthlyEstimate: number | null;
  pricedAt: string | null;
  status: CapacityStatus;
  requestedBy: Person;
  decidedBy: Person;
  decisionNote: string;
  fulfilmentRef: string;
  createdAt: string;
  updatedAt: string;
};
type CapacityEvent = { id: string; action: string; fromStatus: string | null; toStatus: string; note: string; actor: string; createdAt: string };
type Quota = { region: string; family: string; vcpuLimit: number };
type Overview = { requests: CapacityRequest[]; register: RegisterRow[]; quotas: Quota[]; canApprove: boolean; userId: string };
type Estimate = { rates: CapacityRates; family: string; options: PriceOption[] };

type Draft = {
  title: string;
  sku: string;
  region: string;
  quantity: number;
  environment: CapacityEnvironment;
  workload: string;
  supportTicket: string;
  placement: "regional" | "zonal";
  zone: number | null;
  justification: string;
  neededBy: string;
  termMonths: number;
  commitment: CapacityCommitment;
};

const EMPTY: Draft = {
  title: "",
  sku: "Standard_D4s_v5",
  region: "eastus",
  quantity: 4,
  environment: "production",
  workload: "",
  supportTicket: "",
  placement: "regional",
  zone: null,
  justification: "",
  neededBy: "",
  termMonths: 12,
  commitment: "capacity-reservation",
};

const STATUS_TONE: Record<CapacityStatus, string> = { draft: "quiet", submitted: "warn", approved: "", rejected: "bad", fulfilled: "good", cancelled: "quiet" };
const FILTERS: { id: "open" | "all" | CapacityStatus; label: string }[] = [
  { id: "open", label: "Open" },
  { id: "submitted", label: "Awaiting approval" },
  { id: "approved", label: "Approved" },
  { id: "fulfilled", label: "Fulfilled" },
  { id: "all", label: "All" },
];
const OPEN: CapacityStatus[] = ["draft", "submitted", "approved"];

const regionName = (id: string) => liveRegions().find((region) => region.id === id)?.name ?? id;
const shortSku = (sku: string) => sku.replace(/^Standard_/, "");

const REQUEST_SORTERS: Sorters<CapacityRequest> = {
  title: (request) => request.title,
  sku: (request) => `${request.sku} ${request.region}`,
  quantity: (request) => request.quantity,
  vcpus: (request) => request.totalVcpus,
  commitment: (request) => COMMITMENT_LABEL[request.commitment],
  monthly: (request) => request.monthlyEstimate,
  neededBy: (request) => request.neededBy,
  status: (request) => request.status,
};

const REGISTER_SORTERS: Sorters<RegisterRow> = {
  region: (row) => regionName(row.region),
  family: (row) => row.family,
  skus: (row) => row.skus.join(", "),
  committed: (row) => row.committedVcpus,
  pending: (row) => row.pendingVcpus,
  limit: (row) => row.limit,
  headroom: (row) => row.headroom,
  monthly: (row) => row.monthly,
};

const OPTION_SORTERS: Sorters<PriceOption> = {
  label: (option) => COMMITMENTS.indexOf(option.commitment),
  monthly: (option) => option.monthly,
  term: (option) => option.termTotal,
  savings: (option) => option.savingsPct,
};

function StatusPill({ status }: { status: CapacityStatus }) {
  return <span className={`pill ${STATUS_TONE[status]}`}>{CAPACITY_STATUS_LABEL[status]}</span>;
}

export function CapacityPage() {
  const { money, date } = useDisplayFormat();
  useReference();
  const [data, setData] = useState<Overview | null>(null);
  const [tab, setTab] = useState<"requests" | "register" | "plan">("requests");
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["id"]>("open");
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const params = useSearchParams();
  // The catalog links here with ?new=1&sku=…&region=… to start a request for that size.
  const [prefill, setPrefill] = useState<Draft>(EMPTY);
  useEffect(() => {
    if (params.get("new") !== "1") return;
    const sku = params.get("sku") ?? "";
    const region = params.get("region") ?? "";
    setPrefill({
      ...EMPTY,
      sku: /^Standard_[A-Za-z0-9_-]{2,60}$/.test(sku) ? sku : EMPTY.sku,
      region: liveRegions().some((item) => item.id === region) ? region : EMPTY.region,
    });
    setEditing("new");
  }, [params]);

  const reload = useCallback(async () => {
    setData(await api<Overview>("/api/capacity"));
  }, []);

  useEffect(() => {
    void reload().catch((reason: Error) => setError(reason.message));
  }, [reload]);

  const requests = useMemo(() => data?.requests ?? [], [data]);
  const visible = useMemo(() => requests.filter((request) => (filter === "all" ? true : filter === "open" ? OPEN.includes(request.status) : request.status === filter)), [requests, filter]);
  const requestTable = useTable(visible, REQUEST_SORTERS, { resetKey: filter });
  const totals = useMemo(() => {
    const committed = requests.filter((request) => request.status === "approved" || request.status === "fulfilled");
    return {
      awaiting: requests.filter((request) => request.status === "submitted").length,
      committedVcpus: committed.reduce((sum, request) => sum + request.totalVcpus, 0),
      monthly: committed.reduce((sum, request) => sum + (request.monthlyEstimate ?? 0), 0),
      overQuota: (data?.register ?? []).filter((row) => row.overQuota).length,
    };
  }, [requests, data]);

  const editingRequest = editing && editing !== "new" ? requests.find((request) => request.id === editing) : undefined;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <div className="kicker">Workspace</div>
          <h1>Capacity</h1>
          <p>Ask for VM capacity against a specific size and region, see what it costs under each way of buying it, and route it for approval. Approved asks roll up into one capacity register for the organization, checked against the vCPU quota you hold in each region.</p>
        </div>
        <div className="btn-row">
          <button className="btn primary" type="button" onClick={() => { setPrefill(EMPTY); setEditing("new"); setNotice(""); setError(""); }}>New capacity request</button>
        </div>
      </header>
      {error ? <p className="warn" role="alert">{error}</p> : null}
      {notice ? <p className="good" role="status">{notice}</p> : null}

      <div className="kpi-grid capacity-kpis">
        <div className="card kpi"><span>Awaiting approval</span><b>{totals.awaiting}</b></div>
        <div className="card kpi"><span>Committed vCPUs</span><b>{totals.committedVcpus.toLocaleString("en-US")}</b></div>
        <div className="card kpi"><span>Committed run rate</span><b>{money(totals.monthly, "USD")}<small>/mo</small></b></div>
        <div className="card kpi"><span>Families over quota</span><b>{totals.overQuota}</b></div>
      </div>

      {editing ? (
        <RequestForm
          key={`${editing}|${prefill.sku}|${prefill.region}`}
          initial={editingRequest ? draftOf(editingRequest) : prefill}
          requestId={editingRequest?.id}
          onCancel={() => setEditing(null)}
          onSaved={async (message) => {
            setEditing(null);
            setNotice(message);
            await reload();
          }}
        />
      ) : null}

      <div className="segmented capacity-tabs" role="tablist" aria-label="Capacity views">
        <button type="button" role="tab" aria-selected={tab === "requests"} className={tab === "requests" ? "on" : ""} onClick={() => setTab("requests")}>Requests</button>
        <button type="button" role="tab" aria-selected={tab === "register"} className={tab === "register" ? "on" : ""} onClick={() => setTab("register")}>Capacity register</button>
        <button type="button" role="tab" aria-selected={tab === "plan"} className={tab === "plan" ? "on" : ""} onClick={() => setTab("plan")}>Commitment plan</button>
      </div>

      {!data ? <p className="muted">Loading capacity…</p> : tab === "requests" ? (
        <>
          <div className="sheet-filters">
            <div className="segmented" role="group" aria-label="Filter by status">
              {FILTERS.map((item) => (
                <button key={item.id} type="button" className={filter === item.id ? "on" : ""} aria-pressed={filter === item.id} onClick={() => setFilter(item.id)}>{item.label}</button>
              ))}
            </div>
            <span className="muted">{visible.length} {visible.length === 1 ? "request" : "requests"}</span>
          </div>
          {requests.length === 0 ? (
            <div className="card pad empty-state">
              <h2>No capacity requests yet</h2>
              <p className="muted">Raise one when a workload needs VMs of a specific size in a region: a GPU cluster, a launch, or DR failover capacity. It is priced as you fill it in.</p>
              <button className="btn primary" type="button" onClick={() => setEditing("new")}>New capacity request</button>
            </div>
          ) : visible.length === 0 ? <p className="muted">No requests in this view.</p> : (
            <div className="table-wrap">
              <table className="sheet-table">
                <thead>
                  <tr>
                    <SortTh table={requestTable} sortKey="title">Request</SortTh>
                    <SortTh table={requestTable} sortKey="sku">SKU and region</SortTh>
                    <SortTh table={requestTable} sortKey="quantity" numeric className="right">VMs</SortTh>
                    <SortTh table={requestTable} sortKey="vcpus" numeric className="right">vCPUs</SortTh>
                    <SortTh table={requestTable} sortKey="commitment">Purchase option</SortTh>
                    <SortTh table={requestTable} sortKey="monthly" numeric className="right">Monthly</SortTh>
                    <SortTh table={requestTable} sortKey="neededBy">Needed by</SortTh>
                    <SortTh table={requestTable} sortKey="status">Status</SortTh>
                  </tr>
                </thead>
                <tbody>
                  {requestTable.rows.map((request) => (
                    <tr key={request.id}>
                      <td>
                        <button className="text-btn" type="button" onClick={() => setOpenId(request.id)}><b>{request.title}</b></button>
                        <div className="muted">{ENVIRONMENT_LABEL[request.environment]} · {request.requestedBy?.name ?? "Removed user"}</div>
                      </td>
                      <td>{shortSku(request.sku)}<div className="muted">{regionName(request.region)}</div></td>
                      <td className="right num">{request.quantity}</td>
                      <td className="right num">{request.totalVcpus.toLocaleString("en-US")}</td>
                      <td>{COMMITMENT_LABEL[request.commitment]}</td>
                      <td className="right num">{money(request.monthlyEstimate, "USD")}</td>
                      <td>{request.neededBy ? date(request.neededBy) : "—"}</td>
                      <td><StatusPill status={request.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <Pager table={requestTable} label="requests" csv={{ filename: "capacity-requests", columns: { title: "Request", sku: "SKU and region", quantity: "Quantity", vcpus: "vCPUs", commitment: "Commitment", monthly: "Monthly estimate", neededBy: "Needed by", status: "Status" } }} />
            </div>
          )}
        </>
      ) : tab === "plan" ? (
        <CommitmentPlanPanel requests={data.requests} />
      ) : (
        <Register register={data.register} canApprove={data.canApprove} onChanged={reload} onError={setError} />
      )}

      <RequestDialog
        id={openId}
        userId={data?.userId ?? ""}
        canApprove={data?.canApprove ?? false}
        onClose={() => setOpenId(null)}
        onEdit={(id) => { setOpenId(null); setEditing(id); }}
        onChanged={async (message) => { setNotice(message); await reload(); }}
      />
    </div>
  );
}

function draftOf(request: CapacityRequest): Draft {
  return {
    title: request.title,
    sku: request.sku,
    region: request.region,
    quantity: request.quantity,
    environment: request.environment,
    workload: request.workload,
    supportTicket: request.supportTicket ?? "",
    placement: request.placement ?? "regional",
    zone: request.zone ?? null,
    justification: request.justification,
    neededBy: request.neededBy ?? "",
    termMonths: request.termMonths,
    commitment: request.commitment,
  };
}

function RequestForm({ initial, requestId, onCancel, onSaved }: { initial: Draft; requestId?: string; onCancel: () => void; onSaved: (message: string) => Promise<void> }) {
  useReference();
  const [draft, setDraft] = useState<Draft>(initial);
  const [estimate, setEstimate] = useState<Estimate | null>(null);
  const [estimateError, setEstimateError] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((current) => ({ ...current, [key]: value }));
  const spec = useMemo(() => {
    const found = getVmSpec(draft.sku);
    return found.vcpus > 0 ? found : undefined;
  }, [draft.sku]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setEstimateError("");
      const query = new URLSearchParams({ sku: draft.sku, region: draft.region, quantity: String(draft.quantity), termMonths: String(draft.termMonths) });
      api<Estimate>(`/api/capacity/estimate?${query}`, { signal: controller.signal })
        .then(setEstimate)
        .catch((reason: Error) => {
          if (controller.signal.aborted) return;
          setEstimate(null);
          setEstimateError(reason.message);
        });
    }, 350);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [draft.sku, draft.region, draft.quantity, draft.termMonths]);

  async function save(submit: boolean) {
    setBusy(true);
    setError("");
    try {
      if (requestId) {
        await api(`/api/capacity/requests/${requestId}`, { method: "PATCH", body: JSON.stringify(draft) });
        if (submit) await api(`/api/capacity/requests/${requestId}/transition`, { method: "POST", body: JSON.stringify({ action: "submit" }) });
      } else {
        await api("/api/capacity/requests", { method: "POST", body: JSON.stringify({ ...draft, submit }) });
      }
      await onSaved(submit ? `${draft.title} was submitted for approval.` : `${draft.title} was saved as a draft.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save the request.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form data-cost-section className="card pad capacity-form" onSubmit={(event) => { event.preventDefault(); void save(true); }}>
      <h2>{requestId ? "Edit capacity request" : "New capacity request"}</h2>
      <CostHelpToggle />
      {error ? <p className="warn" role="alert">{error}</p> : null}
      <fieldset>
        <legend>What you need</legend>
        <div className="customer-grid">
          <CostField label="Title" help="Use a short name approvers will recognize."
            example="Checkout capacity for holiday traffic">
            <input className="text-input" required minLength={3} maxLength={140} value={draft.title} placeholder="e.g. Fraud model training cluster" onChange={(event) => set("title", event.target.value)} />
          </CostField>
          <CostField label="Workload" help="Application or service that will run on the VMs."
            example="Online checkout API">
            <input className="text-input" maxLength={140} value={draft.workload} onChange={(event) => set("workload", event.target.value)} />
          </CostField>
          <CostField label="VM size" help="Choose the CPU and memory configuration for one VM. Search by size or processor count."
            example="Filter by D4s or 8 vCPU.">
            <VmSkuSelect value={draft.sku} onChange={(sku) => set("sku", sku)} />
          </CostField>
          <div style={{ minWidth: 0 }}>
            <CostField label="Region" help="Azure location for the capacity and its VM family quota."
              example="East US for resources deployed there.">
              <select className="text-input" value={draft.region} onChange={(event) => {
                const next = event.target.value;
                const zonal = regionHasZones(next);
                setDraft((current) => ({ ...current, region: next, ...(zonal ? {} : { placement: "regional" as const, zone: null }) }));
              }}>
                {liveRegions().map((region) => <option key={region.id} value={region.id}>{region.name}{regionHasZones(region.id) ? " · zones" : ""}</option>)}
              </select>
            </CostField>
            <ZoneNote region={draft.region} />
          </div>
          <CostField label="Placement" help="Regional allows any placement in the region. Zonal pins this request to one zone."
            example="Choose Zonal for hosts that must share a specific zone.">
            <select className="text-input" value={draft.placement} onChange={(event) => setDraft((current) => ({ ...current, placement: event.target.value as Draft["placement"], zone: event.target.value === "zonal" ? current.zone ?? 1 : null }))}>
              <option value="regional">Regional</option>
              {regionHasZones(draft.region) ? <option value="zonal">Zonal</option> : null}
            </select>
          </CostField>
          {draft.placement === "zonal" && regionHasZones(draft.region) ? (
            <div style={{ minWidth: 0 }}>
              <CostField label="Availability zone" help="Choose a logical zone. Verify the physical mapping in the target subscription."
                example="Choose Zone 2 to match an existing zonal deployment.">
                <select className="text-input" value={draft.zone ?? 1} onChange={(event) => set("zone", Number(event.target.value))}>
                  {regionZones(draft.region).zones.map((zone) => {
                    const physical = regionZones(draft.region).physical[String(zone)];
                    return <option key={zone} value={zone}>Zone {zone}{physical ? ` → ${physical}` : ""}</option>;
                  })}
                </select>
              </CostField>
              <ZoneMapNote region={draft.region} zone={draft.zone ?? 1} />
            </div>
          ) : null}
          <CostField label="Support ticket" help="If a support request is open, copy its Azure case number."
            example="2412180010001234">
            <input className="text-input" maxLength={60} value={draft.supportTicket} placeholder="e.g. 2412180010001234" onChange={(event) => set("supportTicket", event.target.value)} />
          </CostField>
          <CostField label="Number of VMs" help="Count machines of this size in this location, including standby machines."
            example="3 application servers and 1 spare require 4 VMs."
            presets={[1, 2, 3, 4, 5, 8, 10, 16, 20, 32, 50, 100, 250, 500, 1000]} onPick={value => set("quantity", Number(value))}>
            <input className="text-input" type="number" min={1} max={10000} required value={draft.quantity} onChange={(event) => set("quantity", Math.max(1, Math.floor(Number(event.target.value) || 1)))} />
          </CostField>
          <CostField label="vCPUs required" help="The VM family quota must cover this calculated total."
            example={spec ? `${draft.quantity} × ${spec.vcpus} vCPUs = ${(draft.quantity * spec.vcpus).toLocaleString("en-US")} vCPUs.` : "4 VMs × 8 vCPUs require 32 vCPUs."}>
            <input className="text-input" readOnly value={spec ? (draft.quantity * spec.vcpus).toLocaleString("en-US") : "—"} />
          </CostField>
          <CostField label="Environment" help="Identify what the machines will be used for."
            example="Choose Disaster recovery for standby servers.">
            <select className="text-input" value={draft.environment} onChange={(event) => set("environment", event.target.value as CapacityEnvironment)}>
              {ENVIRONMENTS.map((value) => <option key={value} value={value}>{ENVIRONMENT_LABEL[value]}</option>)}
            </select>
          </CostField>
          <CostField label="Needed by" help="Date the capacity should be ready for use."
            example="For a June 15 launch, allow testing time by requesting June 1.">
            <input className="text-input" type="date" value={draft.neededBy} onChange={(event) => set("neededBy", event.target.value)} />
          </CostField>
          <CostField label="Term in months" help="Planning window used for the totals below. A commitment can extend beyond that window."
            example="A 6-month pilot at USD 200 per month totals USD 1,200."
            presets={[1, 3, 6, 12, 18, 24, 36, 48, 60].map(value => ({ value, label: value + (value === 1 ? " month" : " months") }))} onPick={value => set("termMonths", Number(value))}>
            <input className="text-input" type="number" min={1} max={60} value={draft.termMonths} onChange={(event) => set("termMonths", Math.min(60, Math.max(1, Math.floor(Number(event.target.value) || 1))))} />
          </CostField>
        </div>
        <CostField label="Business justification" help="Explain the demand, timing and effect of a shortfall."
          example="Eight extra hosts are needed to keep order processing within target during the holiday peak.">
          <textarea className="text-input" rows={3} maxLength={4000} value={draft.justification} onChange={(event) => set("justification", event.target.value)} />
        </CostField>
      </fieldset>

      <fieldset>
        <legend>How to buy it</legend>
        <p className="muted">
          {spec ? `${draft.quantity} × ${shortSku(draft.sku)} is ${(draft.quantity * spec.vcpus).toLocaleString("en-US")} vCPUs` : shortSku(draft.sku)}
          {estimate ? ` in the ${estimate.family} quota family` : ""} in {regionName(draft.region)}. Choose the purchase option to request. Rates assume Linux and 730 hours per month in USD.
        </p>
        <p className="field-note">For example, a 3-month pilot totals three monthly amounts. A one-year commitment still lasts 12 months.</p>
        {estimateError ? <p className="warn" role="alert">{estimateError}</p> : null}
        <PriceTable options={estimate?.options ?? null} selected={draft.commitment} onSelect={(value) => set("commitment", value)} termMonths={draft.termMonths} />
      </fieldset>

      <div className="btn-row">
        <button className="btn primary" type="submit" disabled={busy}>{busy ? "Saving…" : "Submit for approval"}</button>
        <button className="btn" type="button" disabled={busy} onClick={() => { const form = document.querySelector<HTMLFormElement>(".capacity-form"); if (form?.reportValidity()) void save(false); }}>Save draft</button>
        <button className="btn quiet" type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

function PriceTable({ options, selected, onSelect, termMonths }: { options: PriceOption[] | null; selected: CapacityCommitment; onSelect?: (value: CapacityCommitment) => void; termMonths: number }) {
  const { money } = useDisplayFormat();
  const priced = useMemo(() => (options ?? []).filter((option) => COMMITMENTS.includes(option.commitment)), [options]);
  const optionTable = useTable(priced, OPTION_SORTERS, { initial: { key: "label", dir: "asc" } });
  if (!options) return <p className="muted">Pricing the request…</p>;
  return (
    <div className="table-wrap">
      <table className="sheet-table capacity-options">
        <thead>
          <tr>
            {onSelect ? <th><span className="sr-only">Choose</span></th> : null}
            <SortTh table={optionTable} sortKey="label">Purchase option</SortTh>
            <SortTh table={optionTable} sortKey="monthly" numeric className="right">Monthly</SortTh>
            <SortTh table={optionTable} sortKey="term" numeric className="right">{termMonths}-month total</SortTh>
            <SortTh table={optionTable} sortKey="savings" numeric className="right">Saving vs PAYG</SortTh>
          </tr>
        </thead>
        <tbody>
          {optionTable.rows.map((option) => {
            const commitment = option.commitment;
            const id = `capacity-option-${commitment}`;
            return (
              <tr key={commitment} className={selected === commitment ? "is-selected" : ""}>
                {onSelect ? (
                  <td><input id={id} aria-describedby={id + "-help"} type="radio" name="capacity-commitment" checked={selected === commitment} disabled={option.monthly == null} onChange={() => onSelect(commitment)} /></td>
                ) : null}
                <td>
                  <label htmlFor={onSelect ? id : undefined}><b>{option.label}</b></label>
                  <div id={onSelect ? id + "-help" : undefined} className="muted">{option.monthly == null ? "Not sold for this size and region." : option.note}</div>
                </td>
                <td className="right num">{money(option.monthly, "USD")}</td>
                <td className="right num">{money(option.termTotal, "USD")}</td>
                <td className="right num">{option.savingsPct ? `${Math.round(option.savingsPct * 100)}%` : "—"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function RequestDialog({ id, userId, canApprove, onClose, onEdit, onChanged }: {
  id: string | null;
  userId: string;
  canApprove: boolean;
  onClose: () => void;
  onEdit: (id: string) => void;
  onChanged: (message: string) => Promise<void>;
}) {
  const { money, date, dateTime } = useDisplayFormat();
  const [detail, setDetail] = useState<{ request: CapacityRequest; events: CapacityEvent[] } | null>(null);
  const [note, setNote] = useState("");
  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [warning, setWarning] = useState("");

  const load = useCallback(async (requestId: string) => {
    setDetail(await api<{ request: CapacityRequest; events: CapacityEvent[] }>(`/api/capacity/requests/${requestId}`));
  }, []);

  useEffect(() => {
    setDetail(null);
    setNote("");
    setReference("");
    setError("");
    setWarning("");
    if (id) void load(id).catch((reason: Error) => setError(reason.message));
  }, [id, load]);

  const request = detail?.request;
  const actions = request ? availableActions(request.status, { isRequester: request.requestedBy?.id === userId, canApprove }) : [];
  const options = useMemo(() => {
    if (!request?.rates) return null;
    return priceOptions(request.rates, request.quantity, request.termMonths);
  }, [request]);

  async function act(action: CapacityAction) {
    if (!request) return;
    setBusy(true);
    setError("");
    try {
      const result = await api<{ request: CapacityRequest; warning: string }>(`/api/capacity/requests/${request.id}/transition`, {
        method: "POST",
        body: JSON.stringify({ action, note, reference }),
      });
      setNote("");
      setReference("");
      setWarning(result.warning);
      await load(request.id);
      await onChanged(`${request.title}: ${CAPACITY_STATUS_LABEL[result.request.status].toLowerCase()}.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not update the request.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title={request?.title ?? "Capacity request"} open={Boolean(id)} onClose={onClose}>
      <div className="dialog-body capacity-detail">
        {error ? <p className="warn" role="alert">{error}</p> : null}
        {warning ? <p className="warn" role="status">{warning}</p> : null}
        {!request ? <p className="muted">Loading…</p> : (
          <>
            <p><StatusPill status={request.status} /> <span className="muted">Raised by {request.requestedBy?.name ?? "a removed user"} · {dateTime(request.createdAt)}</span></p>
            <dl className="capacity-facts">
              <div><dt>Ask</dt><dd>{request.quantity} × {shortSku(request.sku)} in {regionName(request.region)}</dd></div>
              <div><dt>vCPUs</dt><dd>{request.totalVcpus.toLocaleString("en-US")} in {request.family}</dd></div>
              <div><dt>Environment</dt><dd>{ENVIRONMENT_LABEL[request.environment]}{request.workload ? ` · ${request.workload}` : ""}</dd></div>
              <div><dt>Region</dt><dd>{zoneText(request.region)}</dd></div>
              <div><dt>Placement</dt><dd>{request.placement === "zonal" && request.zone ? `Zonal · zone ${request.zone}` : "Regional"}</dd></div>
              {request.supportTicket ? <div><dt>Support ticket</dt><dd>{request.supportTicket}</dd></div> : null}
              <div><dt>Needed by</dt><dd>{request.neededBy ? date(request.neededBy) : "Not set"}</dd></div>
              <div><dt>Chosen option</dt><dd>{COMMITMENT_LABEL[request.commitment]}</dd></div>
              <div><dt>Monthly estimate</dt><dd>{money(request.monthlyEstimate, "USD")}{request.pricedAt ? <span className="muted"> · priced {dateTime(request.pricedAt)}</span> : null}</dd></div>
              {request.decidedBy ? <div><dt>Decision</dt><dd>{request.decidedBy.name}{request.decisionNote ? `: ${request.decisionNote}` : ""}</dd></div> : null}
              {request.fulfilmentRef ? <div><dt>Fulfilment</dt><dd>{request.fulfilmentRef}</dd></div> : null}
            </dl>
            {request.justification ? <p className="capacity-justification">{request.justification}</p> : null}
            <h3>Purchase options</h3>
            {options ? <PriceTable options={options} selected={request.commitment} termMonths={request.termMonths} /> : <p className="muted">No price was found when this was saved.</p>}

            {actions.length ? (
              <div className="capacity-actions">
                {actions.includes("reject") || actions.includes("approve") ? (
                  <Field label="Decision note" hint="Required to reject. Shown to the requester."><textarea className="text-input" rows={2} maxLength={2000} value={note} onChange={(event) => setNote(event.target.value)} /></Field>
                ) : null}
                {actions.includes("fulfil") ? (
                  <Field label="Fulfilment reference" hint="The capacity reservation group, reservation order or change ticket."><input className="text-input" maxLength={200} value={reference} onChange={(event) => setReference(event.target.value)} /></Field>
                ) : null}
                <div className="btn-row">
                  {request.status === "draft" ? <button className="btn" type="button" onClick={() => onEdit(request.id)}>Edit</button> : null}
                  {actions.map((action) => (
                    <button
                      key={action}
                      type="button"
                      disabled={busy}
                      className={`btn ${action === "approve" || action === "fulfil" || action === "submit" ? "primary" : action === "reject" ? "danger" : action === "cancel" ? "quiet" : ""}`}
                      onClick={() => void act(action)}
                    >{ACTION_LABEL[action]}</button>
                  ))}
                </div>
              </div>
            ) : null}

            <h3>History</h3>
            <ol className="capacity-timeline">
              {detail.events.map((event) => (
                <li key={event.id}>
                  <b>{event.actor}</b> {eventText(event)} <span className="muted">{dateTime(event.createdAt)}</span>
                  {event.note ? <div className="muted">{event.note}</div> : null}
                </li>
              ))}
            </ol>
          </>
        )}
      </div>
    </Dialog>
  );
}

function eventText(event: CapacityEvent): string {
  if (event.action === "created") return "created the request";
  if (event.action === "edited") return "edited the draft";
  const to = CAPACITY_STATUS_LABEL[event.toStatus as CapacityStatus]?.toLowerCase() ?? event.toStatus;
  return event.action === "reopen" ? "reopened it as a draft" : `moved it to ${to}`;
}

function Register({ register, canApprove, onChanged, onError }: { register: RegisterRow[]; canApprove: boolean; onChanged: () => Promise<void>; onError: (message: string) => void }) {
  const { money } = useDisplayFormat();
  const [region, setRegion] = useState("eastus");
  const [family, setFamily] = useState("");
  const [limit, setLimit] = useState("");
  const [busy, setBusy] = useState(false);
  const registerTable = useTable(register, REGISTER_SORTERS);
  const families = [...new Set(register.filter(row => row.region === region).map(row => row.family))].sort();

  async function saveQuota(input: { region: string; family: string; vcpuLimit: number | null }) {
    setBusy(true);
    onError("");
    try {
      await api("/api/capacity/quotas", { method: "POST", body: JSON.stringify(input) });
      await onChanged();
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : "Could not save the quota.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="capacity-register">
      <p className="muted">Every approved and fulfilled request, by region and quota family, against the vCPU quota recorded for the organization. Pending asks are shown separately so approvers can see what is coming.</p>
      {register.length === 0 ? <p className="muted">Nothing is committed yet. Approved requests and recorded quotas appear here.</p> : (
        <div className="table-wrap">
          <table className="sheet-table">
            <thead>
              <tr>
                <SortTh table={registerTable} sortKey="region">Region</SortTh>
                <SortTh table={registerTable} sortKey="family">Quota family</SortTh>
                <SortTh table={registerTable} sortKey="skus">Sizes</SortTh>
                <SortTh table={registerTable} sortKey="committed" numeric className="right">Committed vCPUs</SortTh>
                <SortTh table={registerTable} sortKey="pending" numeric className="right">Pending vCPUs</SortTh>
                <SortTh table={registerTable} sortKey="limit" numeric className="right">vCPU quota</SortTh>
                <SortTh table={registerTable} sortKey="headroom" numeric className="right">Headroom</SortTh>
                <SortTh table={registerTable} sortKey="monthly" numeric className="right">Run rate</SortTh>
                {canApprove ? <th><span className="sr-only">Actions</span></th> : null}
              </tr>
            </thead>
            <tbody>
              {registerTable.rows.map((row) => (
                <tr key={`${row.region}|${row.family}`}>
                  <td>{regionName(row.region)}</td>
                  <td>{row.family}</td>
                  <td>{row.skus.map(shortSku).join(", ") || "—"}</td>
                  <td className="right num">{row.committedVcpus.toLocaleString("en-US")}</td>
                  <td className="right num">{row.pendingVcpus.toLocaleString("en-US")}</td>
                  <td className="right num">{row.limit == null ? <span className="muted">Not recorded</span> : row.limit.toLocaleString("en-US")}</td>
                  <td className="right num">{row.headroom == null ? "—" : row.headroom.toLocaleString("en-US")} {row.overQuota ? <span className="pill warn">Over quota</span> : null}</td>
                  <td className="right num">{money(row.monthly, "USD")}</td>
                  {canApprove ? (
                    <td>
                      <button className="text-btn" type="button" onClick={() => { setRegion(row.region); setFamily(row.family); setLimit(row.limit == null ? "" : String(row.limit)); }}>Set quota</button>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
          <Pager table={registerTable} label="rows" csv={{ filename: "capacity-register", columns: { region: "Region", family: "Family", skus: "SKUs", committed: "Committed vCPUs", pending: "Pending vCPUs", limit: "Quota limit", headroom: "Headroom", monthly: "Monthly" } }} />
        </div>
      )}
      {canApprove ? (
        <form className="card pad capacity-quota" onSubmit={(event) => { event.preventDefault(); void saveQuota({ region, family, vcpuLimit: limit === "" ? null : Number(limit) }); }}>
          <h2>Record a vCPU quota</h2>
          <p className="muted">Copy the limit from the subscription’s Usage + quotas page. Leave the limit empty to remove it.</p>
          <div className="customer-grid terms">
            <CostField label="Region" help="Azure location for the capacity and its VM family quota."
              example="East US for resources deployed there.">
              <select className="text-input" value={region} onChange={(event) => setRegion(event.target.value)}>
                {liveRegions().map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </CostField>
            <CostField label="Quota family" help="Select a family recorded in this region or enter the exact family for a new quota."
              example="D4s_v5 and D8s_v5 belong to Ds_v5."
              presets={families} alwaysInput onPick={setFamily}>
              <input className="text-input" required value={family} onChange={(event) => setFamily(event.target.value)} />
            </CostField>
            <CostField label="vCPU limit" help="Enter the actual subscription limit in vCPUs, including capacity already in use."
              example="If 48 of 100 vCPUs are used, enter 100.">
              <input className="text-input" type="number" min={0} value={limit} onChange={(event) => setLimit(event.target.value)} />
            </CostField>
          </div>
          <div className="btn-row"><button className="btn primary" type="submit" disabled={busy}>{busy ? "Saving…" : "Save quota"}</button></div>
        </form>
      ) : null}
    </section>
  );
}

function zoneText(regionId: string): string {
  const region = liveRegions().find((item) => item.id === regionId);
  if (!region) return regionId;
  return regionHasZones(regionId) ? `${region.name} has availability zones` : `${region.name} has no availability zones`;
}

/** Whether the chosen region has availability zones, and what that means for the ask. */
function ZoneNote({ region }: { region: string }) {
  const found = liveRegions().find((item) => item.id === region);
  if (!found) return null;
  return regionHasZones(region) ? (
    <p className="field-note"><span className="pill good">Availability zones</span> Spread the VMs across zones, and reserve capacity per zone if you use capacity reservations.</p>
  ) : (
    <p className="field-note"><span className="pill quiet">No availability zones</span> Use availability sets for resilience, or pick a zonal region.</p>
  );
}

function regionHasZones(regionId: string): boolean {
  return regionZones(regionId).zones.length > 0;
}

/** Logical zone numbers map to different physical datacenters in each subscription. */
function ZoneMapNote({ region, zone }: { region: string; zone: number }) {
  const { date } = useDisplayFormat();
  const physical = regionZones(region).physical[String(zone)];
  if (physical) {
    return (
      <p className="field-note">
        Logical zone {zone} in {regionName(region)} is physical zone <b>{physical}</b> in the subscription Meridian reads zones from
        {liveReference().syncedAt.zones ? ` (pulled ${date(liveReference().syncedAt.zones.ranAt)})` : ""}. Other subscriptions can map zone {zone} to a different datacenter.
      </p>
    );
  }
  return (
    <p className="field-note">
      Logical zone {zone} in {regionName(region)}. To see the physical zone (datacenter) it maps to in your subscription, run{" "}
      <code>az rest --method get --url /subscriptions/&lt;id&gt;/locations?api-version=2022-12-01</code> and read <code>availabilityZoneMappings</code> for {region}.
    </p>
  );
}

/** Across approved and fulfilled capacity: the cheapest way to buy each size, and what it saves. */
function CommitmentPlanPanel({ requests }: { requests: CapacityRequest[] }) {
  const { money: formatMoney } = useDisplayFormat();
  const held = requests.filter((request) => request.status === "approved" || request.status === "fulfilled");
  const plan = commitmentPlan(held.map((request) => ({ sku: request.sku, region: request.region, quantity: request.quantity, termMonths: request.termMonths, rates: request.rates })));
  const currency = held[0]?.currency ?? "USD";
  const money = (value: number | undefined) => formatMoney(value, currency);
  if (!plan.rows.length) {
    return <section className="card pad"><h2>Commitment plan</h2><p className="muted">Approve capacity requests to see which sizes are worth a reservation or savings plan.</p></section>;
  }
  const saving = plan.payg - plan.planned;
  return (
    <section className="card pad stack commitment-plan">
      <div>
        <h2>Commitment plan</h2>
        <p className="muted">Approved and fulfilled capacity, grouped by size and region, Linux list prices. Each row picks the cheapest option that fits how long the capacity is needed: 1-year options from 12 months, 3-year from 36. Reservations hold one size in one region; savings plans move across sizes and regions but do not reserve VMs.</p>
      </div>
      <div className="kpi-grid">
        <div className="card kpi"><span>Pay as you go</span><b>{money(plan.payg)}<small>/ month</small></b></div>
        <div className="card kpi"><span>With this plan</span><b>{money(plan.planned)}<small>/ month</small></b></div>
        <div className="card kpi"><span>Saving</span><b>{money(saving)}<small>/ month</small></b></div>
        <div className="card kpi"><span>Saving a year</span><b>{money(saving * 12)}</b></div>
      </div>
      <div className="plan-scroll">
        <table className="data">
          <thead>
            <tr>
              <th>Size and region</th>
              <th className="num">VMs</th>
              <th className="num">Needed</th>
              {PLAN_OPTIONS.map((option) => <th key={option} className="num" title={PLAN_LABEL[option]}>{PLAN_SHORT[option]}</th>)}
              <th>Buy</th>
              <th className="num">Saving</th>
              <th className="num">Break-even</th>
            </tr>
          </thead>
          <tbody>
            {plan.rows.map((row) => (
              <tr key={`${row.sku}|${row.region}`}>
                <td>{row.sku.replace(/^Standard_/, "")}<div className="muted">{regionName(row.region)}</div></td>
                <td className="num">{row.quantity}</td>
                <td className="num">{row.termMonths} mo</td>
                {PLAN_OPTIONS.map((option) => <td key={option} className={`num${option === row.best ? " plan-best" : fitsTerm(option, row.termMonths) ? "" : " plan-na"}`} title={fitsTerm(option, row.termMonths) ? undefined : "Longer than this capacity is needed"}>{money(row.monthly[option])}</td>)}
                <td><span className="plan-pick">{PLAN_LABEL[row.best]}</span></td>
                <td className="num">{money(row.saving)}<div className="muted">{Math.round(row.savingPct * 100)}%</div></td>
                <td className="num">{row.breakEvenMonths != null ? `${row.breakEvenMonths} months` : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small">Break-even is how many months of pay-as-you-go spend equal the reservation&apos;s full term; keep the VMs at least that long. Greyed prices are for terms longer than the capacity is needed. Agreement discounts are not included.</p>
    </section>
  );
}

const PLAN_OPTIONS: PlanOption[] = ["payg", "sp-1", "ri-1", "sp-3", "ri-3"];
