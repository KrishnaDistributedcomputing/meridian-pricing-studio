"use client";

import { WORKSPACE_HOME } from "@/lib/safe-next";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { inviteTokenFrom } from "@/lib/invite-link";

export function WelcomePanel({ name, hasOrg }: { name: string; hasOrg: boolean }) {
  const router = useRouter();
  const [orgName, setOrgName] = useState("");
  const [link, setLink] = useState("");
  const [error, setError] = useState("");
  const [linkError, setLinkError] = useState("");
  const [pending, setPending] = useState(false);

  async function create(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/orgs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: orgName }),
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) throw new Error(data.error || "The organization could not be created.");
      router.replace("/organization?created=1");
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The organization could not be created.");
      setPending(false);
    }
  }

  function openInvite(event: FormEvent) {
    event.preventDefault();
    const token = inviteTokenFrom(link);
    if (!token) {
      setLinkError("Paste the full invite link you received, for example https://…/join/…");
      return;
    }
    router.push(`/join/${token}`);
  }

  async function signOut() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
    router.refresh();
  }

  return (
    <div className="auth-form">
      <header className="auth-head">
        <h2>{hasOrg ? "Create another organization" : `Welcome, ${name}`}</h2>
        <p>{hasOrg ? "You'll be its owner and can switch between organizations from the sidebar." : "Create an organization for your team, or join one with an invite link."}</p>
      </header>
      <form className="auth-form" onSubmit={(event) => void create(event)}>
        <label className="field">
          <span className="field-label">Organization name</span>
          <input
            className="text-input"
            required
            minLength={2}
            maxLength={80}
            autoFocus
            autoComplete="organization"
            placeholder="Company or team name"
            value={orgName}
            onChange={(event) => setOrgName(event.target.value)}
          />
        </label>
        {error ? <p className="warn" role="alert">{error}</p> : null}
        <button className="btn primary auth-submit" type="submit" disabled={pending || orgName.trim().length < 2}>
          {pending ? "Creating…" : "Create organization"}
        </button>
      </form>
      <div className="oauth-divider">or join an existing one</div>
      <form className="auth-form" onSubmit={openInvite}>
        <label className="field">
          <span className="field-label">Invite link</span>
          <input
            className="text-input"
            inputMode="url"
            placeholder="Paste the link from your invite"
            value={link}
            onChange={(event) => {
              setLink(event.target.value);
              setLinkError("");
            }}
          />
        </label>
        {linkError ? <p className="warn" role="alert">{linkError}</p> : null}
        <button className="btn auth-submit" type="submit" disabled={!link.trim()}>Open invite</button>
      </form>
      <p className="auth-fine">
        {hasOrg ? (
          <a href={WORKSPACE_HOME}>← Back to your workspace</a>
        ) : (
          <>Don&apos;t have an invite? Ask an admin of your organization to send you one. <button type="button" className="text-btn" onClick={() => void signOut()}>Sign out</button></>
        )}
      </p>
    </div>
  );
}
