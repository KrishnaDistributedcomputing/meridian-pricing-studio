import type { CurrencyCode } from "../pricing/types";

// Default for new regional estimates. A manual currency selection can override it.
const currencies = new Map<string, CurrencyCode>([
  ["canadacentral", "CAD"], ["canadaeast", "CAD"],
  ["uksouth", "GBP"], ["ukwest", "GBP"],
  ["northeurope", "EUR"], ["westeurope", "EUR"],
  ["francecentral", "EUR"], ["francesouth", "EUR"],
  ["germanynorth", "EUR"], ["germanywestcentral", "EUR"],
  ["italynorth", "EUR"], ["spaincentral", "EUR"], ["austriaeast", "EUR"], ["belgiumcentral", "EUR"],
  ["australiaeast", "AUD"], ["australiasoutheast", "AUD"], ["australiacentral", "AUD"], ["australiacentral2", "AUD"],
  ["japaneast", "JPY"], ["japanwest", "JPY"],
  ["centralindia", "INR"], ["southindia", "INR"], ["westindia", "INR"], ["indiasouthcentral", "INR"],
]);

export function currencyForRegion(region: string): CurrencyCode {
  return currencies.get(region.toLowerCase()) ?? "USD";
}
