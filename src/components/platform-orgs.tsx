"use client";

import { useDisplayFormat } from "@/lib/display-client";
import { useCallback, useEffect, useState } from "react";
import { Pager, SortTh, useTable, type Sorters } from "./data-table";
import { api } from "./api";
import { useConfirm } from "./confirm-dialog";

type PlatformOrg = {
  id: string;
  name: string;
  slug: string;
  status: "active" | "suspended";
  createdAt: string;
  members: number;
  sheets: number;
  estimates: number;
  owners: string[];
};

const ORG_SORTERS: Sorters<PlatformOrg> = {
  name: (org) => org.name,
  owners: (org) => org.owners.join(", "),
  members: (org) => org.members,
  sheets: (org) => org.sheets,
  estimates: (org) => org.estimates,
  created: (org) => org.createdAt,
  status: (org) => org.status,
};

/** Every organization on this Meridian service, for platform administrators. */
export function PlatformOrgs() {
  const { date } = useDisplayFormat();
  const { confirm, dialog } = useConfirm();
  const [orgs, setOrgs] = useState<PlatformOrg[] | null>(null);
  const orgTable = useTable(orgs ?? [], ORG_SORTERS, { initial: { key: "created", dir: "desc" } });
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async (q: string) => {
    try {
      setOrgs((await api<{ orgs: PlatformOrg[] }>(`/api/platform/orgs?q=${encodeURIComponent(q)}`)).orgs);
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load organizations.");
    }
  }, []);

  useEffect(() => {
    const handle = window.setTimeout(() => void load(query), query ? 250 : 0);
    return () => window.clearTimeout(handle);
  }, [load, query]);

  async function setStatus(org: PlatformOrg, status: PlatformOrg["status"]) {
    try {
      await api(`/api/platform/orgs/${org.id}`, { method: "PATCH", body: JSON.stringify({ status }) });
      await load(query);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "That didn't work.");
    }
  }

  return (
    <section className="card pad stack">
      {dialog}
      <div className="org-section-head">
        <h2>Organizations</h2>
        <p className="muted">Every organization on this service. Suspending one signs its members out of it until it is restored; nothing is deleted.</p>
      </div>
      <label className="field" style={{ maxWidth: 360 }}>
        <span className="field-label">Search</span>
        <input className="text-input" type="search" placeholder="Name or slug" value={query} onChange={(event) => setQuery(event.target.value)} />
      </label>
      {error ? <p className="warn" role="alert">{error}</p> : null}
      {orgs === null ? <p className="muted">Loading…</p> : null}
      {orgs && !orgs.length ? <p className="muted">No organizations match.</p> : null}
      {orgs && orgs.length ? (
        <div className="org-table-wrap">
          <table className="data org-table">
            <thead>
              <tr>
                <SortTh table={orgTable} sortKey="name">Organization</SortTh>
                <SortTh table={orgTable} sortKey="owners">Owners</SortTh>
                <SortTh table={orgTable} sortKey="members" numeric>Members</SortTh>
                <SortTh table={orgTable} sortKey="sheets" numeric>Sheets</SortTh>
                <SortTh table={orgTable} sortKey="estimates" numeric>Imports</SortTh>
                <SortTh table={orgTable} sortKey="created">Created</SortTh>
                <SortTh table={orgTable} sortKey="status">Status</SortTh>
                <th scope="col"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {orgTable.rows.map((org) => (
                <tr key={org.id}>
                  <td><strong>{org.name}</strong><div className="muted">{org.slug}</div></td>
                  <td>{org.owners.join(", ") || "—"}</td>
                  <td className="num">{org.members}</td>
                  <td className="num">{org.sheets}</td>
                  <td className="num">{org.estimates}</td>
                  <td>{date(org.createdAt)}</td>
                  <td><span className={`org-role-badge ${org.status === "active" ? "role-member" : "role-suspended"}`}>{org.status === "active" ? "Active" : "Suspended"}</span></td>
                  <td className="org-actions">
                    {org.status === "active" ? (
                      <button
                        className="text-btn danger"
                        type="button"
                        onClick={() => confirm({
                          title: "Suspend organization",
                          item: org.name,
                          detail: "Members lose access until you restore it. Its data is kept.",
                          confirmLabel: "Suspend",
                          onConfirm: () => setStatus(org, "suspended"),
                        })}
                      >
                        Suspend
                      </button>
                    ) : (
                      <button className="text-btn" type="button" onClick={() => void setStatus(org, "active")}>Restore</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pager table={orgTable} label="organizations" />
        </div>
      ) : null}
    </section>
  );
}
