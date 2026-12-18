import { CURRENCIES, type CurrencyCode, type EstimateDocument, type SupportPlan } from "./pricing/types";

/** How the customer buys Azure. It drives the discount label shown on sheets and quotes. */
export type Agreement = "payg" | "ea" | "mca" | "csp";

export const AGREEMENT_LABEL: Record<Agreement, string> = {
  payg: "Pay as you go (no agreement)",
  ea: "Enterprise Agreement (EA)",
  mca: "Microsoft Customer Agreement (MCA)",
  csp: "Cloud Solution Provider (CSP)",
};

export type Customer = {
  id: string;
  name: string;
  legalName: string;
  agreement: Agreement;
  discountPct: number;
  currency: CurrencyCode;
  region: string;
  supportPlan: SupportPlan;
  devTestEligible: boolean;
  contactName: string;
  contactEmail: string;
  billingAddress: string;
  notes: string;
  status: "active" | "archived";
  sheetCount: number;
  updatedAt: string;
};

export type CustomerInput = Omit<Customer, "id" | "status" | "sheetCount" | "updatedAt">;

const AGREEMENTS = new Set<Agreement>(["payg", "ea", "mca", "csp"]);
const SUPPORT = new Set<SupportPlan>(["basic", "developer", "standard", "professional-direct"]);

export const CUSTOMER_ID = /^cus_[a-f0-9]{24}$/;

function text(value: unknown, max: number, multiline = false): string {
  if (typeof value !== "string") return "";
  const cleaned = multiline ? value.replace(/[^\S\n]+/g, " ").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, "") : value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ");
  return cleaned.trim().slice(0, max);
}

/** Validates customer details from a form. Returns the clean record or the first problem found. */
export function sanitizeCustomer(input: unknown): { ok: true; customer: CustomerInput } | { ok: false; error: string } {
  const source = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const name = text(source.name, 140);
  if (name.length < 2) return { ok: false, error: "Give the customer a name of at least 2 characters." };
  const agreement = AGREEMENTS.has(source.agreement as Agreement) ? (source.agreement as Agreement) : "payg";
  const rawDiscount = Number(source.discountPct ?? 0);
  if (!Number.isFinite(rawDiscount) || rawDiscount < 0 || rawDiscount > 50) return { ok: false, error: "The agreement discount must be between 0 and 50%." };
  const discountPct = agreement === "payg" ? 0 : Math.round(rawDiscount * 100) / 100;
  const contactEmail = text(source.contactEmail, 254);
  if (contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) return { ok: false, error: "The contact email does not look right." };
  const region = typeof source.region === "string" && /^[a-z0-9]{2,40}$/.test(source.region.trim().toLowerCase()) ? source.region.trim().toLowerCase() : "eastus";
  return {
    ok: true,
    customer: {
      name,
      legalName: text(source.legalName, 200),
      agreement,
      discountPct,
      currency: CURRENCIES.includes(source.currency as CurrencyCode) ? (source.currency as CurrencyCode) : "USD",
      region,
      supportPlan: SUPPORT.has(source.supportPlan as SupportPlan) ? (source.supportPlan as SupportPlan) : "basic",
      devTestEligible: source.devTestEligible === true,
      contactName: text(source.contactName, 140),
      contactEmail,
      billingAddress: text(source.billingAddress, 500, true),
      notes: text(source.notes, 2000, true),
    },
  };
}

/**
 * Puts a customer's central terms onto a sheet: its name, agreement discount and support plan.
 * Dev/Test pricing is switched off when the customer is not eligible. Currency and region stay
 * with the sheet: they are only defaults when the customer is first chosen.
 */
export function applyCustomerTerms(document: EstimateDocument, customer: Pick<Customer, "id" | "name" | "discountPct" | "supportPlan" | "devTestEligible"> | null): EstimateDocument {
  if (!customer) {
    if (!document.clientId) return document;
    const { clientId: _dropped, ...rest } = document;
    void _dropped;
    return rest;
  }
  return {
    ...document,
    clientId: customer.id,
    clientName: customer.name,
    eaDiscountPct: customer.discountPct,
    supportPlan: customer.supportPlan,
    devTest: customer.devTestEligible ? document.devTest : false,
  };
}
