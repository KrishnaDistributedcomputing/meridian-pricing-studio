export type TemplateCategory = "ai" | "apps" | "data" | "infrastructure";

export const TEMPLATE_CATEGORIES: { id: TemplateCategory; label: string }[] = [
  { id: "ai", label: "AI" },
  { id: "apps", label: "Apps" },
  { id: "data", label: "Data" },
  { id: "infrastructure", label: "Infrastructure" },
];
