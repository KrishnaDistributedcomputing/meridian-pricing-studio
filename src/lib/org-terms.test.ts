import { describe, expect, it } from "vitest";
import { orgKindOf, orgTerms } from "./org-terms";
import { activityFor, eventLabel } from "@/components/page-extras";

describe("organization kind", () => {
  it("names records and tags by what the organization prices for", () => {
    expect(orgTerms("partner")).toMatchObject({ records: "Customers", tags: ["businessUnit", "department"] });
    expect(orgTerms("business_unit")).toMatchObject({ records: "Business units", tags: ["department"] });
    expect(orgTerms("department")).toMatchObject({ records: "Departments", tags: [] });
    expect(orgKindOf("anything else")).toBe("partner");
  });
});

describe("page activity", () => {
  it("picks the audit trail for the page", () => {
    expect(activityFor("/s/abc")).toEqual({ type: "sheet", id: "abc" });
    expect(activityFor("/estimates/e1")).toEqual({ type: "estimate", id: "e1" });
    expect(activityFor("/customers")).toEqual({ type: "customer" });
    expect(activityFor("/catalog")).toBeNull();
    expect(eventLabel("sheet_edited")).toBe("Sheet edited");
  });
});
