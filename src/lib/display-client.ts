"use client";

import { createContext, useContext } from "react";
import { createDisplayFormat, type DisplayPreferences } from "./display-format";

// Static pages, the offline demo and signed-out visitors all have safe defaults.
export const DisplayContext = createContext(createDisplayFormat());

export function useDisplayFormat() {
  return useContext(DisplayContext);
}

export type FormatProfile = {
  username?: string;
  hasPreferences: boolean;
  status: "loading" | "ready" | "saving" | "saved" | "loadError" | "saveError" | "signedOut";
  update: (change: Partial<DisplayPreferences>, importPrevious?: boolean) => void;
  reload: () => void;
};

export const FormatProfileContext = createContext<FormatProfile | null>(null);

export function useFormatProfile() {
  return useContext(FormatProfileContext);
}

// The old key had no owner. Offer to import it once, only from Settings.
const oldKey = "meridian-display-v1";
export function previousFormats() {
  try { return window.localStorage.getItem(oldKey); } catch { return null; }
}

export function clearPreviousFormats() {
  try { window.localStorage.removeItem(oldKey); } catch { /* The profile is authoritative. */ }
}
