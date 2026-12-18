/**
 * Browser-only memory of where someone was working: the customer they last chose and the
 * sheets they last opened. It lets the sidebar take them straight back in one click.
 * Scoped per organization so switching organization never shows another org's names.
 */
export type RecentRef = { id: string; name: string };

const EVENT = "meridian-recent";
const MAX_SHEETS = 3;

const ACTIVE_ORG = "meridian-active-org";

/** The shell records the signed-in organization so pages can scope what they remember. */
export function setActiveOrg(org: string | null): void {
  if (typeof window === "undefined") return;
  try {
    if (org) window.localStorage.setItem(ACTIVE_ORG, org);
    else window.localStorage.removeItem(ACTIVE_ORG);
  } catch {
    // Ignore storage errors.
  }
}

function activeOrg(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(ACTIVE_ORG) ?? "";
  } catch {
    return "";
  }
}

function key(kind: "customer" | "sheets", org = activeOrg()): string {
  return `meridian-${kind}:${org || "none"}`;
}

function read<T>(name: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(name);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(name: string, value: unknown): void {
  if (typeof window === "undefined") return;
  try {
    if (value == null) window.localStorage.removeItem(name);
    else window.localStorage.setItem(name, JSON.stringify(value));
    window.dispatchEvent(new Event(EVENT));
  } catch {
    // Storage can be full or disabled; the shortcut is a convenience only.
  }
}

function valid(value: unknown): value is RecentRef {
  return Boolean(value) && typeof (value as RecentRef).id === "string" && typeof (value as RecentRef).name === "string";
}

export function currentCustomer(org?: string): RecentRef | null {
  const value = read<unknown>(key("customer", org), null);
  return valid(value) ? value : null;
}

export function setCurrentCustomer(customer: RecentRef | null): void {
  write(key("customer"), customer ? { id: customer.id, name: customer.name } : null);
}

export function recentSheets(org?: string): RecentRef[] {
  const value = read<unknown>(key("sheets", org), []);
  return Array.isArray(value) ? value.filter(valid).slice(0, MAX_SHEETS) : [];
}

export function rememberSheet(sheet: RecentRef): void {
  const rest = recentSheets().filter((item) => item.id !== sheet.id);
  write(key("sheets"), [{ id: sheet.id, name: sheet.name || "Untitled sheet" }, ...rest].slice(0, MAX_SHEETS));
}

export function forgetSheet(id: string): void {
  write(key("sheets"), recentSheets().filter((item) => item.id !== id));
}

/** Calls `listener` whenever the remembered customer or sheets change, in this tab or another. */
export function onRecentChange(listener: () => void): () => void {
  window.addEventListener(EVENT, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(EVENT, listener);
    window.removeEventListener("storage", listener);
  };
}
