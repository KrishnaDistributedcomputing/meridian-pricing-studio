"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { clearPreviousFormats, DisplayContext, FormatProfileContext, type FormatProfile } from "@/lib/display-client";
import { CURRENCIES } from "@/lib/pricing/types";
import { createDisplayFormat, defaultDisplay, parseDisplay, type DisplayPreferences } from "@/lib/display-format";
import { invalidateSession, readSession, sessionEvent } from "@/lib/session-client";

type Profile = Pick<FormatProfile, "username" | "hasPreferences" | "status"> & { settings: DisplayPreferences };
type Edit = { change: Partial<DisplayPreferences>; importPrevious: boolean };
const initial: Profile = { status: "loading", settings: defaultDisplay, hasPreferences: false };

const guestKey = "meridian-guest-currency";
function guestSettings() {
  try {
    const raw = window.localStorage.getItem(guestKey);
    const currency = CURRENCIES.find(code=>code===raw);
    if(currency) return { settings: {...defaultDisplay, currency}, hasPreferences:true };
  } catch { /* Use the default when storage is unavailable. */ }
  return { settings:defaultDisplay, hasPreferences:false };
}

export function DisplayProvider({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState(initial);
  const [zone, setZone] = useState("UTC");
  const controls = useRef<Pick<FormatProfile, "update" | "reload"> | null>(null);
  const format = useMemo(() => createDisplayFormat(profile.settings, zone), [profile.settings, zone]);

  useEffect(() => {
    const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    setZone(deviceZone);
    let confirmed = initial;
    let generation = 0;
    let writing = false;
    let queued: Edit | null = null;
    let refreshAfterSave = false;
    let channel: BroadcastChannel | undefined;
    try { channel = new BroadcastChannel(sessionEvent); } catch { /* Focus refresh is sufficient. */ }

    async function reload(fresh = true) {
      if (writing) { refreshAfterSave = true; return; }
      const request = ++generation;
      try {
        const user = await readSession(fresh);
        if (request !== generation) return;
        confirmed = user?.username ? {
          username: user.username, hasPreferences: !!user.displayPreferences, status: "ready",
          settings: user.displayPreferences ? parseDisplay(JSON.stringify(user.displayPreferences))
            : { ...defaultDisplay, timeZone: deviceZone },
        } : { ...initial, ...guestSettings(), status: "signedOut" };
        setProfile(confirmed);
      } catch {
        if (request === generation) setProfile({ ...confirmed, status: "loadError" });
      }
    }

    function accountChanged() {
      confirmed = initial;
      setProfile(initial);
      queued = null;
      writing = refreshAfterSave = false;
      void reload();
    }

    function sessionChanged() {
      channel?.postMessage("account");
      accountChanged();
    }

    // Serialize writes. A slow response must never replace a more recent selection.
    async function flush() {
      if (writing) return;
      writing = true;
      const request = ++generation;
      try {
        while (queued) {
          const edit = queued;
          queued = null;
          const response = await fetch("/api/auth/formats", {
            method: "PATCH", headers: { "content-type": "application/json" }, keepalive: true,
            body: JSON.stringify({ username: confirmed.username, deviceZone, ...edit }),
          });
          if (request !== generation) return;
          if (response.status === 401 || response.status === 409) {
            accountChanged();
            return;
          }
          if (!response.ok) throw new Error("Save failed.");
          const saved = await response.json();
          if (request !== generation) return;
          confirmed = { ...confirmed, settings: parseDisplay(JSON.stringify(saved.displayPreferences)), hasPreferences: true, status: "saved" };
          if (edit.importPrevious) clearPreviousFormats();
        }
        setProfile(confirmed);
      } catch {
        if (request !== generation) return;
        queued = null;
        setProfile({ ...confirmed, status: "saveError" });
      } finally {
        if (request === generation) {
          writing = false;
          invalidateSession();
          channel?.postMessage("formats");
          if (refreshAfterSave) {
            refreshAfterSave = false;
            void reload();
          }
        }
      }
    }

    controls.current = {
      reload: () => void reload(),
      update(change, importPrevious = false) {
        if (!confirmed.username) {
          if (confirmed.status === "signedOut" && change.currency && CURRENCIES.includes(change.currency)) {
            try { localStorage.setItem(guestKey, change.currency); } catch { /* Session only. */ }
            confirmed = { ...confirmed, hasPreferences:true, settings: { ...defaultDisplay, currency: change.currency } };
            setProfile(confirmed);
            channel?.postMessage("formats");
          }
          return;
        }
        queued = { change: { ...queued?.change, ...change }, importPrevious };
        setProfile(prev => ({ ...prev, settings: { ...prev.settings, ...change }, status: "saving" }));
        void flush();
      },
    };

    const resume = () => { if (document.visibilityState === "visible") void reload(); };
    if (channel) channel.onmessage = (e) => e.data === "account" ? accountChanged() : void reload();
    window.addEventListener(sessionEvent, sessionChanged);
    window.addEventListener("focus", resume);
    window.addEventListener("online", resume);
    const timer = window.setInterval(() => { if (confirmed.username) resume(); }, 60_000);
    void reload(false);
    return () => {
      ++generation;
      controls.current = null;
      channel?.close();
      window.clearInterval(timer);
      window.removeEventListener(sessionEvent, sessionChanged);
      window.removeEventListener("focus", resume);
      window.removeEventListener("online", resume);
    };
  }, []);

  return (
    <FormatProfileContext.Provider value={{
      ...profile,
      reload: () => controls.current?.reload(),
      update: (change, importPrevious) => controls.current?.update(change, importPrevious),
    }}>
      <DisplayContext.Provider value={format}>{children}</DisplayContext.Provider>
    </FormatProfileContext.Provider>
  );
}
