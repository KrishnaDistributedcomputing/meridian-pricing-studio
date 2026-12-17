"use client";

import { useId, useState } from "react";
import { passwordRules, passwordStrength, passwordsMatch, usernameRules, type PolicyRule } from "@/lib/account-policy";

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
