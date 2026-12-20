import type { BillingPart } from "@/lib/pricing/basis";

export const BATCH_SIZE = 4;

export type ModelInput = { label: string; initial: number; min: number; max: number; step: number };
export type CostModel = {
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
