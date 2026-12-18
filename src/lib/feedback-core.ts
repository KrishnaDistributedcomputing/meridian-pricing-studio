/** Feedback categories, shared by the form, the API and the admin inbox. */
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

export type FeedbackItem = FeedbackInput & {
  id: string;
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
  const category = FEEDBACK_CATEGORIES.includes(source.category as FeedbackCategory) ? (source.category as FeedbackCategory) : null;
  if (!category) return { ok: false, error: "Choose what kind of feedback this is." };
  const summary = line(source.summary, 160);
  if (summary.length < 4) return { ok: false, error: "Add a short summary of at least 4 characters." };
  const page = line(source.page, 300);
  const sheetId = line(source.sheetId, 64);
  return {
    ok: true,
    feedback: {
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
    const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const header = ["Created", "Status", "Category", "Summary", "Details", "Service", "SKU", "Region", "Expected", "Page", "From", "Organization", "Admin note"];
  const rows = items.map((item) => [
    item.createdAt,
    STATUS_LABEL[item.status],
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
