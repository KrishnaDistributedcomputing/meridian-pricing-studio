import { CURRENCIES, type CurrencyCode } from "../pricing/types";

export function asCurrency(raw: unknown): CurrencyCode | undefined {
  return CURRENCIES.find(code => code === raw);
}

/** A location query has no hash and may be empty. Never include customer quantities. */
export function withCurrency(query: string, currency: CurrencyCode) {
  const params = new URLSearchParams(query);
  params.set("currency", currency);
  return "?" + params.toString();
}
