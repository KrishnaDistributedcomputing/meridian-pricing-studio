"use client";

import { FormEvent, useEffect, useState } from "react";
import { api } from "./api";
import { useConfirm } from "./confirm-dialog";
import { PasswordFields } from "./credential-hints";
import { Field } from "./ui";
import { AppearanceSettings } from "./appearance-settings";

type Me = { username: string; role: "admin" | "member"; displayName: string; email: string };

export function Settings({ embedded = false }: { embedded?: boolean }) {
  const [me, setMe] = useState<Me | null>(null);
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [newUser, setNewUser] = useState("");
  const [newDisplay, setNewDisplay] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newConfirm, setNewConfirm] = useState("");
  const [resetUser, setResetUser] = useState("");
  const [resetPath, setResetPath] = useState("");
  const [lookup, setLookup] = useState("");
  const [people, setPeople] = useState<{ username: string }[]>([]);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const { confirm: ask, dialog } = useConfirm();

  useEffect(() => {
    void api<Me>("/api/auth/me").then((profile) => {
      setMe(profile);
      setDisplayName(profile.displayName);
      setEmail(profile.email);
    }).catch((reason: Error) => setError(reason.message));
  }, []);

  function note(text: string) {
    setError("");
    setMessage(text);
  }

  async function saveProfile(event: FormEvent) {
    event.preventDefault();
    try {
      const saved = await api<{ user: Me }>("/api/auth/profile", { method: "PATCH", body: JSON.stringify({ displayName, email }) });
      setMe(saved.user);
      note("Profile saved.");
    } catch (reason) {
      setMessage("");
      setError(reason instanceof Error ? reason.message : "Could not save that profile");
    }
  }

  async function savePassword(event: FormEvent) {
    event.preventDefault();
    try {
      await api("/api/auth/password", { method: "POST", body: JSON.stringify({ current, password, confirm: passwordConfirm }) });
      setCurrent("");
      setPassword("");
      setPasswordConfirm("");
      note("Password updated.");
    } catch (reason) {
      setMessage("");
      setError(reason instanceof Error ? reason.message : "Could not change that password");
    }
  }

  async function create(event: FormEvent) {
    event.preventDefault();
    try {
      await api("/api/users", {
        method: "POST",
        body: JSON.stringify({ username: newUser, password: newPassword, confirm: newConfirm, displayName: newDisplay, email: newEmail }),
      });
      note(`${newUser.trim().toLowerCase()} can sign in now.`);
      setNewUser("");
      setNewDisplay("");
      setNewEmail("");
      setNewPassword("");
      setNewConfirm("");
    } catch (reason) {
      setMessage("");
      setError(reason instanceof Error ? reason.message : "Could not create that account");
    }
  }

  async function issueLink(event: FormEvent) {
    event.preventDefault();
    try {
      const result = await api<{ path: string }>(`/api/users/${encodeURIComponent(resetUser.trim().toLowerCase())}/reset-link`, { method: "POST" });
      const absolute = `${window.location.origin}${result.path}`;
      setResetPath(absolute);
      note("One-time link ready. It expires in 30 minutes.");
    } catch (reason) {
      setResetPath("");
      setMessage("");
      setError(reason instanceof Error ? reason.message : "Could not issue that link");
    }
  }

  async function findPeople(event: FormEvent) {
    event.preventDefault();
    try {
      const data = await api<{ users: { username: string }[] }>(`/api/users?q=${encodeURIComponent(lookup)}`);
      setPeople(data.users);
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not search");
    }
  }

  return (
    <div className={embedded ? "stack" : "page"}>
      {embedded ? <h2>Workspace users</h2> : (
        <header className="page-head">
          <div>
            <div className="kicker">Workspace</div>
            <h1>Settings</h1>
            <p>Choose the type, size, density, and accent for this browser. Account changes stay with your sign-in.</p>
          </div>
        </header>
      )}
      {embedded ? null : <AppearanceSettings />}
      <p className="muted">
        {me?.role === "admin"
          ? "You can create member accounts and issue a one-time reset link when mail is not configured. Members keep their own sheets and can share them."
          : "You can update your profile and password. An administrator creates other accounts. Search here when you need a username to share a sheet with."}
      </p>
      {dialog}
      {error ? <p className="warn">{error}</p> : null}
      {message ? <p className="good">{message}</p> : null}

      <form className="stack card pad" onSubmit={(event) => void saveProfile(event)}>
        <h2>Profile</h2>
        <p className="muted">Signed in as {me?.username}. Role: {me?.role === "admin" ? "administrator" : "member"}.</p>
        <Field label="Display name"><input className="text-input" value={displayName} onChange={(event) => setDisplayName(event.target.value)} /></Field>
        <Field label="Email"><input className="text-input" type="email" value={email} onChange={(event) => setEmail(event.target.value)} /></Field>
        <button className="btn primary" type="submit">Save profile</button>
      </form>

      <form id="password" className="stack card pad" onSubmit={(event) => void savePassword(event)}>
        <h2>Change password</h2>
        <Field label="Current password"><input className="text-input" type="password" autoComplete="current-password" value={current} onChange={(event) => setCurrent(event.target.value)} /></Field>
        <PasswordFields username={me?.username ?? ""} password={password} confirm={passwordConfirm} onPassword={setPassword} onConfirm={setPasswordConfirm} />
        <button className="btn primary" type="submit">Update password</button>
      </form>

      {me?.role === "admin" ? (
        <>
          <form className="stack card pad" onSubmit={(event) => void create(event)}>
            <h2>Create a member account</h2>
            <Field label="Username"><input className="text-input" autoComplete="off" value={newUser} onChange={(event) => setNewUser(event.target.value)} /></Field>
            <Field label="Display name, optional"><input className="text-input" value={newDisplay} onChange={(event) => setNewDisplay(event.target.value)} /></Field>
            <Field label="Email, optional"><input className="text-input" type="email" value={newEmail} onChange={(event) => setNewEmail(event.target.value)} /></Field>
            <PasswordFields username={newUser} password={newPassword} confirm={newConfirm} onPassword={setNewPassword} onConfirm={setNewConfirm} />
            <button className="btn primary" type="submit">Create account</button>
          </form>
          <form className="stack card pad" onSubmit={(event) => void issueLink(event)}>
            <h2>One-time reset link</h2>
            <p className="muted">Use this when mail is not configured. The link works once and expires in 30 minutes. Hand it to the person directly.</p>
            <Field label="Username"><input className="text-input" value={resetUser} onChange={(event) => setResetUser(event.target.value)} /></Field>
            <button className="btn primary" type="submit">Generate link</button>
            {resetPath ? (
              <p className="reset-link">
                <a href={resetPath}>{resetPath}</a>
                <button className="btn quiet" type="button" onClick={() => void navigator.clipboard.writeText(resetPath)}>Copy</button>
              </p>
            ) : null}
          </form>
        </>
      ) : null}

      <form className="stack card pad" onSubmit={(event) => void findPeople(event)}>
        <h2>Find a teammate</h2>
        <Field label="Username"><input className="text-input" value={lookup} onChange={(event) => setLookup(event.target.value)} /></Field>
        <button className="btn quiet" type="submit">Search</button>
        {people.length ? (
          <ul className="check-list">
            {people.map((person) => (
              <li key={person.username}>
                <span>{person.username}</span>
                {me?.role === "admin" && person.username !== me.username ? (
                  <button
                    type="button"
                    className="text-btn"
                    onClick={() => ask({
                      title: "Delete account",
                      item: person.username,
                      detail: "They can no longer sign in. Pricing sheets and saved estimates they own are deleted, and access granted to them is revoked. This cannot be undone.",
                      onConfirm: async () => {
                        await api(`/api/users/${encodeURIComponent(person.username)}`, { method: "DELETE" });
                        setPeople(people.filter((item) => item.username !== person.username));
                        note(`${person.username} was deleted.`);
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
