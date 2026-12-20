/** A report's product and type are independent of any pricing issue it describes. */
export const FEEDBACK_PRODUCTS = [
  "meridian", "architectures", "cost-models", "calculator", "estimates", "sheets",
  "ai", "fabric", "avd", "capacity", "catalog", "changes", "engines", "reports", "account", "guide", "other",
] as const;
export type FeedbackProduct = (typeof FEEDBACK_PRODUCTS)[number];
export const PRODUCT_LABEL: Record<FeedbackProduct | "unclassified", string> = {
  meridian: "Meridian Pricing Studio",
  architectures: "Architecture library",
  "cost-models": "Azure cost models",
  calculator: "Cost modeling calculator",
  estimates: "Saved estimates",
  sheets: "What-if sheets",
  ai: "AI costs",
  fabric: "Microsoft Fabric",
  avd: "Azure Virtual Desktop costing",
  capacity: "Capacity requests",
  catalog: "Azure Pricing by Service",
  changes: "Change requests",
  engines: "Cost engines",
  reports: "Reports and exports",
  account: "Account and settings",
  guide: "Pricing guide & docs",
  other: "Other",
  unclassified: "Unclassified",
};

export const FEEDBACK_TYPES = ["bug", "feature", "both"] as const;
export type FeedbackType = (typeof FEEDBACK_TYPES)[number];
export const TYPE_LABEL: Record<FeedbackType | "unclassified", string> = {
  bug: "Bug",
  feature: "Feature request",
  both: "Both",
  unclassified: "Unclassified",
};

export const FEEDBACK_CATEGORIES = ["missing-price", "wrong-price", "missing-field", "missing-service", "other"] as const;
export type FeedbackCategory = (typeof FEEDBACK_CATEGORIES)[number];

export const CATEGORY_LABEL: Record<FeedbackCategory, string> = {
  "missing-price": "A pricing item is missing",
  "wrong-price": "A price looks wrong",
  "missing-field": "A field or option is missing",
  "missing-service": "An Azure service is missing",
  other: "Something else",
};

export const FEEDBACK_STATUSES = ["new", "planned", "done", "declined"] as const;
export type FeedbackStatus = (typeof FEEDBACK_STATUSES)[number];

export const STATUS_LABEL: Record<FeedbackStatus, string> = {
  new: "New",
  planned: "Planned",
  done: "Done",
  declined: "Won't do",
};

export type FeedbackInput = {
  product: FeedbackProduct;
  type: FeedbackType;
  category: FeedbackCategory;
  summary: string;
  details: string;
  service: string;
  sku: string;
  region: string;
  expected: string;
  sheetId: string;
  page: string;
};

export type FeedbackItem = Omit<FeedbackInput, "product" | "type"> & {
  id: string;
  product: FeedbackProduct | "unclassified";
  type: FeedbackType | "unclassified";
  status: FeedbackStatus;
  adminNote: string;
  author: string;
  /** The organization the person was working in when they sent it (shown to platform admins). */
  organization?: string;
  createdAt: string;
  updatedAt: string;
};

function line(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";
}

function block(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, "").trim().slice(0, max) : "";
}

/** Validates a feedback form. Only same-site paths are kept as the page it came from. */
export function sanitizeFeedback(input: unknown): { ok: true; feedback: FeedbackInput } | { ok: false; error: string } {
  const source = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const product = FEEDBACK_PRODUCTS.find((value) => value === source.product);
  if (!product) return { ok: false, error: "Choose a product." };
  const type = FEEDBACK_TYPES.find((value) => value === source.type);
  if (!type) return { ok: false, error: "Choose Bug, Feature request or Both." };
  const category = source.category === undefined ? "other" : FEEDBACK_CATEGORIES.find((value) => value === source.category);
  if (!category) return { ok: false, error: "Choose a valid feedback category." };
  const summary = line(source.summary, 160);
  if (summary.length < 4) return { ok: false, error: "Add a short summary of at least 4 characters." };
  const page = line(source.page, 300);
  const sheetId = line(source.sheetId, 64);
  return {
    ok: true,
    feedback: {
      product,
      type,
      category,
      summary,
      details: block(source.details, 4000),
      service: line(source.service, 140),
      sku: line(source.sku, 140),
      region: /^[a-z0-9]{0,40}$/.test(line(source.region, 40)) ? line(source.region, 40) : "",
      expected: line(source.expected, 500),
      sheetId: /^[A-Za-z0-9-]{0,64}$/.test(sheetId) ? sheetId : "",
      page: page.startsWith("/") && !page.startsWith("//") ? page : "",
    },
  };
}

/** CSV for the admin inbox. Cells that a spreadsheet would run as a formula are prefixed. */
export function feedbackCsv(items: FeedbackItem[]): string {
  const cell = (value: string) => {
    const safe = /^\s*[=+\-@]|^[\t\r\n]/.test(value) ? `'${value}` : value;
    return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const header = ["Created", "Status", "Product", "Type", "Category", "Summary", "Details", "Service", "SKU", "Region", "Expected", "Page", "From", "Organization", "Admin note"];
  const rows = items.map((item) => [
    item.createdAt,
    STATUS_LABEL[item.status],
    PRODUCT_LABEL[item.product],
    TYPE_LABEL[item.type],
    CATEGORY_LABEL[item.category],
    item.summary,
    item.details,
    item.service,
    item.sku,
    item.region,
    item.expected,
    item.page,
    item.author,
    item.organization ?? "",
    item.adminNote,
  ]);
  return [header, ...rows].map((row) => row.map(cell).join(",")).join("\n") + "\n";
}
