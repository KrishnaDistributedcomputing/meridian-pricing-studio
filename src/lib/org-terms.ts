/**
 * What an organization prices Azure for, which decides the words the app uses.
 *
 * - partner: a reseller, MSP or consultancy pricing for its customers.
 * - business_unit: the organization is the customer and splits cost by business unit.
 * - department: the organization is the customer and splits cost by department.
 *
 * The central records (name, agreement, discount, currency, region) are the same thing in all
 * three; only their name changes. Tags below the record are free text.
 */
export type OrgKind = "partner" | "business_unit" | "department";

export const ORG_KINDS: OrgKind[] = ["partner", "business_unit", "department"];

/** The free-text tags a sheet or import can carry below its record. */
export type TagKey = "businessUnit" | "department";

export const TAG_LABEL: Record<TagKey, string> = { businessUnit: "Business unit", department: "Department" };

export type OrgTerms = {
  kind: OrgKind;
  /** One central record, e.g. "Customer". */
  record: string;
  /** e.g. "Customers". */
  records: string;
  /** e.g. "customer", for the middle of a sentence. */
  recordLower: string;
  recordsLower: string;
  /** Tags offered below the record, in order. A record is never repeated as a tag. */
  tags: TagKey[];
  /** One line for admins choosing the kind. */
  summary: string;
};

const TERMS: Record<OrgKind, OrgTerms> = {
  partner: {
    kind: "partner",
    record: "Customer",
    records: "Customers",
    recordLower: "customer",
    recordsLower: "customers",
    tags: ["businessUnit", "department"],
    summary: "We are a partner (reseller, MSP or consultancy) and price Azure for our customers.",
  },
  business_unit: {
    kind: "business_unit",
    record: "Business unit",
    records: "Business units",
    recordLower: "business unit",
    recordsLower: "business units",
    tags: ["department"],
    summary: "We are the customer and split Azure cost by business unit.",
  },
  department: {
    kind: "department",
    record: "Department",
    records: "Departments",
    recordLower: "department",
    recordsLower: "departments",
    tags: [],
    summary: "We are the customer and split Azure cost by department.",
  },
};

export function orgKindOf(value: unknown): OrgKind {
  return value === "business_unit" || value === "department" ? value : "partner";
}

export function orgTerms(kind: unknown): OrgTerms {
  return TERMS[orgKindOf(kind)];
}
