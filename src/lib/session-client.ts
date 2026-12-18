/**
 * The signed-in session as the browser sees it. Several components need it on the same page;
 * they share one request instead of each asking the server.
 */
export type ClientSession = {
  username?: string;
  displayName?: string;
  role?: string;
  platformAdmin?: boolean;
  org?: { id: string; name: string; role: string | null; kind?: string } | null;
} | null;

import { useEffect, useState } from "react";
import { orgTerms, type OrgTerms } from "./org-terms";

const FRESH_MS = 30_000;
let cached: { at: number; value: Promise<ClientSession> } | null = null;

export function loadSession(): Promise<ClientSession> {
  if (cached && Date.now() - cached.at < FRESH_MS) return cached.value;
  const value = fetch("/api/auth/session")
    .then((response) => (response.ok ? (response.json() as Promise<{ user?: ClientSession }>) : null))
    .then((body) => body?.user ?? null)
    .catch(() => {
      cached = null;
      return null;
    });
  cached = { at: Date.now(), value };
  return value;
}

/** Call after signing in or out, or switching organization. */
export function forgetSession(): void {
  cached = null;
}

/** The words this organization uses for its records and tags (customers, business units, departments). */
export function useOrgTerms(): OrgTerms {
  const [terms, setTerms] = useState<OrgTerms>(() => orgTerms("partner"));
  useEffect(() => {
    let live = true;
    void loadSession().then((session) => {
      if (live) setTerms(orgTerms(session?.org?.kind));
    });
    return () => {
      live = false;
    };
  }, []);
  return terms;
}
