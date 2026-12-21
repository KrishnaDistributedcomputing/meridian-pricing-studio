import { formatMoney } from "@/lib/format";
import { REGIONS } from "@/lib/azure/regions";

export type DisplayLine = {
  service: string;
  label: string;
  region: string;
  sku: string;
  quantity: string | null;
  term: string;
  monthlyCost: string | null;
  upfrontCost: string | null;
};

export function formatEstimateAmount(raw: string | null | undefined, currency: string): string {
  if (raw == null || String(raw).trim() === "") return "—";
  const value = Number(String(raw).replace(/,/g, ""));
  if (!Number.isFinite(value)) return "—";
  return formatMoney(value, currency || "USD");
}

export function isTotalLabel(value: string): boolean {
  return /^(?:grand|estimatedmonthly|estimatedupfront)?total$/.test(value.toLowerCase().replace(/[^a-z0-9]+/g, ""));
}

export function isSupportLine(line: { service?: string | null }): boolean {
  const service = (line.service ?? "").trim().toLowerCase();
  return service === "support" || service.startsWith("support ");
}

export function supportPlanFromLines(lines: { service?: string | null; label?: string | null }[], existing = ""): string {
  const notes = lines
    .filter((line) => isSupportLine(line))
    .map((line) => (line.label ?? "").trim())
    .filter((label) => label && !isZeroText(label));
  return [...new Set([existing.trim(), ...notes].filter(Boolean))].join(" · ");
}

export function repairShiftedRegion<T extends { service: string; label: string; region: string }>(line: T): T {
  const region = line.region.trim();
  const label = line.label.trim();
  if (!region || looksLikeAzureRegion(region) || !looksLikeConfiguration(region)) {
    return { ...line, region, label };
  }
  // More specific regions such as East US 2 and West Europe must win over a partial name.
  const embedded = REGIONS.filter((item) => region.toLowerCase().includes(item.name.toLowerCase()) && item.name.toLowerCase() !== "global")
    .sort((a, b) => b.name.length - a.name.length)[0];
  const nextRegion = embedded?.name ?? (globalService(line.service) ? "Global" : "—");
  const nextLabel = [label, region].filter(Boolean).join(" — ");
  return { ...line, label: nextLabel, region: nextRegion };
}

export function visibleServiceLines<T extends { service: string; label: string; region: string }>(lines: T[]): T[] {
  return lines
    .filter((line) => !isTotalLabel(line.service) && !isSupportLine(line) && line.service.trim() !== "" && !CREATED_LINE.test(line.service))
    .map((line) => repairShiftedRegion(line));
}

const CREATED_LINE = /created (?:at|on)\s/i;

/** Older imports stored the calculator's "This estimate was created at …" footer as a line; read the date back from it. */
export function createdFromLines(lines: { service: string; label: string }[]): string | null {
  for (const line of lines) {
    const match = `${line.service} ${line.label}`.match(/created (?:at|on)\s+(.+?)\s*\.?\s*$/i);
    if (!match) continue;
    const when = new Date(match[1].replace(/\.$/, ""));
    if (!Number.isNaN(when.getTime())) return when.toISOString();
  }
  return null;
}

export function columnVisibility(lines: { sku?: string | null; quantity?: string | null; term?: string | null }[]) {
  return {
    sku: lines.some((line) => (line.sku ?? "").trim() !== ""),
    quantity: lines.some((line) => (line.quantity ?? "").trim() !== ""),
    term: lines.some((line) => (line.term ?? "").trim() !== ""),
  };
}

export function summarizeConfiguration(text: string): { summary: string; full: string; expandable: boolean } {
  const full = text.trim();
  if (!full) return { summary: "", full: "", expandable: false };
  const parts = full
    .split(/\s*;\s*|\n+|\s*,\s*(?=\d)/)
    .map((part) => part.trim())
    .filter(Boolean);
  const kept = parts.filter((part) => !isZeroSetting(part));
  const chosen = (kept.length ? kept : parts).slice(0, 4);
  const summary = chosen.join("; ");
  const expandable = full.length > 160 || (parts.length > chosen.length && summary.length + 12 < full.length);
  return { summary: expandable ? summary : full, full, expandable };
}

export function displayTotal(explicit: string | null | undefined, parts: (string | null | undefined)[], currency: string, formatter = formatEstimateAmount): string {
  if (explicit != null && String(explicit).trim() !== "") return formatter(explicit, currency);
  const numbers = parts
    .map((value) => (value == null || String(value).trim() === "" ? null : Number(String(value).replace(/,/g, ""))))
    .filter((value): value is number => value != null && Number.isFinite(value));
  if (!numbers.length) return "—";
  return formatter(String(numbers.reduce((sum, value) => sum + value, 0)), currency);
}

function looksLikeAzureRegion(value: string): boolean {
  const key = value.toLowerCase().replace(/[^a-z0-9]+/g, "");
  if (!key) return false;
  return REGIONS.some((region) => region.id === key || region.name.toLowerCase().replace(/[^a-z0-9]+/g, "") === key);
}

function looksLikeConfiguration(value: string): boolean {
  if (value.length > 48) return true;
  if (value.includes(";")) return true;
  return /\b(hosted|queries|query|api calls|gb|tb|zone \d|capacity units|million)\b/i.test(value);
}

function globalService(service: string): boolean {
  return /dns|entra|active directory|traffic manager|front door|\bcdn\b/i.test(service);
}

function isZeroText(value: string): boolean {
  return /^\$?0(\.0+)?$/.test(value.trim()) || value.trim() === "-" || value.trim() === "—";
}

function isZeroSetting(part: string): boolean {
  const text = part.trim();
  if (!text || isZeroText(text)) return true;
  return /^(0(\.0+)?)\s+\S/.test(text) || /\b0(\.0+)?\s*(gb|tb|mb|api calls|calls|requests|million|hours|units)\b/i.test(text);
}
