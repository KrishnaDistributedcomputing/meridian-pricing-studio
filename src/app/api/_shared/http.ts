import { sheetFileName } from "@/lib/export-bom";
import { CURRENCIES, type CurrencyCode } from "@/lib/pricing/types";

export function currencyOf(body: unknown): CurrencyCode {
  const value = stringValue(body, "currency");
  return CURRENCIES.includes(value as CurrencyCode) ? (value as CurrencyCode) : "USD";
}

export function stringValue(body: unknown, key: string): string {
  if (!body || typeof body !== "object") return "";
  const value = (body as Record<string, unknown>)[key];
  return typeof value === "string" ? value.trim().slice(0, 500) : "";
}

export function rawString(body: unknown, key: string): string {
  if (!body || typeof body !== "object") return "";
  const value = (body as Record<string, unknown>)[key];
  return typeof value === "string" ? value.slice(0, 200) : "";
}

export async function readBody(request: Request): Promise<unknown> {
  const text = await request.text();
  if (text.length > 6_000_000) {
    const error = new Error("That what-if sheet is larger than the 6 MB save limit.");
    (error as Error & { status: number }).status = 413;
    throw error;
  }
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    const error = new Error("The request was not valid JSON.");
    (error as Error & { status: number }).status = 400;
    throw error;
  }
}

export function param(request: Request, key: string): string {
  return new URL(request.url).searchParams.get(key)?.trim().slice(0, 160) ?? "";
}

export function json(data: unknown, status = 200, extra?: Record<string, string>) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extra },
  });
}

export function csvResponse(name: string, body: string) {
  return new Response(body, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${sheetFileName(name, "csv")}"`,
      "cache-control": "no-store",
    },
  });
}
