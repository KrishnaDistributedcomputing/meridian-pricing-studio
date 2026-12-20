"use client";

import { useSyncExternalStore } from "react";
import { createDisplayFormat, parseDisplay, type DisplayPreferences } from "./display-format";

const key = "meridian-display-v1";
const change = "meridian-display-change";
let unsaved: string | null = null;

function subscribe(refresh: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === key || event.key === null) {
      unsaved = null;
      refresh();
    }
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(change, refresh);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(change, refresh);
  };
}

function readRaw() {
  if (unsaved !== null) return unsaved;
  try {
    return window.localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

export function saveDisplay(settings: DisplayPreferences | null) {
  const raw = settings ? JSON.stringify(settings) : "";
  try {
    if (settings) window.localStorage.setItem(key, raw);
    else window.localStorage.removeItem(key);
    unsaved = null;
  } catch {
    unsaved = raw;
  }
  window.dispatchEvent(new Event(change));
  return unsaved === null;
}

// Use UTC and defaults for both SSR and initial hydration. The client shares
// the expensive Intl formatters across all money cells in the same table.
const serverFormat = createDisplayFormat();
let cached: { raw: string; format: ReturnType<typeof createDisplayFormat> } | undefined;

function snapshot() {
  const raw = readRaw();
  if (cached?.raw !== raw) {
    const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    cached = { raw, format: createDisplayFormat(parseDisplay(raw), deviceZone) };
  }
  return cached.format;
}

export function useDisplayFormat() {
  return useSyncExternalStore(subscribe, snapshot, () => serverFormat);
}
