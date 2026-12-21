import { CURRENCIES, type CurrencyCode } from "./pricing/types";
import { stableTotal } from "./money-precision";

// Display preferences never change stored decimal values, calculations or exports.
export const numberFormats = {
  "en-US": "1,234,567.89",
  "de-DE": "1.234.567,89",
  "fr-FR": "1 234 567,89",
  "en-IN": "12,34,567.89",
};
export const dateFormats = {
  medium: "Dec 20, 2026",
  dmy: "20/12/2026",
  mdy: "12/20/2026",
  iso: "2026-12-20",
  long: "20 December 2026",
};
export const precisions = ["auto", "0", "1", "2", "3", "4", "5", "6"] as const;
export type DisplayPreferences = {
  currency: CurrencyCode;
  notation: "code" | "symbol";
  locale: keyof typeof numberFormats;
  precision: (typeof precisions)[number];
  dateFormat: keyof typeof dateFormats;
  clock: "12" | "24";
  timeZone: string;
};

export const defaultDisplay: DisplayPreferences = {
  currency: "USD", notation: "code", locale: "en-US", precision: "auto",
  dateFormat: "medium", clock: "12", timeZone: "auto",
};

export function validZone(zone: unknown): zone is string {
  if (typeof zone !== "string" || !zone || zone.length > 80) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** Accept only supported settings. Unknown keys and malformed values must never reach the profile. */
export function isDisplayPatch(value: unknown): value is Partial<DisplayPreferences> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const entries = Object.entries(value);
  return entries.length > 0 && entries.every(([key, v]) => {
    if (typeof v !== "string") return false;
    switch (key) {
      case "currency": return CURRENCIES.some(code => code === v);
      case "notation": return v === "code" || v === "symbol";
      case "locale": return Object.hasOwn(numberFormats, v);
      case "precision": return precisions.some((p) => p === v);
      case "dateFormat": return Object.hasOwn(dateFormats, v);
      case "clock": return v === "12" || v === "24";
      case "timeZone": return v === "auto" || validZone(v);
      default: return false;
    }
  });
}

export function parseDisplay(raw: string | null): DisplayPreferences {
  if (!raw) return defaultDisplay;
  try {
    const prefs = JSON.parse(raw);
    if (!prefs || typeof prefs !== "object") return defaultDisplay;
    return {
      currency: CURRENCIES.find(code => code === prefs.currency) ?? defaultDisplay.currency,
      notation: prefs.notation === "symbol" ? "symbol" : "code",
      locale: typeof prefs.locale === "string" && Object.hasOwn(numberFormats, prefs.locale) ? prefs.locale : defaultDisplay.locale,
      precision: precisions.includes(prefs.precision) ? prefs.precision : "auto",
      dateFormat: typeof prefs.dateFormat === "string" && Object.hasOwn(dateFormats, prefs.dateFormat) ? prefs.dateFormat : defaultDisplay.dateFormat,
      clock: prefs.clock === "24" ? "24" : "12",
      timeZone: validZone(prefs.timeZone) ? prefs.timeZone : "auto",
    };
  } catch {
    return defaultDisplay;
  }
}

type DateValue = string | number | Date | null | undefined;
const calendarDay = /^\d{4}-\d{2}-\d{2}$/;
function readDate(value: DateValue) {
  if (value == null || value === "") return null;
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) return null;
  // An estimate's calendar date has no time zone. Preserve the source day.
  const dayOnly = typeof value === "string" && calendarDay.test(value);
  if (dayOnly && parsed.toISOString().slice(0, 10) !== value) return null;
  return { parsed, dayOnly };
}

export function createDisplayFormat(settings = defaultDisplay, deviceZone = "UTC") {
  const zone = settings.timeZone === "auto" ? deviceZone : settings.timeZone;
  const timeZone = validZone(zone) ? zone : "UTC";
  const { dateFormat, clock, locale, notation, precision } = settings;
  const numeric = dateFormat !== "medium" && dateFormat !== "long";
  function dateFormatter(zoneName: string) {
    return new Intl.DateTimeFormat(dateFormat === "dmy" || dateFormat === "long" ? "en-GB" : "en-US", {
      timeZone: zoneName, year: "numeric", month: numeric ? "2-digit" : dateFormat === "long" ? "long" : "short",
      day: numeric ? "2-digit" : "numeric",
    });
  }
  const wallDate = dateFormatter(timeZone);
  const plainDate = dateFormatter("UTC");
  const wallTime = new Intl.DateTimeFormat("en-US", {
    timeZone, hour: clock === "12" ? "numeric" : "2-digit", minute: "2-digit",
    hourCycle: clock === "12" ? "h12" : "h23", timeZoneName: "short",
  });

  function formatDate(parsed: Date, dayOnly: boolean) {
    const formatter = dayOnly ? plainDate : wallDate;
    if (dateFormat !== "iso") return formatter.format(parsed);
    const parts = formatter.formatToParts(parsed);
    return ["year", "month", "day"].map((key) => parts.find((part) => part.type === key)?.value).join("-");
  }
  function date(value: DateValue) {
    const input = readDate(value);
    return input ? formatDate(input.parsed, input.dayOnly) : "—";
  }
  function time(value: DateValue) {
    const input = readDate(value);
    return input && !input.dayOnly ? wallTime.format(input.parsed) : "—";
  }
  function dateTime(value: DateValue) {
    const input = readDate(value);
    if (!input) return "—";
    const label = formatDate(input.parsed, input.dayOnly);
    return input.dayOnly ? label : `${label} · ${wallTime.format(input.parsed)}`;
  }

  const formatters = new Map<string, Intl.NumberFormat>();
  function money(value: string | number | null | undefined, currency: string, digits?: number) {
    if (value == null) return "—";
    const raw = typeof value === "number" ? String(stableTotal(value)) : value.trim();
    if (!/^[+-]?(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d*)?|\.\d+)(?:[Ee][+-]?\d+)?$/.test(raw)) return "—";
    const decimal = raw.replace(/,/g, "");
    if (!Number.isFinite(Number(decimal))) return "—";
    const code = (currency ?? "").trim().toUpperCase();
    const isCurrency = /^[A-Z]{3}$/.test(code);
    const showSymbol = isCurrency && notation === "symbol";
    const places = digits != null && Number.isInteger(digits) && digits >= 0 && digits <= 20 ? digits : precision;
    const key = `${code}:${places}`;
    let formatter = formatters.get(key);
    if (!formatter) {
      const count = places === "auto" ? (isCurrency
        ? new Intl.NumberFormat(locale, { style: "currency", currency: code }).resolvedOptions().maximumFractionDigits ?? 2
        : 2) : Number(places);
      formatter = new Intl.NumberFormat(locale, {
        ...(showSymbol && { style: "currency", currency: code }),
        useGrouping: true, minimumFractionDigits: count, maximumFractionDigits: count,
      });
      formatters.set(key, formatter);
    }
    // Intl accepts validated decimal strings without a lossy conversion to binary floating point.
    const formatted = formatter.format(decimal as `${number}`);
    return showSymbol || !code ? formatted : `${code} ${formatted}`;
  }

  // Whole-dollar total preferences should never round a small meter rate down to zero.
  function rate(value: string | number | null | undefined, currency: string, minimumDigits: number) {
    const magnitude = Math.abs(Number(value));
    // Preserve up to two significant digits for tiny prices without adding a
    // spurious zero to exact cent-denominated rates such as 0.05.
    const [digits, exponent] = magnitude.toExponential().split("e");
    const tiny = magnitude > 0 && magnitude < 1 ? Math.min(20, (digits.length > 1 ? 1 : 0) - Number(exponent)) : 0;
    const places = Math.max(minimumDigits, tiny, precision === "auto" ? 0 : Number(precision));
    return money(value, currency, places);
  }

  return { settings, timeZone, deviceZone, money, rate, date, time, dateTime };
}
