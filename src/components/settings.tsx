"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { api } from "./api";
import { useConfirm } from "./confirm-dialog";
import { PasswordFields } from "./credential-hints";
import { Field } from "./ui";
import { FormatSettings } from "./format-settings";
import { AppearanceSettings } from "./appearance-settings";

type Me = { username: string; role: "admin" | "member"; displayName: string; email: string };

const SETTINGS_TABS = [
  { id: "profile", label: "Profile" },
  { id: "password", label: "Password" },
  { id: "appearance", label: "Appearance" },
  { id: "formats", label: "Formats" },
] as const;
type SettingsTab = (typeof SETTINGS_TABS)[number]["id"];

function tabFromHash(hash: string): SettingsTab {
  const id = hash.replace(/^#/, "");
  return SETTINGS_TABS.some((tab) => tab.id === id) ? (id as SettingsTab) : "profile";
}

function useMe() {
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    void api<Me>("/api/auth/me").then(setMe).catch((reason: Error) => setError(reason.message));
  }, []);
  return { me, setMe, error };
}

function useNotice() {
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  return {
    message,
    error,
    ok(text: string) {
      setError("");
      setMessage(text);
    },
    fail(reason: unknown, fallback: string) {
      setMessage("");
      setError(reason instanceof Error ? reason.message : fallback);
    },
    clear() {
      setMessage("");
      setError("");
    },
  };
}

/** /settings: the signed-in person's own account, one focused section at a time. */
export function Settings() {
  const { me, setMe, error: loadError } = useMe();
  const [tab, setTab] = useState<SettingsTab>("profile");

  useEffect(() => {
    const sync = () => setTab(tabFromHash(window.location.hash));
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);

  function choose(next: SettingsTab) {
    setTab(next);
    window.history.replaceState(null, "", next === "profile" ? window.location.pathname : `#${next}`);
  }

  return (
    <div className="page settings-page">
      <header className="page-head">
        <div>
          <div className="kicker">Your account</div>
          <h1>Settings</h1>
          <p>
            Signed in as <b>{me?.username ?? "…"}</b>
            {me ? ` · ${me.role === "admin" ? "administrator" : "member"}` : ""}.
            {me?.role === "admin" ? <> Accounts, reset links, teams, and roles are in <Link href="/admin?tab=users">Admin</Link>.</> : null}
          </p>
        </div>
      </header>
      {loadError ? <p className="warn">{loadError}</p> : null}
      <div className="admin-tabs" role="tablist" aria-label="Settings">
        {SETTINGS_TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            id={`settings-tab-${item.id}`}
            aria-selected={tab === item.id}
            aria-controls={`settings-panel-${item.id}`}
            className={tab === item.id ? "is-active" : ""}
            onClick={() => choose(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`settings-panel-${tab}`} aria-labelledby={`settings-tab-${tab}`} className="settings-panel">
        {tab === "profile" ? <ProfileForm me={me} onSaved={setMe} /> : null}
        {tab === "password" ? <PasswordForm username={me?.username ?? ""} /> : null}
        {tab === "appearance" ? <AppearanceSettings /> : null}
        {tab === "formats" ? <FormatSettings username={me?.username} /> : null}
      </div>
    </div>
  );
}

function ProfileForm({ me, onSaved }: { me: Me | null; onSaved: (me: Me) => void }) {
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const notice = useNotice();

  useEffect(() => {
    if (!me) return;
    setDisplayName(me.displayName);
    setEmail(me.email);
  }, [me]);

  async function save(event: FormEvent) {
    event.preventDefault();
    try {
      const saved = await api<{ user: Me }>("/api/auth/profile", { method: "PATCH", body: JSON.stringify({ displayName, email }) });
      onSaved(saved.user);
      notice.ok("Profile saved.");
    } catch (reason) {
      notice.fail(reason, "Could not save that profile");
    }
  }

  return (
    <form className="stack card pad settings-card" onSubmit={(event) => void save(event)}>
      <h2>Profile</h2>
      <Field label="Display name"><input className="text-input" value={displayName} onChange={(event) => setDisplayName(event.target.value)} /></Field>
      <Field label="Email"><input className="text-input" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} /></Field>
      {notice.error ? <p className="warn" role="alert">{notice.error}</p> : null}
      {notice.message ? <p className="good" role="status">{notice.message}</p> : null}
      <div><button className="btn primary" type="submit">Save profile</button></div>
    </form>
  );
}

function PasswordForm({ username }: { username: string }) {
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const notice = useNotice();

  async function save(event: FormEvent) {
    event.preventDefault();
    try {
      await api("/api/auth/password", { method: "POST", body: JSON.stringify({ current, password, confirm }) });
      setCurrent("");
      setPassword("");
      setConfirm("");
      notice.ok("Password updated. Your other sessions were signed out.");
    } catch (reason) {
      notice.fail(reason, "Could not change that password");
    }
  }

  return (
    <form className="stack card pad settings-card" onSubmit={(event) => void save(event)}>
      <h2>Change password</h2>
      <input type="text" autoComplete="username" value={username} readOnly hidden />
      <Field label="Current password">
        <input className="text-input" type="password" autoComplete="current-password" value={current} onChange={(event) => setCurrent(event.target.value)} />
      </Field>
      <PasswordFields username={username} password={password} confirm={confirm} onPassword={setPassword} onConfirm={setConfirm} label="New password" />
      {notice.error ? <p className="warn" role="alert">{notice.error}</p> : null}
      {notice.message ? <p className="good" role="status">{notice.message}</p> : null}
      <div><button className="btn primary" type="submit" disabled={!current || !password || !confirm}>Update password</button></div>
    </form>
  );
}

/** Admin → Users: creating accounts, one-time reset links, and finding or deleting people. */
export function WorkspaceUsers() {
  const { me } = useMe();
  const [newUser, setNewUser] = useState("");
  const [newDisplay, setNewDisplay] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newConfirm, setNewConfirm] = useState("");
  const [resetUser, setResetUser] = useState("");
  const [resetPath, setResetPath] = useState("");
  const [lookup, setLookup] = useState("");
  const [people, setPeople] = useState<{ username: string }[]>([]);
  const notice = useNotice();
  const { confirm: ask, dialog } = useConfirm();
  const admin = me?.role === "admin";

  async function create(event: FormEvent) {
    event.preventDefault();
    try {
      await api("/api/users", {
        method: "POST",
        body: JSON.stringify({ username: newUser, password: newPassword, confirm: newConfirm, displayName: newDisplay, email: newEmail }),
      });
      notice.ok(`${newUser.trim().toLowerCase()} can sign in now.`);
      setNewUser("");
      setNewDisplay("");
      setNewEmail("");
      setNewPassword("");
      setNewConfirm("");
    } catch (reason) {
      notice.fail(reason, "Could not create that account");
    }
  }

  async function issueLink(event: FormEvent) {
    event.preventDefault();
    try {
      const result = await api<{ path: string }>(`/api/users/${encodeURIComponent(resetUser.trim().toLowerCase())}/reset-link`, { method: "POST" });
      setResetPath(`${window.location.origin}${result.path}`);
      notice.ok("One-time link ready. It expires in 30 minutes.");
    } catch (reason) {
      setResetPath("");
      notice.fail(reason, "Could not issue that link");
    }
  }

  async function findPeople(event: FormEvent) {
    event.preventDefault();
    try {
      const data = await api<{ users: { username: string }[] }>(`/api/users?q=${encodeURIComponent(lookup)}`);
      setPeople(data.users);
      notice.clear();
    } catch (reason) {
      notice.fail(reason, "Could not search");
    }
  }

  return (
    <div className="stack">
      <h2>Workspace users</h2>
      <p className="muted">
        {admin
          ? "Create member accounts, issue a one-time reset link when mail is not configured, and remove accounts. Your own profile and password are in Settings."
          : "An administrator creates accounts. Search here when you need a username to share a sheet with."}
      </p>
      {dialog}
      {notice.error ? <p className="warn" role="alert">{notice.error}</p> : null}
      {notice.message ? <p className="good" role="status">{notice.message}</p> : null}

      {admin ? (
        <>
          <form className="stack card pad settings-card" onSubmit={(event) => void create(event)}>
            <h2>Create a member account</h2>
            <Field label="Username"><input className="text-input" autoComplete="off" value={newUser} onChange={(event) => setNewUser(event.target.value)} /></Field>
            <Field label="Display name, optional"><input className="text-input" value={newDisplay} onChange={(event) => setNewDisplay(event.target.value)} /></Field>
            <Field label="Email, optional"><input className="text-input" type="email" value={newEmail} onChange={(event) => setNewEmail(event.target.value)} /></Field>
            <PasswordFields username={newUser} password={newPassword} confirm={newConfirm} onPassword={setNewPassword} onConfirm={setNewConfirm} />
            <div><button className="btn primary" type="submit">Create account</button></div>
          </form>
          <form className="stack card pad settings-card" onSubmit={(event) => void issueLink(event)}>
            <h2>One-time reset link</h2>
            <p className="muted">Use this when mail is not configured. The link works once and expires in 30 minutes. Hand it to the person directly.</p>
            <Field label="Username"><input className="text-input" value={resetUser} onChange={(event) => setResetUser(event.target.value)} /></Field>
            <div><button className="btn primary" type="submit">Generate link</button></div>
            {resetPath ? (
              <p className="reset-link">
                <a href={resetPath}>{resetPath}</a>
                <button className="btn quiet" type="button" onClick={() => void navigator.clipboard.writeText(resetPath)}>Copy</button>
              </p>
            ) : null}
          </form>
        </>
      ) : null}

      <form className="stack card pad settings-card" onSubmit={(event) => void findPeople(event)}>
        <h2>{admin ? "Find or remove a person" : "Find a teammate"}</h2>
        <Field label="Username"><input className="text-input" value={lookup} onChange={(event) => setLookup(event.target.value)} /></Field>
        <div><button className="btn quiet" type="submit">Search</button></div>
        {people.length ? (
          <ul className="check-list">
            {people.map((person) => (
              <li key={person.username}>
                <span>{person.username}</span>
                {admin && person.username !== me?.username ? (
                  <button
                    type="button"
                    className="text-btn"
                    onClick={() => ask({
                      title: "Delete account",
                      item: person.username,
                      detail: "They can no longer sign in. What-if sheets and calculator estimates they own are deleted, and access granted to them is revoked. This cannot be undone.",
                      onConfirm: async () => {
                        await api(`/api/users/${encodeURIComponent(person.username)}`, { method: "DELETE" });
                        setPeople(people.filter((item) => item.username !== person.username));
                        notice.ok(`${person.username} was deleted.`);
                      },
                    })}
                  >
                    Delete
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
      </form>
    </div>
  );
}
