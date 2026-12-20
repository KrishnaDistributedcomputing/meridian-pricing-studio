"use client";

import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useRef, useState } from "react";
import { passwordError, usernameError } from "@/lib/account-policy";
import { safeNext } from "@/lib/safe-next";
import { forgetSession } from "@/lib/session-client";
import { NewPasswordField, UsernameField } from "./credential-hints";
import { usernameFromEmail } from "@/lib/signup";

export type AuthMode = "sign-in" | "create" | "forgot";

export function AuthPanel({
  initialMode = "sign-in",
  next,
  heading = true,
  sso,
  onMode,
  invite,
}: {
  initialMode?: AuthMode;
  next?: string;
  heading?: boolean;
  sso?: string | null;
  onMode?: (mode: AuthMode) => void;
  /** Signing in or creating an account from an invite link joins that organization. */
  invite?: { token: string; orgName: string; role: string };
}) {
  const router = useRouter();
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [email, setEmail] = useState("");
  const [organization, setOrganization] = useState("");
  const [usernameEdited, setUsernameEdited] = useState(false);
  const orgRef = useRef<HTMLInputElement>(null);
  const usernameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [locked, setLocked] = useState(false);
  const [pending, setPending] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    void fetch("/api/auth/status")
      .then((response) => response.json())
      .then((data: { loginAvailable?: boolean }) => setLocked(!data.loginAvailable))
      .catch(() => setLocked(false));
  }, []);

  // A message about the last attempt is stale as soon as the person edits a field.
  useEffect(() => {
    setError("");
  }, [organization, email, username, password]);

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
      if (mode !== "create" && (!username.trim() || !password)) throw new Error("Enter your username and password.");
      if (mode === "create") {
        // Check here first so the person is taken straight to the field to fix.
        const problem: [string | null, React.RefObject<HTMLInputElement | null>][] = [
          [!invite && organization.trim().length < 2 ? "Name your organization (at least 2 characters)." : null, orgRef],
          [email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ? "Enter a valid email address, or leave it blank." : null, emailRef],
          [usernameError(username), usernameRef],
          [passwordError(password, username), passwordRef],
        ];
        const first = problem.find(([message]) => message);
        if (first) {
          first[1].current?.focus();
          throw new Error(first[0] as string);
        }
      }
      const response = await fetch(mode === "create" ? "/api/auth/register" : "/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(
          mode === "create"
            ? { username, password, confirm: password, displayName: "", email, ...(invite ? { invite: invite.token } : { organization }) }
            : { username, password },
        ),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error || "That didn't work");
      if (invite && mode === "sign-in") {
        // An existing account accepts the invite right after signing in.
        const accepted = await fetch(`/api/invites/${encodeURIComponent(invite.token)}/accept`, { method: "POST" });
        if (!accepted.ok) {
          const reason = (await accepted.json().catch(() => ({}))) as { error?: string };
          router.refresh();
          throw new Error(reason.error || "Signed in, but the invite could not be accepted.");
        }
      }
      forgetSession();
      router.replace(invite ? "/overview" : safeNext(next));
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "That didn't work.");
    } finally {
      setPending(false);
    }
  }

  const title = invite
    ? mode === "create" ? `Join ${invite.orgName}` : mode === "forgot" ? "Reset your password" : `Sign in to join ${invite.orgName}`
    : mode === "create" ? "Create your organization" : mode === "forgot" ? "Reset your password" : "Sign in to Meridian";
  const subtitle = invite
    ? mode === "forgot" ? "Enter your username or email and we'll send a one-time reset link." : `You've been invited as ${invite.role === "admin" ? "an admin" : "a member"}. ${mode === "create" ? "Create your account to accept." : "Sign in with your existing account to accept."}`
    : mode === "create" ? "Start a private workspace for your team. Invite colleagues once you're in."
    : mode === "forgot" ? "Enter your username or email and we'll send a one-time reset link."
    : "Welcome back. Pick up where you left off.";
  const submitLabel = mode === "create" ? (invite ? `Create account and join` : "Create organization") : mode === "forgot" ? "Send reset link" : "Sign in";
  const pendingLabel = mode === "create" ? "Setting up…" : mode === "forgot" ? "Sending…" : "Signing in…";

  return (
    <form className="auth-form" onSubmit={(event) => void onSubmit(event)} noValidate aria-busy={pending}>
      {mode !== "forgot" ? (
        <div className="segmented auth-tabs" role="tablist" aria-label="Account">
          <button type="button" role="tab" aria-selected={mode === "sign-in"} className={mode === "sign-in" ? "on" : ""} onClick={() => choose("sign-in")}>
            Sign in
          </button>
          <button type="button" role="tab" aria-selected={mode === "create"} className={mode === "create" ? "on" : ""} onClick={() => choose("create")}>
            Create account
          </button>
        </div>
      ) : null}
      {heading ? (
        <header className="auth-head">
          <h2>{title}</h2>
          <p>{subtitle}</p>
        </header>
      ) : null}
      {mode !== "forgot" ? <OauthButtons next={next} sso={sso} /> : null}
      {locked && mode !== "forgot" ? (
        <p className="auth-locked" role="status">Sign-in isn't available yet. An administrator needs to finish setting up this workspace.</p>
      ) : (
      <>
          {mode === "create" ? (
            <>
              {!invite ? (
                <label className="field">
                  <span className="field-label">Organization name</span>
                  <input
                    ref={orgRef}
                    className="text-input"
                    name="organization"
                    required
                    autoFocus={heading}
                    maxLength={80}
                    autoComplete="organization"
                    placeholder="Company or team"
                    value={organization}
                    onChange={(event) => setOrganization(event.target.value)}
                  />
                </label>
              ) : null}
              <label className="field">
                <span className="field-label">Work email <em className="optional">for password resets</em></span>
                <input
                  ref={emailRef}
                  className="text-input"
                  type="email"
                  name="email"
                  autoFocus={heading && Boolean(invite)}
                  autoComplete="email"
                  placeholder="name@company.com"
                  value={email}
                  onChange={(event) => {
                    setEmail(event.target.value);
                    // Suggest a username from the email until the person types their own.
                    if (!usernameEdited) setUsername(usernameFromEmail(event.target.value));
                  }}
                />
              </label>
              <UsernameField
                inputRef={usernameRef}
                value={username}
                onChange={(value) => {
                  setUsername(value);
                  setUsernameEdited(true);
                }}
              />
              <NewPasswordField inputRef={passwordRef} value={password} username={username} onChange={setPassword} />
            </>
          ) : (
            <label className="field">
              <span className="field-label">{mode === "forgot" ? "Username or email" : "Username"}</span>
              <input
                className="text-input"
                name="username"
                required
                autoFocus={heading}
                autoCapitalize="none"
                spellCheck={false}
                autoComplete="username"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
              />
            </label>
          )}
          {mode === "sign-in" ? (
            <div className="field">
              <div className="auth-label-row">
                <label className="field-label" htmlFor="auth-password">Password</label>
                <button className="text-btn" type="button" onClick={() => choose("forgot")}>
                  Forgot password?
                </button>
              </div>
              <div className="auth-password">
                <input
                  id="auth-password"
                  className="text-input"
                  name="password"
                  required
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
                <button type="button" className="auth-reveal" aria-pressed={showPassword} aria-controls="auth-password" onClick={() => setShowPassword((value) => !value)}>
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
            </div>
          ) : null}
          {error ? <p className="warn" role="alert">{error}</p> : null}
          {notice ? <p className="good" role="status">{notice}</p> : null}
          <button className="btn primary auth-submit" type="submit" disabled={pending}>
            {pending ? pendingLabel : submitLabel}
          </button>
          {mode === "forgot" ? (
            <>
              <p className="auth-fine">The link works once and expires in 30 minutes. No email on file? An administrator can issue a link from Admin.</p>
              <button className="text-btn" type="button" onClick={() => choose("sign-in")}>
                ← Back to sign in
              </button>
            </>
          ) : null}
      </>
      )}
    </form>
  );
}

/** Only providers the server reports as configured are offered; setup steps live in Admin, not here. */
function OauthButtons({ next, sso }: { next?: string; sso?: string | null }) {
  const [ready, setReady] = useState<{ google: boolean; microsoft: boolean } | null>(null);
  useEffect(() => {
    void fetch("/api/auth/providers")
      .then((response) => response.json())
      .then((data: { google?: boolean; microsoft?: boolean }) => setReady({ google: Boolean(data.google), microsoft: Boolean(data.microsoft) }))
      .catch(() => setReady({ google: false, microsoft: false }));
  }, []);
  const destination = encodeURIComponent(safeNext(next));
  const note =
    sso === "failed" ? "Single sign-on didn't finish. Try again, or sign in with your username."
    : sso === "locked" ? "Sign-in isn't available yet. Ask your administrator to finish setup."
    : "";
  const any = Boolean(ready && (ready.google || ready.microsoft));
  if (!any && !note) return null;
  return (
    <>
      <div className="oauth-stack">
        {ready?.microsoft ? (
          <a className="oauth-btn" href={`/api/auth/microsoft?next=${destination}`}>
            <MicrosoftMark />
            <span>Continue with Microsoft</span>
          </a>
        ) : null}
        {ready?.google ? (
          <a className="oauth-btn" href={`/api/auth/google?next=${destination}`}>
            <GoogleMark />
            <span>Continue with Google</span>
          </a>
        ) : null}
        {note ? <p className="warn" role="alert">{note}</p> : null}
      </div>
      {any ? <div className="oauth-divider">or use your username</div> : null}
    </>
  );
}

/** Setup steps for administrators (shown in Admin, never on the public sign-in page). */
export function providerSetupNote(provider: "google" | "microsoft"): string {
  if (provider === "google") {
    return "Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and APP_ORIGIN in Vercel, and register {APP_ORIGIN}/api/auth/callback/google as a redirect URI in Google Cloud.";
  }
  return "Set MICROSOFT_CLIENT_ID, MICROSOFT_CLIENT_SECRET and APP_ORIGIN in Vercel (MICROSOFT_TENANT_ID is optional and defaults to common), and register {APP_ORIGIN}/api/auth/callback/microsoft as a redirect URI in Microsoft Entra ID.";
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

