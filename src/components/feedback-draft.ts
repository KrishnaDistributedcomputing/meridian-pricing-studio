import {
  FEEDBACK_CATEGORIES, FEEDBACK_PRODUCTS, FEEDBACK_TYPES, sanitizeFeedback,
  type FeedbackInput, type FeedbackProduct, type FeedbackType,
} from "@/lib/feedback-core";

export type Draft = Omit<FeedbackInput, "product" | "type"> & {
  product: FeedbackProduct | "";
  type: FeedbackType | "";
};

const routes: Record<string, FeedbackProduct> = {
  calculator: "calculator", s: "sheets", sheets: "sheets", estimates: "estimates",
  ai: "ai", avd: "avd", engines: "engines", capacity: "capacity", catalog: "catalog", compare: "catalog",
  vm: "catalog", architectures: "architectures", settings: "account", admin: "account",
  organization: "account", teams: "account", guide: "guide", docs: "guide", overview: "reports",
};

export function feedbackDraft(params = new URLSearchParams()): Draft {
  const get = (key: string, max: number) => (params.get(key) ?? "").trim().slice(0, max);
  // Never include the query string, fragment or public access token in the report.
  const path = get("page", 300).split(/[?#]/)[0];
  const page = /^\/[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(path) &&
    !/^\/(shared|join|reset-password|login|api)(\/|$)/.test(path) ? path : "";
  const sheet = get("sheet", 64);
  const sheetId = /^[\da-z-]+$/i.test(sheet) ? sheet : "";
  const category = FEEDBACK_CATEGORIES.find((key) => key === params.get("category")) ?? "other";
  const inferred = sheetId ? "sheets" : page === "/studio/changes" ? "changes"
    : page === "/studio/calculator" ? "calculator" : page ? routes[page.split("/")[1]] ?? "meridian" : "";
  const preferred = params.get("product") ?? (/^\/(architectures\/)?fabric(\/|$)/.test(page) ? "fabric" : inferred);
  return {
    product: FEEDBACK_PRODUCTS.find((id) => id === preferred) ?? "",
    type: FEEDBACK_TYPES.find((id) => id === params.get("type")) ?? (category === "wrong-price" ? "bug" : ""),
    summary: get("summary", 160), details: "", expected: "", category, page, sheetId,
    service: get("service", 140), sku: get("sku", 140), region: get("region", 40),
  };
}

// A tab holds at most one draft and only after the visitor asks to sign in.
// The return URL contains an opaque key, never the message or report fields.
const storageKey = "meridian.feedback.return.v1";
const lifetime = 30 * 60 * 1000;

export function saveForSignIn(draft: FeedbackInput): string {
  const key = crypto.randomUUID();
  sessionStorage.setItem(storageKey, JSON.stringify({ key, at: Date.now(), draft }));
  return "/login?next=" + encodeURIComponent("/feedback?resume=" + key);
}

export function takeDraft(key: string): FeedbackInput | null {
  try {
    const raw = sessionStorage.getItem(storageKey);
    if (!raw) return null;
    const saved = JSON.parse(raw);
    if (!Number.isFinite(saved?.at) || Date.now() - saved.at > lifetime || saved.at > Date.now()) {
      sessionStorage.removeItem(storageKey);
      return null;
    }
    if (key !== saved.key) return null;
    sessionStorage.removeItem(storageKey);
    const parsed = sanitizeFeedback(saved.draft);
    return parsed.ok ? parsed.feedback : null;
  } catch {
    return null;
  }
}
