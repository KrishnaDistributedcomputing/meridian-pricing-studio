"use client";

import { useId, useState } from "react";
import { passwordError, passwordRules, passwordStrength, passwordsMatch, usernameError, usernameRules, type PolicyRule } from "@/lib/account-policy";

export function RuleList({ rules, columns = false, neutral = false }: { rules: PolicyRule[]; columns?: boolean; neutral?: boolean }) {
  return (
    <ul className={columns ? "rule-list rule-list-cols" : "rule-list"}>
      {rules.map((rule) => {
        const pass = !neutral && rule.pass;
        return (
          <li key={rule.id} className={pass ? "pass" : ""}>
            <span className="rule-mark" aria-hidden="true">{pass ? "✓" : "○"}</span>
            <span>{rule.label}<span className="sr-only">{pass ? " (met)" : " (not met)"}</span></span>
          </li>
        );
      })}
    </ul>
  );
}

export function PasswordFields({
  username,
  password,
  confirm,
  onPassword,
  onConfirm,
  label = "Password",
}: {
  username: string;
  password: string;
  confirm: string;
  onPassword: (value: string) => void;
  onConfirm: (value: string) => void;
  label?: string;
}) {
  const labelId = useId();
  const [visible, setVisible] = useState(false);
  const rules = passwordRules(password, username).filter((rule) => username.trim() || rule.id !== "username");
  const strength = passwordStrength(password, username);
  const type = visible ? "text" : "password";
  return (
    <div className="stack">
      <div className="field">
        <span className="field-label" id={labelId}>{label}</span>
        <span className="secret-row">
          <input className="text-input" type={type} autoComplete="new-password" aria-labelledby={labelId} value={password} onChange={(event) => onPassword(event.target.value)} />
          <button className="btn quiet" type="button" aria-pressed={visible} onClick={() => setVisible((current) => !current)}>
            {visible ? "Hide" : "Show"}
          </button>
        </span>
      </div>
      <div className="strength">
        <div className="meter" aria-hidden="true" data-level={strength.label === "Strong" || strength.label === "Good" ? "strong" : strength.label === "Fair" ? "fair" : "weak"}><i style={{ width: `${Math.round(strength.score * 100)}%` }} /></div>
        <span className="muted strength-label">{strength.label}</span>
      </div>
      <RuleList rules={rules} columns neutral={password.length === 0} />
      <label className="field">
        <span className="field-label">Confirm {label.toLowerCase()}</span>
        <input className="text-input" type={type} autoComplete="new-password" value={confirm} onChange={(event) => onConfirm(event.target.value)} />
      </label>
      {confirm ? <RuleList rules={[{ id: "match", label: "Passwords match", pass: passwordsMatch(password, confirm) }]} /> : null}
    </div>
  );
}

export function UsernameHints({ username }: { username: string }) {
  return <RuleList rules={usernameRules(username)} />;
}

/**
 * One-line guidance for sign-up: the rule summary until the person types, then the first
 * thing to fix, then a check once it is valid. Replaces the full rule checklists there.
 */
function FieldHint({ id, value, error, idle, okText, touched }: { id: string; value: string; error: string | null; idle: string; okText: string; touched: boolean }) {
  // While typing, what's missing shows in grey; it turns red once the person leaves the field.
  const state = !value ? "idle" : error ? (touched ? "error" : "pending") : "ok";
  return (
    <p id={id} className={`field-hint hint-${state}`} aria-live="polite">
      {state === "ok" ? <span aria-hidden="true">✓ </span> : null}
      {state === "idle" ? idle : state === "ok" ? okText : error}
    </p>
  );
}

export function UsernameField({ value, onChange, autoFocus, error, inputRef }: { value: string; onChange: (value: string) => void; autoFocus?: boolean; error?: string | null; inputRef?: React.Ref<HTMLInputElement> }) {
  const hintId = useId();
  const [touched, setTouched] = useState(false);
  const problem = value ? usernameError(value) : null;
  return (
    <label className="field">
      <span className="field-label">Username</span>
      <input
        ref={inputRef}
        className="text-input"
        name="username"
        required
        autoFocus={autoFocus}
        autoCapitalize="none"
        spellCheck={false}
        autoComplete="username"
        aria-invalid={Boolean(error || (touched && problem)) || undefined}
        aria-describedby={hintId}
        value={value}
        onBlur={() => setTouched(true)}
        onChange={(event) => onChange(event.target.value)}
      />
      <FieldHint id={hintId} value={value} error={problem} touched={touched} idle="4–32 characters: lowercase letters, numbers, dots, dashes or underscores." okText="Looks good." />
    </label>
  );
}

export function NewPasswordField({ value, username, onChange, inputRef }: { value: string; username: string; onChange: (value: string) => void; inputRef?: React.Ref<HTMLInputElement> }) {
  const hintId = useId();
  const inputId = useId();
  const [visible, setVisible] = useState(false);
  const [touched, setTouched] = useState(false);
  const problem = value ? passwordError(value, username) : null;
  const strength = passwordStrength(value, username);
  const level = strength.label === "Strong" || strength.label === "Good" ? "strong" : strength.label === "Fair" ? "fair" : "weak";
  return (
    <div className="field">
      <label className="field-label" htmlFor={inputId}>Password</label>
      <div className="auth-password">
        <input
          ref={inputRef}
          id={inputId}
          className="text-input"
          name="new-password"
          required
          type={visible ? "text" : "password"}
          autoComplete="new-password"
          aria-invalid={Boolean(touched && problem) || undefined}
          aria-describedby={hintId}
          value={value}
          onBlur={() => setTouched(true)}
          onChange={(event) => onChange(event.target.value)}
        />
        <button type="button" className="auth-reveal" aria-pressed={visible} aria-controls={inputId} onClick={() => setVisible((current) => !current)}>
          {visible ? "Hide" : "Show"}
        </button>
      </div>
      {value ? <div className="meter compact" aria-hidden="true" data-level={level}><i style={{ width: `${Math.max(8, Math.round(strength.score * 100))}%` }} /></div> : null}
      <FieldHint id={hintId} value={value} error={problem} touched={touched} idle="At least 12 characters with upper and lower case, a number and a symbol." okText={strength.label === "Strong" ? "Strong password." : "Good password. Longer is even stronger."} />
    </div>
  );
}
