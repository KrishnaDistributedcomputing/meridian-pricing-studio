/** Types and labels for the written cost guide, safe to use in the browser. */

export type Discount = "reservation" | "savings-plan" | "hybrid-benefit" | "dev-test" | "spot" | "commitment-tier" | "free-tier";

export type CostGuide = {
  names: string[];
  title: string;
  category: string;
  billedBy: string[];
  drivers: string[];
  discounts: Discount[];
  tips: string[];
  docs: string;
};

export const DISCOUNT_LABEL: Record<Discount, string> = {
  reservation: "Reservations (1 or 3 years)",
  "savings-plan": "Azure savings plan for compute",
  "hybrid-benefit": "Azure Hybrid Benefit",
  "dev-test": "Dev/Test pricing",
  spot: "Spot capacity",
  "commitment-tier": "Commitment tiers",
  "free-tier": "Free tier or monthly allowance",
};

