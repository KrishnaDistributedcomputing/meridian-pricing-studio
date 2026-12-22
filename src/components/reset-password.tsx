"use client";

import { WORKSPACE_HOME } from "@/lib/safe-next";
import { useRouter, useSearchParams } from "next/navigation";
import { FormEvent, useState } from "react";
import { passwordsMatch } from "@/lib/account-policy";
import { PasswordFields } from "./credential-hints";

export function ResetPassword() {
  const router = useRouter();
  const params = useSearchParams();
  const token = params.get("token") ?? "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!passwordsMatch(password, confirm)) {
      setError("Passwords don't match.");
      return;
    }
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token, password, confirm }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error || "This reset link is no longer valid.");
      router.replace(WORKSPACE_HOME);
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "This reset link is no longer valid.");
    } finally {
      setPending(false);
    }
  }

  if (!token) {
    return (
      <div className="page narrow">
        <div className="kicker">Account</div>
        <h1>This reset link is missing.</h1>
        <p className="muted">Request a new one from the sign-in screen. An administrator can also issue a link from Admin.</p>
        <a className="btn primary" href="/login?mode=forgot">Forgot password</a>
      </div>
    );
  }

  return (
    <div className="page narrow">
      <div className="kicker">Account</div>
      <h1>Choose a new password.</h1>
      <p className="muted">This link works once and expires 30 minutes after it was issued.</p>
      <form className="card pad stack" onSubmit={(event) => void onSubmit(event)}>
        <PasswordFields username="" password={password} confirm={confirm} onPassword={setPassword} onConfirm={setConfirm} />
        {error ? <p className="warn">{error}</p> : null}
        <button className="btn primary" type="submit" disabled={pending}>{pending ? "Saving…" : "Update password"}</button>
      </form>
    </div>
  );
}
