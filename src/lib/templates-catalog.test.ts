import { describe, expect, it } from "vitest";
import { TEMPLATE_CATEGORIES, templateDrafts, templateList } from "./templates";

describe("sample architectures", () => {
  const list = templateList();

  it("gives every template a known category, a region and its real line count", () => {
    const categories = new Set(TEMPLATE_CATEGORIES.map((category) => category.id));
    expect(new Set(list.map((item) => item.id)).size).toBe(list.length);
    for (const item of list) {
      expect(categories.has(item.category), item.id).toBe(true);
      expect(item.region, item.id).toBeTruthy();
      expect(item.lines, item.id).toBe(templateDrafts(item.id, "")?.drafts.length);
    }
  });

  it("covers AI broadly", () => {
    const ai = list.filter((item) => item.category === "ai").map((item) => item.id);
    expect(ai.length).toBeGreaterThanOrEqual(10);
    for (const id of ["ai-copilot", "ai-agents", "ai-ptu", "ai-docs", "ai-contact-center", "ai-gpu-aks", "ai-training", "ai-mlops", "ai-content", "ai-search"]) {
      expect(ai).toContain(id);
    }
  });

  it("prices model tokens under Foundry Models, where Azure OpenAI is billed now", () => {
    for (const item of list) {
      for (const draft of templateDrafts(item.id, "")?.drafts ?? []) {
        expect(draft.serviceName, `${item.id}: ${String(draft.role)}`).not.toBe("Azure OpenAI");
      }
    }
  });

  it("opens a template in its own region unless the caller picks one", () => {
    expect(templateDrafts("ai-copilot", "")?.drafts[0].region).toBe("eastus");
    expect(templateDrafts("ai-copilot", "westeurope")?.drafts[0].region).toBe("westeurope");
    expect(templateDrafts("ai-rag", "")?.drafts.find((draft) => draft.role === "Private endpoints")?.region).toBe("Global");
  });
});

describe("enterprise sample architectures", () => {
  it("includes SAP, migration, HPC, dev/test, archive, multi-region and vision templates", () => {
    const ids = templateList().map((item) => item.id);
    for (const id of ["sap-hana", "ecommerce", "windows-migration", "hpc-batch", "dev-test", "backup-archive", "web-active-active", "ai-vision"]) expect(ids).toContain(id);
  });

  it("keeps the active-active secondary in its own region when the caller picks another", () => {
    const drafts = templateDrafts("web-active-active", "westeurope")?.drafts ?? [];
    expect(drafts.some((draft) => draft.region === "westus3" && draft.lockRegion === true)).toBe(true);
    expect(templateDrafts("web-active-active", "westus3")?.drafts.some((draft) => draft.region === "eastus")).toBe(true);
  });
});
