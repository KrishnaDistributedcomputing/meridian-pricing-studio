"use client";

import { WORKSPACE_HOME } from "@/lib/safe-next";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AuthPanel } from "./auth-panel";

type Invite = { orgName: string; role: string };

export function JoinPanel({
  token,
  invite,
  signedInAs,
  alreadyMember,
}: {
  token: string;
  invite: Invite | null;
  signedInAs: string | null;
  alreadyMember: boolean;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  if (!invite) {
    return (
      <div className="auth-form">
        <header className="auth-head">
          <h2>This invite isn&apos;t valid</h2>
          <p>It may have expired, been used already or been revoked. Invite links work once and last 14 days. Ask the person who invited you for a new link.</p>
        </header>
        <a className="btn primary auth-submit" href={signedInAs ? WORKSPACE_HOME : "/login"}>{signedInAs ? "Go to your workspace" : "Sign in"}</a>
      </div>
    );
  }

  const roleText = invite.role === "admin" ? "an admin" : "a member";

  if (!signedInAs) {
    return <AuthPanel initialMode="create" next={`/join/${token}`} invite={{ token, orgName: invite.orgName, role: invite.role }} />;
  }

  async function accept() {
    setPending(true);
    setError("");
    try {
      const response = await fetch(`/api/invites/${encodeURIComponent(token)}/accept`, { method: "POST" });
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) throw new Error(data.error || "The invite could not be accepted.");
      router.replace(WORKSPACE_HOME);
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The invite could not be accepted.");
      setPending(false);
    }
  }

  async function switchAccount() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.refresh();
  }

  return (
    <div className="auth-form">
      <header className="auth-head">
        <h2>Join {invite.orgName}</h2>
        <p>
          {alreadyMember ? `You're already a member of ${invite.orgName}.` : `You've been invited as ${roleText}.`}
        </p>
      </header>
      <div className="join-account">
        <span className="join-account-label">Signed in as</span>
        <strong>{signedInAs}</strong>
      </div>
      {error ? <p className="warn" role="alert">{error}</p> : null}
      <button className="btn primary auth-submit" type="button" disabled={pending} onClick={() => void accept()}>
        {pending ? "Opening…" : alreadyMember ? `Open ${invite.orgName}` : `Join ${invite.orgName}`}
      </button>
      <p className="auth-fine">
        Not you, or want to join with a different account?{" "}
        <button type="button" className="text-btn" onClick={() => void switchAccount()}>Sign out</button>
      </p>
    </div>
  );
}
