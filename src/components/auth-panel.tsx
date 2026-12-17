"use client";

import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import { passwordsMatch } from "@/lib/account-policy";
import { safeNext } from "@/lib/safe-next";
import { PasswordFields, UsernameHints } from "./credential-hints";

export type AuthMode = "sign-in" | "create" | "forgot";

export function AuthPanel({
  initialMode = "sign-in",
  next,
  heading = true,
  sso,
  onMode,
}: {
  initialMode?: AuthMode;
  next?: string;
  heading?: boolean;
  sso?: string | null;
  onMode?: (mode: AuthMode) => void;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [locked, setLocked] = useState(false);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    void fetch("/api/auth/status")
      .then((response) => response.json())
      .then((data: { loginAvailable?: boolean }) => setLocked(!data.loginAvailable))
      .catch(() => setLocked(false));
  }, []);

  function choose(nextMode: AuthMode) {
    setMode(nextMode);
    setError("");
    setNotice("");
    onMode?.(nextMode);
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError("");
    setNotice("");
    try {
      if (mode === "forgot") {
        const response = await fetch("/api/auth/forgot-password", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ username }),
        });
        const data = (await response.json()) as { message?: string; error?: string };
        if (!response.ok) throw new Error(data.error || "Could not start a reset");
        setNotice(data.message || "If an account matches, a reset link is on its way.");
        return;
      }
      if (mode === "create" && !passwordsMatch(password, confirm)) {
        throw new Error("Passwords don't match.");
      }
      const response = await fetch(mode === "create" ? "/api/auth/register" : "/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(
          mode === "create"
            ? { username, password, confirm, displayName, email }
            : { username, password },
        ),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error || "That didn't work");
      router.replace(safeNext(next));
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "That didn't work");
    } finally {
      setPending(false);
    }
  }

  const title = mode === "create" ? "Create account" : mode === "forgot" ? "Reset password" : "Sign in";

  return (
    <form className="stack" onSubmit={(event) => void onSubmit(event)}>
      <div className="segmented" role="tablist" aria-label="Account">
        <button type="button" role="tab" aria-selected={mode === "sign-in"} className={mode === "sign-in" ? "on" : ""} onClick={() => choose("sign-in")}>
          Sign in
        </button>
        <button type="button" role="tab" aria-selected={mode === "create"} className={mode === "create" ? "on" : ""} onClick={() => choose("create")}>
          Create account
        </button>
      </div>
      {heading ? <h2>{title}</h2> : null}
      {mode !== "forgot" ? <OauthButtons next={next} sso={sso} /> : null}
      {mode !== "forgot" ? <div className="oauth-divider">or</div> : null}
      {locked && mode !== "forgot" ? (
        <p>Accounts stay locked until an administrator configures the initial access secret.</p>
      ) : (
      <>
          <label className="field">
            <span className="field-label">{mode === "forgot" ? "Username or email" : "Username"}</span>
            <input
              className="text-input"
              autoComplete={mode === "create" ? "username" : "username"}
              value={username}
              onChange={(event) => setUsername(event.target.value)}
            />
          </label>
          {mode === "create" ? <UsernameHints username={username} /> : null}
          {mode === "create" ? (
            <>
              <label className="field">
                <span className="field-label">Display name, optional</span>
                <input className="text-input" autoComplete="name" value={displayName} onChange={(event) => setDisplayName(event.target.value)} />
              </label>
              <label className="field">
                <span className="field-label">Email, optional</span>
                <input className="text-input" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} />
              </label>
            </>
          ) : null}
          {mode === "create" ? (
            <PasswordFields username={username} password={password} confirm={confirm} onPassword={setPassword} onConfirm={setConfirm} />
          ) : null}
          {mode === "sign-in" ? (
            <label className="field">
              <span className="field-label">Password</span>
              <input className="text-input" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} />
            </label>
          ) : null}
          {mode === "sign-in" ? (
            <button className="text-btn" type="button" onClick={() => choose("forgot")}>
              Forgot password?
            </button>
          ) : null}
          {mode === "forgot" ? (
            <p className="muted">If mail is configured and the account has an email address, Meridian sends a one-time link. It expires in 30 minutes. An administrator can also issue a link from Admin.</p>
          ) : null}
          {error ? <p className="warn">{error}</p> : null}
          {notice ? <p className="good">{notice}</p> : null}
          <button className="btn primary" type="submit" disabled={pending}>
            {pending ? "Working…" : mode === "create" ? "Create account" : mode === "forgot" ? "Send reset link" : "Continue"}
          </button>
          {mode === "forgot" ? (
            <button className="text-btn" type="button" onClick={() => choose("sign-in")}>
              Back to sign in
            </button>
          ) : null}
      </>
      )}
    </form>
  );
}

function OauthButtons({ next, sso }: { next?: string; sso?: string | null }) {
  const [ready, setReady] = useState<{ google: boolean; microsoft: boolean } | null>(null);
  useEffect(() => {
    void fetch("/api/auth/providers")
      .then((response) => response.json())
      .then((data: { google?: boolean; microsoft?: boolean }) => setReady({ google: Boolean(data.google), microsoft: Boolean(data.microsoft) }))
      .catch(() => setReady({ google: false, microsoft: false }));
  }, []);
  const destination = encodeURIComponent(safeNext(next));
  return (
    <div className="oauth-stack">
      <OauthLink provider="google" href={`/api/auth/google?next=${destination}`} configured={ready ? ready.google : null} highlight={sso === "google"} />
      <OauthLink provider="microsoft" href={`/api/auth/microsoft?next=${destination}`} configured={ready ? ready.microsoft : null} highlight={sso === "microsoft"} />
      {sso === "failed" ? <p className="oauth-note">Google or Microsoft could not complete sign-in. Try again, or use your username.</p> : null}
      {sso === "locked" ? <p className="oauth-note">Accounts stay locked until the initial access secret is configured.</p> : null}
    </div>
  );
}

function OauthLink({
  provider,
  href,
  configured,
  highlight,
}: {
  provider: "google" | "microsoft";
  href: string;
  configured: boolean | null;
  highlight: boolean;
}) {
  const label = provider === "google" ? "Continue with Google" : "Continue with Microsoft";
  const showNote = configured !== true || highlight;
  return (
    <>
      <a className="oauth-btn" href={href} title={showNote ? setupNote(provider) : label}>
        {provider === "google" ? <GoogleMark /> : <MicrosoftMark />}
        <span>{label}</span>
        {configured !== true ? <span className="oauth-badge">Setup</span> : null}
      </a>
      {showNote ? <p className="oauth-note">{setupNote(provider)}</p> : null}
    </>
  );
}

function setupNote(provider: "google" | "microsoft"): string {
  if (provider === "google") {
    return "Not connected yet. Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and APP_ORIGIN. Register the callback {APP_ORIGIN}/api/auth/callback/google in Google Cloud, then add those variables in Vercel or under Apps > App Secrets.";
  }
  return "Not connected yet. Set MICROSOFT_CLIENT_ID, MICROSOFT_CLIENT_SECRET, and APP_ORIGIN. MICROSOFT_TENANT_ID is optional and defaults to common. Register the callback {APP_ORIGIN}/api/auth/callback/microsoft in Microsoft Entra, then add those variables in Vercel or under Apps > App Secrets.";
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.3 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 8 3.1l5.7-5.7C34.2 6.1 29.4 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.2-.1-2.3-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 16 19 12 24 12c3.1 0 5.8 1.2 8 3.1l5.7-5.7C34.2 6.1 29.4 4 24 4 16.3 4 9.6 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 10-2 13.6-5.2l-6.3-5.3C29.2 35.1 26.7 36 24 36c-5.3 0-9.7-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4 5.6l6.3 5.3C39.2 35.9 44 30.5 44 24c0-1.2-.1-2.3-.4-3.5z" />
    </svg>
  );
}

function MicrosoftMark() {
  return (
    <svg viewBox="0 0 21 21" aria-hidden="true">
      <rect x="1" y="1" width="9" height="9" fill="#f25022" />
      <rect x="11" y="1" width="9" height="9" fill="#7fba00" />
      <rect x="1" y="11" width="9" height="9" fill="#00a4ef" />
      <rect x="11" y="11" width="9" height="9" fill="#ffb900" />
    </svg>
  );
}
