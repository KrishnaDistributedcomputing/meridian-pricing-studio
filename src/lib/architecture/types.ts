import type { Environment } from "../pricing/types";

export const PILLARS = {
  RE: "Reliability", SE: "Security", CO: "Cost Optimization", OE: "Operational Excellence", PE: "Performance Efficiency",
} as const;
export const AREAS = {
  Strategy: "Strategy", Plan: "Planning", Ready: "Architecture (Ready)", Govern: "Governance",
  Secure: "Security", Manage: "Management", Adopt: "Adoption scenario",
} as const;

export type Component = [
  label: string, icon: "vm" | "app" | "aks" | "sql" | "network" | "disk" | "blob" | "monitor" | "search" | "catalog",
  parent: number, roles: string[], amounts: number[], pillar: keyof typeof PILLARS, area: keyof typeof AREAS,
  /** The child sends to its parent. Keep stable billing indexes independent of arrow direction. */
  reverse?: boolean,
];

export type Design = {
  title: string;
  owner: string;
  environment: Environment;
  purpose: string;
  waf: string;
  caf: string;
  lever: string;
  exclusions: string;
  source: string;
  /** Parent indexes describe logical dependencies. Amounts are editable example budgets in USD per role. */
  nodes: Component[];
};
