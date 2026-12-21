"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { REGIONS } from "@/lib/azure/regions";
import { AGREEMENT_LABEL, type Agreement, type Customer } from "@/lib/customer-terms";
import { CURRENCIES, SUPPORT_LABEL, type SupportPlan } from "@/lib/pricing/types";
import { Pager, SortTh, useTable, type Sorters } from "./data-table";
import { api } from "./api";
import { useConfirm } from "./confirm-dialog";
import { CostField, CostHelpToggle } from "./cost-field";
import { useOrgTerms } from "@/lib/session-client";

type Draft = {
  name: string;
  legalName: string;
  agreement: Agreement;
  discountPct: number;
  currency: string;
  region: string;
  supportPlan: SupportPlan;
  devTestEligible: boolean;
  contactName: string;
  contactEmail: string;
  billingAddress: string;
  notes: string;
};

const EMPTY: Draft = {
  name: "",
  legalName: "",
  agreement: "ea",
  discountPct: 0,
  currency: "USD",
  region: "eastus",
  supportPlan: "basic",
  devTestEligible: false,
  contactName: "",
  contactEmail: "",
  billingAddress: "",
  notes: "",
};

const AGREEMENT_SHORT: Record<Agreement, string> = { payg: "PAYG", ea: "EA", mca: "MCA", csp: "CSP" };

function regionLabel(id: string): string {
  return REGIONS.find((region) => region.id === id)?.name ?? id;
}

const CUSTOMER_SORTERS: Sorters<Customer> = {
  name: (customer) => customer.name,
  agreement: (customer) => AGREEMENT_SHORT[customer.agreement],
  discount: (customer) => customer.discountPct,
  support: (customer) => customer.supportPlan,
  defaults: (customer) => `${customer.currency} ${regionLabel(customer.region)}`,
  devTest: (customer) => customer.devTestEligible,
  contact: (customer) => customer.contactName || customer.contactEmail,
  sheets: (customer) => customer.sheetCount,
};

export function CustomersPage() {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [query, setQuery] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const { confirm, dialog } = useConfirm();
  const terms = useOrgTerms();
  const one = terms.recordLower;

  async function reload() {
    const data = await api<{ customers: Customer[]; canManage: boolean }>("/api/customers");
    setCustomers(data.customers);
    setCanManage(data.canManage);
    setLoaded(true);
  }

  useEffect(() => {
    void reload().catch((reason: Error) => setError(reason.message));
  }, []);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return customers.filter((customer) =>
      (showArchived || customer.status === "active") &&
      (!q || [customer.name, customer.legalName, customer.contactName, customer.contactEmail].some((value) => value.toLowerCase().includes(q))),
    );
  }, [customers, query, showArchived]);
  const customerTable = useTable(visible, CUSTOMER_SORTERS, { initial: { key: "name", dir: "asc" }, resetKey: `${query}|${showArchived}` });
  const archivedCount = customers.filter((customer) => customer.status === "archived").length;

  function startNew() {
    setDraft(EMPTY);
    setEditing("new");
    setError("");
    setNotice("");
  }

  function startEdit(customer: Customer) {
    const { id: _id, status: _status, sheetCount: _count, updatedAt: _updated, ...rest } = customer;
    void _id; void _status; void _count; void _updated;
    setDraft(rest);
    setEditing(customer.id);
    setError("");
    setNotice("");
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (editing === "new") {
        await api("/api/customers", { method: "POST", body: JSON.stringify(draft) });
        setNotice(`${draft.name} was added. Pick it in the ${terms.record} field of any what-if sheet.`);
      } else if (editing) {
        const result = await api<{ sheetsUpdated: number }>(`/api/customers/${encodeURIComponent(editing)}`, { method: "PATCH", body: JSON.stringify(draft) });
        setNotice(result.sheetsUpdated ? `${draft.name} was saved and ${result.sheetsUpdated} linked ${result.sheetsUpdated === 1 ? "sheet was" : "sheets were"} updated with the new terms.` : `${draft.name} was saved.`);
      }
      setEditing(null);
      await reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save the customer.");
    } finally {
      setBusy(false);
    }
  }

  async function setStatus(customer: Customer, status: "active" | "archived") {
    setError("");
    try {
      await api(`/api/customers/${encodeURIComponent(customer.id)}`, { method: "PATCH", body: JSON.stringify({ status }) });
      setNotice(status === "archived" ? `${customer.name} was archived. Its sheets keep their terms; it is no longer offered for new sheets.` : `${customer.name} was restored.`);
      await reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not change the customer.");
    }
  }

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((current) => ({ ...current, [key]: value }));
  const editingCustomer = editing && editing !== "new" ? customers.find((customer) => customer.id === editing) : undefined;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <div className="kicker">Estimates</div>
          <h1>{terms.records}</h1>
          <p>
            {terms.kind === "partner"
              ? "You price Azure for these customers. Each keeps its agreement, discount, currency and region once; its what-if sheets and calculator estimates take those terms, and the Sheets column opens them."
              : `You are the customer, and Azure cost is split by ${terms.recordLower}. Each ${terms.recordLower} keeps its own agreement terms, currency and region; sheets and imports tagged with it use them.`}
            {" "}{canManage ? <>Partner or customer is set on the <Link href="/organization">Organization</Link> page.</> : "An administrator sets whether this organization is a partner or the customer."}
          </p>
        </div>
        {canManage ? <div className="btn-row"><button className="btn primary" type="button" onClick={startNew}>New {one}</button></div> : null}
      </header>
      {dialog}
      {error ? <p className="warn" role="alert">{error}</p> : null}
      {notice ? <p className="good" role="status">{notice}</p> : null}

      {editing ? (
        <form data-cost-section className="card pad customer-form" onSubmit={(event) => void save(event)}>
          <h2>{editing === "new" ? `New ${one}` : `Edit ${editingCustomer?.name ?? one}`}</h2>
          <CostHelpToggle />
          {editingCustomer && editingCustomer.sheetCount > 0 ? (
            <p className="muted">Changes to the agreement, discount, support plan or Dev/Test eligibility apply to its {editingCustomer.sheetCount} linked {editingCustomer.sheetCount === 1 ? "sheet" : "sheets"} when you save.</p>
          ) : null}
          <fieldset>
            <legend>{terms.record}</legend>
            <div className="customer-grid">
              <CostField label="Name" help="Short name shown when linking an estimate."
                example="Northwind">
                <input className="text-input" required minLength={2} maxLength={140} value={draft.name} onChange={(event) => set("name", event.target.value)} />
              </CostField>
              <CostField label="Legal entity" help="Company name printed on quotes. Leave blank to use the short name."
                example="Northwind Canada Ltd.">
                <input className="text-input" maxLength={200} value={draft.legalName} onChange={(event) => set("legalName", event.target.value)} />
              </CostField>
              <CostField label="Contact name" help="Person who reviews estimates."
                example="Jordan Lee">
                <input className="text-input" maxLength={140} value={draft.contactName} onChange={(event) => set("contactName", event.target.value)} />
              </CostField>
              <CostField label="Contact email" help="Address for quote correspondence."
                example="jordan@example.com">
                <input className="text-input" type="email" maxLength={254} value={draft.contactEmail} onChange={(event) => set("contactEmail", event.target.value)} />
              </CostField>
              <CostField label="Billing address" help="Postal address to use on quotes."
                example="100 Example St, Toronto, ON">
                <textarea className="text-input" rows={3} maxLength={500} value={draft.billingAddress} onChange={(event) => set("billingAddress", event.target.value)} />
              </CostField>
              <CostField label="Notes" help="Record assumptions or dates for your team."
                example="Confirm the discount at renewal in June.">
                <textarea className="text-input" rows={3} maxLength={2000} value={draft.notes} onChange={(event) => set("notes", event.target.value)} />
              </CostField>
            </div>
          </fieldset>
          <fieldset>
            <legend>Commercial terms</legend>
            <div className="customer-grid terms">
              <CostField label="Agreement" help="Select the purchasing agreement that applies to this estimate."
                example="Choose Enterprise Agreement for an EA purchase.">
                <select className="text-input" value={draft.agreement} onChange={(event) => set("agreement", event.target.value as Agreement)}>
                  {Object.entries(AGREEMENT_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </CostField>
              <CostField label="Agreement discount %" help="Apply only a confirmed discount on eligible usage and commitments. Support is excluded. Pay as you go uses 0%."
                example="10% reduces 1,000 in eligible charges to 900."
                presets={[0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50].map(value => ({ value, label: value + "%" }))} onPick={value => set("discountPct", Number(value))}>
                <input className="text-input" type="number" min={0} max={50} step={0.01} disabled={draft.agreement === "payg"} value={draft.agreement === "payg" ? 0 : draft.discountPct} onChange={(event) => set("discountPct", Number(event.target.value))} />
              </CostField>
              <CostField label="Support plan" help="Monthly support allowance on linked sheets."
                example="Choose Basic if there is no separate support fee.">
                <select className="text-input" value={draft.supportPlan} onChange={(event) => set("supportPlan", event.target.value as SupportPlan)}>
                  {Object.entries(SUPPORT_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </CostField>
              <CostField label="Default currency" help="Starting currency when a sheet is first linked. Individual sheets can override this."
                example="CAD for a quote in Canadian dollars.">
                <select className="text-input" value={draft.currency} onChange={(event) => set("currency", event.target.value)}>
                  {CURRENCIES.map((code) => <option key={code}>{code}</option>)}
                </select>
              </CostField>
              <CostField label="Default region" help="Starting Azure location for new estimates when this account is selected."
                example="Canada Central for a deployment in that region.">
                <select className="text-input" value={draft.region} onChange={(event) => set("region", event.target.value)}>
                  {REGIONS.map((region) => <option key={region.id} value={region.id}>{region.name}</option>)}
                </select>
              </CostField>
              <CostField className="customer-devtest" label="Eligible for Dev/Test pricing"
                help="Enable only when the account qualifies. Each linked sheet still needs to opt in."
                example="An eligible development subscription can use this option for its test environment.">
                <input type="checkbox" checked={draft.devTestEligible} onChange={(event) => set("devTestEligible", event.target.checked)} />
              </CostField>
            </div>
          </fieldset>
          <div className="btn-row">
            <button className="btn primary" type="submit" disabled={busy}>{busy ? "Saving…" : editing === "new" ? `Add ${one}` : `Save ${one}`}</button>
            <button className="btn quiet" type="button" onClick={() => setEditing(null)}>Cancel</button>
          </div>
        </form>
      ) : null}

      <div className="sheet-filters">
        <input className="text-input" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search name or contact" aria-label={`Search ${terms.recordsLower}`} />
        {archivedCount ? (
          <label className="check-line"><input type="checkbox" checked={showArchived} onChange={(event) => setShowArchived(event.target.checked)} /> Show {archivedCount} archived</label>
        ) : null}
        <span className="muted">{visible.length} {visible.length === 1 ? one : terms.recordsLower}</span>
      </div>

      {!loaded ? <p className="muted">Loading customers…</p> : customers.length === 0 ? (editing ? null : 
        <div className="card pad empty-state">
          <h2>No {terms.recordsLower} yet</h2>
          <p className="muted">{canManage ? `Add your first ${one} with its agreement discount and support plan. Sheets then pick it from a list instead of typing the name.` : `An administrator has not added any ${terms.recordsLower} yet. Ask one to add yours so sheets can use its agreement terms.`}</p>
          {canManage ? <button className="btn primary" type="button" onClick={startNew}>New {one}</button> : null}
        </div>
      ) : visible.length === 0 ? <p className="muted">Nothing matches that search.</p> : (
        <div className="table-wrap">
          <table className="sheet-table">
            <thead>
              <tr>
                <SortTh table={customerTable} sortKey="name">{terms.record}</SortTh>
                <SortTh table={customerTable} sortKey="agreement">Agreement</SortTh>
                <SortTh table={customerTable} sortKey="discount" numeric className="right">Discount</SortTh>
                <SortTh table={customerTable} sortKey="support">Support</SortTh>
                <SortTh table={customerTable} sortKey="defaults">Defaults</SortTh>
                <SortTh table={customerTable} sortKey="devTest">Dev/Test</SortTh>
                <SortTh table={customerTable} sortKey="contact">Contact</SortTh>
                <SortTh table={customerTable} sortKey="sheets" numeric className="right">Sheets</SortTh>
                {canManage ? <th>Actions</th> : null}
              </tr>
            </thead>
            <tbody>
              {customerTable.rows.map((customer) => (
                <tr key={customer.id} className={customer.status === "archived" ? "is-archived" : ""}>
                  <td>
                    <Link href={`/overview?customer=${encodeURIComponent(customer.id)}`}><b>{customer.name}</b></Link>
                    {customer.status === "archived" ? <> <span className="pill">Archived</span></> : null}
                    {customer.legalName && customer.legalName !== customer.name ? <div className="muted">{customer.legalName}</div> : null}
                  </td>
                  <td>{AGREEMENT_SHORT[customer.agreement]}</td>
                  <td className="right num">{customer.discountPct ? `${customer.discountPct}%` : "—"}</td>
                  <td>{SUPPORT_LABEL[customer.supportPlan]}</td>
                  <td>{customer.currency} · {regionLabel(customer.region)}</td>
                  <td>{customer.devTestEligible ? "Eligible" : "No"}</td>
                  <td>
                    <div>{customer.contactName || "—"}</div>
                    {customer.contactEmail ? <div className="muted">{customer.contactEmail}</div> : null}
                  </td>
                  <td className="right num">{customer.sheetCount ? <Link href={`/overview?customer=${encodeURIComponent(customer.id)}`}>{customer.sheetCount}</Link> : 0}</td>
                  {canManage ? (
                    <td>
                      <div className="sheet-actions">
                        <button className="btn quiet" type="button" onClick={() => startEdit(customer)}>Edit</button>
                        {customer.status === "active" ? (
                          <button className="text-btn" type="button" onClick={() => void setStatus(customer, "archived")}>Archive</button>
                        ) : (
                          <button className="text-btn" type="button" onClick={() => void setStatus(customer, "active")}>Restore</button>
                        )}
                        {customer.sheetCount === 0 ? (
                          <button
                            className="text-btn danger"
                            type="button"
                            onClick={() => confirm({
                              title: `Delete ${one}`,
                              item: customer.name,
                              detail: `No sheets use this ${one}. Its details are removed. This cannot be undone.`,
                              onConfirm: async () => {
                                await api(`/api/customers/${encodeURIComponent(customer.id)}`, { method: "DELETE" });
                                setNotice(`${customer.name} was deleted.`);
                                await reload();
                              },
                            })}
                          >Delete</button>
                        ) : null}
                      </div>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
          <Pager table={customerTable} label="customers" csv={{ filename: "customers", columns: { name: "Customer", agreement: "Agreement", discount: "Discount %", support: "Support plan", defaults: "Currency and region", devTest: "Dev/Test eligible", contact: "Contact", sheets: "Sheets" } }} />
        </div>
      )}
    </div>
  );
}
