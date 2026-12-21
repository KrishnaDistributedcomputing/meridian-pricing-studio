/**
 * The signed-in session as the browser sees it. Several components need it on the same page;
 * they share one request instead of each asking the server.
 */
export type ClientSession = {
  username?: string;
  displayName?: string;
  displayPreferences?: DisplayPreferences | null;
  role?: string;
  platformAdmin?: boolean;
  org?: { id: string; name: string; role: string | null; kind?: string } | null;
} | null;

import { useEffect, useState } from "react";
import type { DisplayPreferences } from "./display-format";
import { orgTerms, type OrgTerms } from "./org-terms";

const FRESH_MS = 30_000;
let cached: { at: number; value: Promise<ClientSession> } | null = null;

/** A failed read and a signed-out session are different states when editing a profile. */
export function readSession(fresh = false): Promise<ClientSession> {
  if (!fresh && cached && Date.now() - cached.at < FRESH_MS) return cached.value;
  const value = fetch("/api/auth/session", { cache: "no-store" })
    .then(async (response) => {
      if (!response.ok) throw new Error("Unable to read session.");
      const body = await response.json() as { user: ClientSession };
      return body.user ?? null;
    })
    .catch((error) => {
      if (cached?.value === value) cached = null;
      throw error;
    });
  cached = { at: Date.now(), value };
  return value;
}

export function loadSession(): Promise<ClientSession> {
  return readSession().catch(() => null);
}

export const sessionEvent = "meridian-session-change";

export function invalidateSession() {
  cached = null;
}

/** Call after signing in or out, or switching organization. */
export function forgetSession(): void {
  invalidateSession();
  if (typeof window !== "undefined") window.dispatchEvent(new Event(sessionEvent));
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
