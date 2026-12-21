import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FeedbackInput } from "@/lib/feedback-core";
import { feedbackDraft, saveForSignIn, takeDraft } from "./feedback-draft";

describe("feedback page defaults", () => {
  it("requires manual product and type choices on the main page and ignores unsupported selections", () => {
    expect(feedbackDraft()).toMatchObject({ product: "", type: "", category: "other" });
    expect(feedbackDraft(new URLSearchParams("product=invalid&type=xyz"))).toMatchObject({ product: "", type: "" });
    expect(feedbackDraft(new URLSearchParams("product=fabric&type=both"))).toMatchObject({ product: "fabric", type: "both" });
  });

  it("links valid sheet pricing context and selects the right product", () => {
    const context = {
      category: "wrong-price", page: "/s/abc-123", sheet: "abc-123",
      region: "eastus", sku: "Standard_D4s_v5", service: "Virtual Machines",
    };
    expect(feedbackDraft(new URLSearchParams(context))).toMatchObject({
      product: "sheets", type: "bug", category: context.category, page: context.page, sheetId: context.sheet,
      region: context.region, sku: context.sku, service: context.service,
    });
    expect(feedbackDraft(new URLSearchParams({ page: "/studio/changes" })).product).toBe("changes");
    expect(feedbackDraft(new URLSearchParams({ page: "/architectures/fabric" })).product).toBe("fabric");
  });

  it("avoids carrying unrelated query parameters or share tokens into page context", () => {
    const context = (page: string) => feedbackDraft(new URLSearchParams({ page })).page;
    expect(context("/ai?customer=secret#data")).toBe("/ai");
    for (const page of ["/shared/private-access", "/reset-password/secret", "//outside.example/path", "/join/foo"]) {
      expect(context(page)).toBe("");
    }
  });
});

describe("feedback sign-in draft", () => {
  const draft: FeedbackInput = {
    ...feedbackDraft(), type: "feature", product: "catalog", summary: "Compare two regions", details: "Display rates side by side.",
  };
  beforeEach(() => {
    const entries = new Map<string, string>();
    vi.stubGlobal("sessionStorage", {
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, raw: string) => entries.set(key, raw),
      removeItem: (key: string) => entries.delete(key),
    });
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  function returnKey() {
    const url = new URL(saveForSignIn(draft), "https://example.test");
    expect(url.pathname).toBe("/login");
    const next = new URL(url.searchParams.get("next")!, url);
    expect(next.pathname).toBe("/feedback");
    expect(next.search).toMatch(/^\?resume=[\da-f-]{36}$/);
    return next.searchParams.get("resume")!;
  }

  it("only restores the matching draft, once, without putting report details in the URL", () => {
    const key = returnKey();
    expect(takeDraft("another")).toBeNull();
    expect(takeDraft(key)).toEqual(draft);
    expect(takeDraft(key)).toBeNull();
  });

  it("expires a draft after thirty minutes and discards superseded drafts", () => {
    const first = returnKey();
    const second = returnKey();
    expect(takeDraft(first)).toBeNull();
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 31 * 60 * 1000);
    expect(takeDraft(second)).toBeNull();
  });
});
