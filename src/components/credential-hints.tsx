"use client";

import { useId, useState } from "react";
import { passwordRules, passwordStrength, passwordsMatch, usernameRules, type PolicyRule } from "@/lib/account-policy";

export function RuleList({ rules }: { rules: PolicyRule[] }) {
  return (
    <ul className="check-list">
      {rules.map((rule) => (
        <li key={rule.id} className={rule.pass ? "pass" : ""}>
          <span aria-hidden="true">{rule.pass ? "✓" : "○"}</span>
          <span>{rule.label}</span>
        </li>
      ))}
    </ul>
  );
}

export function PasswordFields({
  username,
  password,
  confirm,
  onPassword,
  onConfirm,
}: {
  username: string;
  password: string;
  confirm: string;
  onPassword: (value: string) => void;
  onConfirm: (value: string) => void;
}) {
  const labelId = useId();
  const [visible, setVisible] = useState(false);
  const rules = passwordRules(password, username).filter((rule) => username.trim() || rule.id !== "username");
  const strength = passwordStrength(password, username);
  const type = visible ? "text" : "password";
  return (
    <div className="stack">
      <div className="field">
        <span className="field-label" id={labelId}>Password</span>
        <span className="secret-row">
          <input className="text-input" type={type} autoComplete="new-password" aria-labelledby={labelId} value={password} onChange={(event) => onPassword(event.target.value)} />
          <button className="btn quiet" type="button" aria-pressed={visible} onClick={() => setVisible((current) => !current)}>
            {visible ? "Hide" : "Show"}
          </button>
        </span>
      </div>
      <div className="strength">
        <div className="meter" aria-hidden="true"><i style={{ width: `${Math.round(strength.score * 100)}%` }} /></div>
        <span className="muted">{strength.label}</span>
      </div>
      <RuleList rules={rules} />
      <label className="field">
        <span className="field-label">Confirm password</span>
        <input className="text-input" type={type} autoComplete="new-password" value={confirm} onChange={(event) => onConfirm(event.target.value)} />
      </label>
      <RuleList rules={[{ id: "match", label: "Passwords match", pass: passwordsMatch(password, confirm) }]} />
    </div>
  );
}

export function UsernameHints({ username }: { username: string }) {
  return <RuleList rules={usernameRules(username)} />;
}
