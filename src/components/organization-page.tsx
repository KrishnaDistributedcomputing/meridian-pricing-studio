"use client";

import { useRouter } from "next/navigation";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { api } from "./api";
import { useConfirm } from "./confirm-dialog";
import { orgInitials } from "./org-switcher";

type Role = "owner" | "admin" | "member";
type Member = { userId: string; username: string; displayName: string; email: string; role: Role; joinedAt: string };
type Invite = { id: string; role: "admin" | "member"; email: string; createdBy: string; expiresAt: string; createdAt: string };
type OrgData = {
  org: { id: string; name: string; slug: string; role: Role };
  me: string;
  members: Member[];
  invites: Invite[];
  canManage: boolean;
};

const ROLE_LABEL: Record<Role, string> = { owner: "Owner", admin: "Admin", member: "Member" };
const ROLE_HELP: Record<Role, string> = {
  owner: "Full control, including owners and the organization itself.",
  admin: "Manages people, invites, customers, roles and every sheet.",
  member: "Creates and edits their own sheets and estimates.",
};

function date(value: string): string {
  return new Date(value).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

export function OrganizationPage() {
  const router = useRouter();
  const { confirm, dialog } = useConfirm();
  const [data, setData] = useState<OrgData | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [name, setName] = useState("");
  const [inviteRole, setInviteRole] = useState<"member" | "admin">("member");
  const [inviteEmail, setInviteEmail] = useState("");
  const [link, setLink] = useState<{ url: string; emailed: boolean; email: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    try {
      const next = await api<OrgData>("/api/org");
      setData(next);
      setName(next.org.name);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load the organization.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function run(key: string, action: () => Promise<void>, done?: string) {
    setBusy(key);
    setError("");
    setNotice("");
    try {
      await action();
      if (done) setNotice(done);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "That didn't work.");
    } finally {
      setBusy("");
    }
  }

  async function rename(event: FormEvent) {
    event.preventDefault();
    await run("rename", async () => {
      await api("/api/org", { method: "PATCH", body: JSON.stringify({ name }) });
      router.refresh();
    }, "Organization renamed.");
  }

  async function invite(event: FormEvent) {
    event.preventDefault();
    setLink(null);
    setCopied(false);
    await run("invite", async () => {
      const result = await api<{ path: string; emailed: boolean }>("/api/org/invites", {
        method: "POST",
        body: JSON.stringify({ role: inviteRole, email: inviteEmail }),
      });
      setLink({ url: `${window.location.origin}${result.path}`, emailed: result.emailed, email: inviteEmail.trim() });
      setInviteEmail("");
    });
  }

  async function copy() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link.url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  if (!data) {
    return (
      <div className="page">
        {error ? <p className="warn" role="alert">{error}</p> : <p className="muted">Loading organization…</p>}
      </div>
    );
  }

  const { org, me, members, invites, canManage } = data;
  const isOwner = org.role === "owner";

  return (
    <div className="page org-page">
      <header className="page-head">
        <div className="org-title">
          <span className="org-avatar large" aria-hidden="true">{orgInitials(org.name)}</span>
          <div>
            <div className="kicker">Organization</div>
            <h1>{org.name}</h1>
            <p>
              Everything in Meridian (sheets, saved estimates, customers, teams and roles) belongs to an organization. People only see the organizations they are members of. You are {org.role === "admin" ? "an" : "a"} <strong>{ROLE_LABEL[org.role].toLowerCase()}</strong> here.
            </p>
          </div>
        </div>
      </header>
      {dialog}
      {error ? <p className="warn" role="alert">{error}</p> : null}
      {notice ? <p className="good" role="status">{notice}</p> : null}

      {canManage ? (
        <section className="card pad org-section" aria-labelledby="org-invite-title">
          <div className="org-section-head">
            <h2 id="org-invite-title">Invite people</h2>
            <p className="muted">Create a single-use link that expires in 14 days. Add an email to send it, when mail is set up.</p>
          </div>
          <form className="org-invite-form" onSubmit={(event) => void invite(event)}>
            <label className="field">
              <span className="field-label">Email <em className="optional">optional</em></span>
              <input className="text-input" type="email" autoComplete="off" placeholder="name@company.com" value={inviteEmail} onChange={(event) => setInviteEmail(event.target.value)} />
            </label>
            <label className="field">
              <span className="field-label">Role</span>
              <select className="text-input" value={inviteRole} onChange={(event) => setInviteRole(event.target.value === "admin" ? "admin" : "member")}>
                <option value="member">Member</option>
                <option value="admin">Admin</option>
              </select>
            </label>
            <button className="btn primary" type="submit" disabled={busy === "invite"}>{busy === "invite" ? "Creating…" : "Create invite link"}</button>
          </form>
          <p className="muted org-role-help">{ROLE_HELP[inviteRole]}</p>
          {link ? (
            <div className="org-link" role="status">
              <p>
                {link.emailed ? <>Invite sent to <strong>{link.email}</strong>. You can also share this link: </> : <>Share this link with the person you are inviting. It is shown only once.</>}
              </p>
              <div className="org-link-row">
                <input className="text-input" readOnly value={link.url} aria-label="Invite link" onFocus={(event) => event.currentTarget.select()} />
                <button className="btn" type="button" onClick={() => void copy()}>{copied ? "Copied" : "Copy link"}</button>
              </div>
            </div>
          ) : null}
          {invites.length ? (
            <div className="org-table-wrap">
              <table className="data org-table">
                <caption className="sr-only">Pending invites</caption>
                <thead>
                  <tr><th scope="col">Pending invite</th><th scope="col">Role</th><th scope="col">Created by</th><th scope="col">Expires</th><th scope="col"><span className="sr-only">Actions</span></th></tr>
                </thead>
                <tbody>
                  {invites.map((item) => (
                    <tr key={item.id}>
                      <td>{item.email || <span className="muted">Link</span>}</td>
                      <td>{ROLE_LABEL[item.role]}</td>
                      <td>{item.createdBy || "—"}</td>
                      <td>{date(item.expiresAt)}</td>
                      <td className="org-actions">
                        <button className="text-btn" type="button" disabled={Boolean(busy)} onClick={() => void run(`revoke-${item.id}`, async () => { await api(`/api/org/invites/${item.id}`, { method: "DELETE" }); }, "Invite revoked.")}>
                          Revoke
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </section>
      ) : null}

      <section className="card pad org-section" aria-labelledby="org-members-title">
        <div className="org-section-head">
          <h2 id="org-members-title">Members <span className="muted">{members.length}</span></h2>
        </div>
        <div className="org-table-wrap">
          <table className="data org-table">
            <thead>
              <tr><th scope="col">Person</th><th scope="col">Role</th><th scope="col">Joined</th>{canManage ? <th scope="col"><span className="sr-only">Actions</span></th> : null}</tr>
            </thead>
            <tbody>
              {members.map((member) => {
                // Only owners change owners; your own row is changed with Leave organization.
                const self = member.userId === me;
                const editable = canManage && !self && (isOwner || member.role !== "owner");
                return (
                  <tr key={member.userId}>
                    <td>
                      <div className="org-person">
                        <span className="org-avatar small" aria-hidden="true">{orgInitials(member.displayName || member.username)}</span>
                        <span>
                          <strong>{member.displayName || member.username}{self ? <span className="org-you">You</span> : null}</strong>
                          <span className="muted">{member.displayName ? `@${member.username}` : ""}{member.email ? `${member.displayName ? " · " : ""}${member.email}` : ""}</span>
                        </span>
                      </div>
                    </td>
                    <td>
                      {editable ? (
                        <select
                          className="text-input org-role-select"
                          aria-label={`Role for ${member.username}`}
                          value={member.role}
                          disabled={Boolean(busy)}
                          onChange={(event) => {
                            const role = event.target.value as Role;
                            void run(`role-${member.userId}`, async () => {
                              await api(`/api/org/members/${encodeURIComponent(member.userId)}`, { method: "PATCH", body: JSON.stringify({ role }) });
                            }, `${member.username} is now ${ROLE_LABEL[role].toLowerCase()}.`);
                          }}
                        >
                          {isOwner ? <option value="owner">Owner</option> : null}
                          <option value="admin">Admin</option>
                          <option value="member">Member</option>
                        </select>
                      ) : (
                        <span className={`org-role-badge role-${member.role}`}>{ROLE_LABEL[member.role]}</span>
                      )}
                    </td>
                    <td>{date(member.joinedAt)}</td>
                    {canManage ? (
                      <td className="org-actions">
                        {editable ? (
                          <button
                            className="text-btn danger"
                            type="button"
                            disabled={Boolean(busy)}
                            onClick={() => confirm({
                              title: "Remove from organization",
                              item: member.displayName || member.username,
                              detail: `They lose access to ${org.name}. Sheets and estimates they created stay in the organization and pass to you. Their account and other organizations are not affected.`,
                              confirmLabel: "Remove",
                              onConfirm: () => run(`remove-${member.userId}`, async () => {
                                await api(`/api/org/members/${encodeURIComponent(member.userId)}`, { method: "DELETE" });
                              }, `${member.username} was removed.`),
                            })}
                          >
                            Remove
                          </button>
                        ) : null}
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {canManage ? (
        <section className="card pad org-section" aria-labelledby="org-settings-title">
          <div className="org-section-head">
            <h2 id="org-settings-title">Organization name</h2>
            <p className="muted">Shown in the organization switcher, on invites and to everyone in it.</p>
          </div>
          <form className="org-rename" onSubmit={(event) => void rename(event)}>
            <label className="field">
              <span className="sr-only">Organization name</span>
              <input className="text-input" value={name} maxLength={80} onChange={(event) => setName(event.target.value)} />
            </label>
            <button className="btn" type="submit" disabled={busy === "rename" || name.trim() === org.name || name.trim().length < 2}>Save</button>
          </form>
        </section>
      ) : null}

      <section className="card pad org-section org-danger" aria-labelledby="org-leave-title">
        <div className="org-section-head">
          <h2 id="org-leave-title">Leave organization</h2>
          <p className="muted">Your sheets and estimates here stay with the organization. Organizations always keep at least one owner.</p>
        </div>
        <div>
          <button
            className="btn danger"
            type="button"
            disabled={Boolean(busy)}
            onClick={() => confirm({
              title: "Leave organization",
              item: org.name,
              detail: "You will lose access to its sheets, estimates and customers unless someone invites you again.",
              confirmLabel: "Leave",
              onConfirm: () => run("leave", async () => {
                await api("/api/org/leave", { method: "POST" });
                router.replace("/studio");
                router.refresh();
              }),
            })}
          >
            Leave {org.name}
          </button>
        </div>
      </section>
    </div>
  );
}
