"use client";
import { useDisplayFormat } from "@/lib/display-client";
import { Pager, SortTh, useTable, type Sorters } from "./data-table";
import { providerSetupNote } from "./auth-panel";

import { PricingContextAdmin } from "./pricing-context-admin";
import { SavedPricesAdmin } from "./saved-prices-admin";
import { PlatformOrgs } from "./platform-orgs";
import { FormEvent, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { PERMISSION_LABELS, PERMISSIONS, type Permission } from "@/lib/rbac-catalog";
import { loadSession } from "@/lib/session-client";
import { api } from "./api";
import { useConfirm } from "./confirm-dialog";
import { WorkspaceUsers } from "./settings";
import { TeamsPage } from "./teams-page";
import { Field } from "./ui";

const TABS = [
  { id: "teams", label: "Teams" },
  { id: "roles", label: "Roles & RBAC", needs: "admin:manage_rbac" },
  { id: "users", label: "Users & SSO" },
  { id: "audit", label: "Audit Log", needs: "admin:view_audit" },
  { id: "organizations", label: "Organizations", platform: true },
  { id: "pricing", label: "Pricing context", platform: true },
] as const;

type Tab = (typeof TABS)[number]["id"];

type Role = {
  id: string;
  slug: string;
  name: string;
  description: string;
  system: boolean;
  permissions: Permission[];
};

type Assignment = {
  id: string;
  roleId: string;
  roleName: string;
  subjectType: "user" | "team";
  subjectId: string;
  subjectLabel: string;
  resourceType: "workspace" | "team" | "sheet" | "estimate";
  resourceId: string | null;
  expiresAt: string | null;
};

type AuditEvent = {
  at: string;
  event: string;
  outcome: string;
  source: string;
  actorId: string;
  resourceType: string;
  resourceId: string | null;
};

export function AdminConsole() {
  const params = useSearchParams();
  const router = useRouter();
  const requested = params.get("tab");
  const [platformAdmin, setPlatformAdmin] = useState(false);
  const permissions = usePermissions();
  useEffect(() => {
    void loadSession().then((user) => setPlatformAdmin(Boolean(user?.platformAdmin)));
  }, []);
  // Organizations and the shared pricing context belong to the whole service, not one organization.
  // Tabs a person can't use are hidden until their permissions are known; the API refuses them regardless.
  const tabs = TABS.filter((item) => {
    if ("platform" in item) return platformAdmin;
    if ("needs" in item) return Boolean(permissions?.includes(item.needs as Permission));
    return true;
  });
  const tab: Tab = tabs.some((item) => item.id === requested) ? (requested as Tab) : "teams";
  const manager = Boolean(permissions?.includes("admin:manage_rbac"));

  function choose(next: Tab) {
    router.replace(`/admin?tab=${next}`);
  }

  return (
    <div className="page admin-page">
      <header className="page-head">
        <div>
          <div className="kicker">Workspace</div>
          <h1>Admin</h1>
          <p>
            {permissions && !manager
              ? "Your teams, and a lookup for teammates' usernames. An administrator manages roles, sign-in and the audit log."
              : "Teams, roles, accounts and the audit log for this organization. People and invites are under Organization."}
          </p>
        </div>
        {platformAdmin ? <Link className="btn quiet" href="/azure-resources">Azure resources</Link> : null}
      </header>
      <div className="admin-tabs" role="tablist" aria-label="Admin">
        {tabs.map((item) => (
          <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} className={tab === item.id ? "is-active" : ""} onClick={() => choose(item.id)}>
            {item.label}
          </button>
        ))}
      </div>
      {tab === "teams" ? <TeamsPage embedded canCreate={permissions ? permissions.includes("teams:manage") : false} /> : null}
      {tab === "roles" ? <RolesTab /> : null}
      {tab === "users" ? <UsersTab showProviders={manager} /> : null}
      {tab === "audit" ? <AuditTab /> : null}
      {tab === "organizations" ? <PlatformOrgs /> : null}
      {tab === "pricing" ? <div className="stack"><PricingContextAdmin /><SavedPricesAdmin /></div> : null}
    </div>
  );
}

/** The signed-in person's workspace permissions; null until loaded. */
function usePermissions(): Permission[] | null {
  const [permissions, setPermissions] = useState<Permission[] | null>(null);
  useEffect(() => {
    void api<{ permissions: Permission[] }>("/api/auth/permissions")
      .then((data) => setPermissions(data.permissions))
      .catch(() => setPermissions([]));
  }, []);
  return permissions;
}

function RolesTab() {
  const [roles, setRoles] = useState<Role[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [editing, setEditing] = useState<Role | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [selected, setSelected] = useState<Permission[]>([]);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const { confirm, dialog } = useConfirm();

  async function reload() {
    const [roleData, assignmentData] = await Promise.all([
      api<{ roles: Role[] }>("/api/admin/roles"),
      api<{ assignments: Assignment[] }>("/api/admin/assignments"),
    ]);
    setRoles(roleData.roles);
    setAssignments(assignmentData.assignments);
  }

  useEffect(() => {
    void reload().catch((reason: Error) => setError(reason.message));
  }, []);

  function toggle(permission: Permission) {
    setSelected((current) => current.includes(permission) ? current.filter((item) => item !== permission) : [...current, permission]);
  }

  function edit(role: Role) {
    setEditing(role);
    setName(role.name);
    setDescription(role.description);
    setSelected(role.permissions);
    setMessage("");
    setError("");
  }

  function reset() {
    setEditing(null);
    setName("");
    setDescription("");
    setSelected([]);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setError("");
    setMessage("");
    const body = JSON.stringify({ name, description, permissions: selected });
    try {
      if (editing) await api(`/api/admin/roles/${encodeURIComponent(editing.id)}`, { method: "PATCH", body });
      else await api("/api/admin/roles", { method: "POST", body });
      reset();
      setMessage(editing ? "Role updated." : "Role created.");
      await reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save that role.");
    }
  }

  return (
    <div className="stack">
      {dialog}
      {error ? <p className="warn">{error}</p> : null}
      {message ? <p className="good">{message}</p> : null}
      <section className="card pad stack">
        <h2>Built-in and custom roles</h2>
        {roles.length === 0 ? <p className="muted">Roles appear here when you can manage them.</p> : (
          <ul className="check-list">
            {roles.map((role) => (
              <li key={role.id}>
                <span>
                  <strong>{role.name}</strong>
                  {role.system ? <span className="pill">Built-in</span> : null}
                  <span className="muted"> {role.permissions.join(", ")}</span>
                </span>
                {role.system ? null : (
                  <span className="btn-row">
                    <button type="button" className="text-btn" onClick={() => edit(role)}>Edit</button>
                    <button type="button" className="text-btn" onClick={() => confirm({
                      title: "Delete role",
                      item: role.name,
                      detail: "People and teams with this role lose it. Built-in roles cannot be deleted.",
                      onConfirm: async () => {
                        await api(`/api/admin/roles/${encodeURIComponent(role.id)}`, { method: "DELETE" });
                        if (editing?.id === role.id) reset();
                        await reload();
                      },
                    })}>Delete</button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      <form className="card pad stack" onSubmit={(event) => void save(event)}>
        <h2>{editing ? `Edit ${editing.name}` : "Custom role"}</h2>
        <Field label="Name"><input className="text-input" value={name} onChange={(event) => setName(event.target.value)} /></Field>
        <Field label="Description"><input className="text-input" value={description} onChange={(event) => setDescription(event.target.value)} /></Field>
        <div className="check-grid">
          {PERMISSIONS.map((permission) => (
            <label key={permission}>
              <input type="checkbox" checked={selected.includes(permission)} onChange={() => toggle(permission)} />
              <span>{PERMISSION_LABELS[permission]}</span>
              <span className="muted"> {permission}</span>
            </label>
          ))}
        </div>
        <div className="btn-row">
          <button className="btn primary" type="submit">{editing ? "Save role" : "Create role"}</button>
          {editing ? <button className="btn quiet" type="button" onClick={reset}>Cancel</button> : null}
        </div>
      </form>
      <AssignmentForm roles={roles} assignments={assignments} onChange={() => void reload().catch((reason: Error) => setError(reason.message))} />
    </div>
  );
}

function AssignmentForm({ roles, assignments, onChange }: { roles: Role[]; assignments: Assignment[]; onChange: () => void }) {
  const { dateTime } = useDisplayFormat();
  const [roleId, setRoleId] = useState(roles[0]?.id ?? "");
  const [subjectType, setSubjectType] = useState<"user" | "team">("user");
  const [username, setUsername] = useState("");
  const [teamId, setTeamId] = useState("");
  const [resourceType, setResourceType] = useState<"workspace" | "team" | "sheet" | "estimate">("workspace");
  const [resourceId, setResourceId] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [error, setError] = useState("");
  const { confirm, dialog } = useConfirm();

  useEffect(() => {
    setRoleId((current) => current || roles[0]?.id || "");
  }, [roles]);

  async function assign(event: FormEvent) {
    event.preventDefault();
    setError("");
    try {
      await api("/api/admin/assignments", {
        method: "POST",
        body: JSON.stringify({
          roleId: roleId || roles[0]?.id,
          subjectType,
          username: subjectType === "user" ? username : undefined,
          subjectId: subjectType === "team" ? teamId : undefined,
          resourceType,
          resourceId: resourceType === "workspace" ? null : resourceId,
          expiresAt: expiresAt || null,
        }),
      });
      setUsername("");
      setResourceId("");
      setExpiresAt("");
      onChange();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not assign that role.");
    }
  }

  return (
    <section className="card pad stack">
      {dialog}
      <h2>Assignments</h2>
      <p className="muted">Assign a role to a user or a team. Scope it to the workspace, a team, one costing sheet, or one saved estimate.</p>
      {error ? <p className="warn">{error}</p> : null}
      <form className="stack" onSubmit={(event) => void assign(event)}>
        <Field label="Role">
          <select className="text-input" value={roleId || roles[0]?.id || ""} onChange={(event) => setRoleId(event.target.value)} aria-label="Role">
            {roles.map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}
          </select>
        </Field>
        <div className="team-actions">
          <select className="text-input" value={subjectType} onChange={(event) => setSubjectType(event.target.value as "user" | "team")} aria-label="Subject">
            <option value="user">User</option>
            <option value="team">Team</option>
          </select>
          {subjectType === "user"
            ? <input className="text-input" placeholder="Username" value={username} onChange={(event) => setUsername(event.target.value)} aria-label="Username" />
            : <input className="text-input" placeholder="Team id" value={teamId} onChange={(event) => setTeamId(event.target.value)} aria-label="Team id" />}
        </div>
        <div className="team-actions">
          <select className="text-input" value={resourceType} onChange={(event) => setResourceType(event.target.value as "workspace" | "team" | "sheet" | "estimate")} aria-label="Scope">
            <option value="workspace">Workspace</option>
            <option value="team">Team</option>
            <option value="sheet">Costing sheet</option>
            <option value="estimate">Saved estimate</option>
          </select>
          {resourceType === "workspace" ? null : <input className="text-input" placeholder="Resource id" value={resourceId} onChange={(event) => setResourceId(event.target.value)} aria-label="Resource id" />}
          <input className="text-input" type="datetime-local" value={expiresAt} onChange={(event) => setExpiresAt(event.target.value)} aria-label="Expiry" />
        </div>
        <button className="btn primary" type="submit">Assign role</button>
      </form>
      {assignments.length ? (
        <ul className="check-list">
          {assignments.map((assignment) => (
            <li key={assignment.id}>
              <span>
                {assignment.roleName} · {assignment.subjectType} {assignment.subjectLabel} · {assignment.resourceType}
                {assignment.resourceId ? ` ${assignment.resourceId}` : ""}
                {assignment.expiresAt ? ` · until ${dateTime(assignment.expiresAt)}` : ""}
              </span>
              <button type="button" className="text-btn" onClick={() => confirm({
                title: "Revoke assignment",
                item: `${assignment.roleName} for ${assignment.subjectLabel}`,
                confirmLabel: "Revoke",
                detail: "This removes the role from that user or team for the chosen scope. Other access they already have stays.",
                onConfirm: async () => {
                  await api(`/api/admin/assignments/${encodeURIComponent(assignment.id)}`, { method: "DELETE" });
                  onChange();
                },
              })}>Revoke</button>
            </li>
          ))}
        </ul>
      ) : <p className="muted">No assignments yet.</p>}
    </section>
  );
}

function UsersTab({ showProviders }: { showProviders: boolean }) {
  const [providers, setProviders] = useState<{ google: boolean; microsoft: boolean } | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!showProviders) return;
    void fetch("/api/auth/providers")
      .then((response) => response.json())
      .then((data: { google?: boolean; microsoft?: boolean }) => setProviders({ google: Boolean(data.google), microsoft: Boolean(data.microsoft) }))
      .catch(() => setError("Sign-in provider status is unavailable."));
  }, [showProviders]);

  return (
    <div className="stack">
      {showProviders ? (
      <section className="card pad stack">
        <h2>Google and Microsoft Entra ID</h2>
        <p className="muted">This shows whether each provider is configured for this workspace. Secrets stay on the server.</p>
        {error ? <p className="warn">{error}</p> : null}
        <ul className="check-list">
          <li><span>Google</span><span className={providers?.google ? "good" : "muted"}>{providers ? (providers.google ? "Configured" : "Not configured") : "Checking…"}</span></li>
          <li><span>Microsoft Entra ID</span><span className={providers?.microsoft ? "good" : "muted"}>{providers ? (providers.microsoft ? "Configured" : "Not configured") : "Checking…"}</span></li>
        </ul>
        <p className="muted">Only configured providers appear on the sign-in page.</p>
        {providers && !providers.microsoft ? <p className="muted"><strong>Microsoft Entra ID setup:</strong> {providerSetupNote("microsoft")}</p> : null}
        {providers && !providers.google ? <p className="muted"><strong>Google setup:</strong> {providerSetupNote("google")}</p> : null}
      </section>
      ) : null}
      <WorkspaceUsers />
    </div>
  );
}

const AUDIT_SORTERS: Sorters<AuditEvent> = {
  at: (event) => event.at,
  source: (event) => event.source,
  event: (event) => event.event,
  outcome: (event) => event.outcome,
  resource: (event) => `${event.resourceType} ${event.resourceId ?? ""}`,
};

function AuditTab() {
  const { dateTime } = useDisplayFormat();
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [error, setError] = useState("");
  const auditTable = useTable(events, AUDIT_SORTERS, { initial: { key: "at", dir: "desc" } });

  useEffect(() => {
    void api<{ events: AuditEvent[] }>("/api/admin/audit")
      .then((data) => setEvents(data.events))
      .catch((reason: Error) => setError(reason.message));
  }, []);

  return (
    <section className="card pad stack">
      <h2>Recent access events</h2>
      <p className="muted">Role changes, team changes, and calculator estimate access. Costing URLs and prices are left out.</p>
      {error ? <p className="warn">{error}</p> : null}
      {events.length === 0 && !error ? <p className="muted">No audit events yet.</p> : null}
      {events.length ? (
        <>
        <table className="data">
          <thead>
            <tr>
              <SortTh table={auditTable} sortKey="at">When</SortTh>
              <SortTh table={auditTable} sortKey="source">Source</SortTh>
              <SortTh table={auditTable} sortKey="event">Event</SortTh>
              <SortTh table={auditTable} sortKey="outcome">Outcome</SortTh>
              <SortTh table={auditTable} sortKey="resource">Resource</SortTh>
            </tr>
          </thead>
          <tbody>
            {auditTable.rows.map((event, index) => (
              <tr key={`${event.at}-${event.event}-${index}`}>
                <td>{dateTime(event.at)}</td>
                <td>{event.source}</td>
                <td>{event.event}</td>
                <td>{event.outcome}</td>
                <td>{event.resourceType}{event.resourceId ? ` ${event.resourceId}` : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <Pager table={auditTable} label="events" csv={{ filename: "audit-log", columns: { at: "Time (UTC)", source: "Source", event: "Event", outcome: "Outcome", resource: "Resource" } }} />
        </>
      ) : null}
    </section>
  );
}
