import type { BillingPart } from "@/lib/pricing/basis";

export const BATCH_SIZE = 4;

export type ModelInput = { label: string; initial: number; min: number; max: number; step: number };
export type CostModel = {
  /** Keys are the original, stable billing roles even after quantities are edited. */
  meterSites: Record<string, "primary" | "secondary" | "global" | "zone">;
  diskScope?: string;
  sqlScope?: string;
  withControls?: boolean;
  secondaryRegion?: string;
  id: string;
  templateId: string;
  title: string;
  category: string;
  purpose: string;
  assumptions: string[];
  region: string;
  inputs: ModelInput[];
};

export type StartingModel = Pick<CostModel, "id" | "region" | "secondaryRegion" | "meterSites" | "withControls"> & {
  inputs: { initial: number }[];
};
export function startingModel({ id, region, secondaryRegion, meterSites, inputs }: CostModel): StartingModel {
  return { id, region, secondaryRegion, meterSites, inputs: inputs.map(({initial}) => ({initial})) };
}

export type QuoteLine = {
  architectureRole: string;
  role: string;
  service: string;
  detail: string;
  region: string;
  commitment: string;
  usage: string;
  usageParts?: BillingPart[];
  monthly: number;
};

export type ModelQuote = {
  /** Older USD-only snapshots omit the code. */
  currency?: import('../pricing/types').CurrencyCode;
  id: string;
  values: number[];
  monthly: number;
  annual: number;
  upfront: number;
  pricedAt: string;
  source: "live" | "cache";
  lines: QuoteLine[];
  fingerprint: string;
};

export type ModelResult = { id: string; quote?: ModelQuote; error?: string };
