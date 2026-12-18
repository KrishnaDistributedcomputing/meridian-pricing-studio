"use client";

import Link from "next/link";
import { forgetSession } from "@/lib/session-client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

export type ShellOrg = { id: string; name: string; role: string };
type OrgOption = { id: string; name: string; role: string };

const ROLE_LABEL: Record<string, string> = { owner: "Owner", admin: "Admin", member: "Member" };

export function orgInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? "?").slice(0, 2);
  return letters.toUpperCase();
}

/** Shows the organization in use and switches between the ones the person belongs to. */
export function OrgSwitcher({ org, onNavigate }: { org: ShellOrg; onNavigate?: () => void }) {
  const router = useRouter();
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [orgs, setOrgs] = useState<OrgOption[] | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setError("");
    void fetch("/api/orgs")
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error("Could not load organizations."))))
      .then((data: { orgs: OrgOption[] }) => setOrgs(data.orgs))
      .catch((reason: Error) => setError(reason.message));
    function close(event: MouseEvent) {
      if (event.target instanceof Node && wrap.current?.contains(event.target)) return;
      setOpen(false);
    }
    function key(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        button.current?.focus();
      }
    }
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", key);
    };
  }, [open]);

  async function choose(id: string) {
    if (id === org.id) {
      setOpen(false);
      return;
    }
    setBusy(id);
    setError("");
    try {
      const response = await fetch("/api/orgs/switch", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ orgId: id }),
      });
      if (!response.ok) throw new Error(((await response.json()) as { error?: string }).error || "Could not switch.");
      forgetSession();
      setOpen(false);
      onNavigate?.();
      // Pages show the previous organization's records; start again from the overview.
      router.replace("/overview");
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not switch.");
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="org-switcher" ref={wrap}>
      <button
        ref={button}
        type="button"
        className="org-switcher-btn"
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={`Organization: ${org.name}. Switch organization`}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="org-avatar" aria-hidden="true">{orgInitials(org.name)}</span>
        <span className="org-switcher-text">
          <strong>{org.name}</strong>
          <em>{ROLE_LABEL[org.role] ?? "Member"}</em>
        </span>
        <svg className="org-switcher-chevron" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M5 6.5 8 3.5l3 3M5 9.5l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open ? (
        <div className="org-menu">
          <p className="org-menu-label">Organizations</p>
          {orgs === null && !error ? <p className="org-menu-note">Loading…</p> : null}
          <ul>
            {(orgs ?? []).map((option) => (
              <li key={option.id}>
                <button type="button" aria-current={option.id === org.id ? "true" : undefined} disabled={Boolean(busy)} onClick={() => void choose(option.id)}>
                  <span className="org-avatar small" aria-hidden="true">{orgInitials(option.name)}</span>
                  <span className="org-menu-name">
                    {option.name}
                    <span className="org-menu-role">{busy === option.id ? "Switching…" : ROLE_LABEL[option.role] ?? ""}</span>
                  </span>
                  {option.id === org.id ? (
                    <svg className="org-check" viewBox="0 0 16 16" aria-label="Current organization">
                      <path d="M3.5 8.5l3 3 6-6.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  ) : null}
                </button>
              </li>
            ))}
          </ul>
          {error ? <p className="org-menu-note warn" role="alert">{error}</p> : null}
          <div className="org-menu-foot">
            <Link href="/organization" onClick={() => { setOpen(false); onNavigate?.(); }}>Organization settings</Link>
            <Link href="/welcome?new=1" onClick={() => { setOpen(false); onNavigate?.(); }}>+ Create organization</Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}
