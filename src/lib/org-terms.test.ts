import { describe, expect, it } from "vitest";
import { orgKindOf, orgTerms } from "./org-terms";

describe("organization kind", () => {
  it("names records and tags by what the organization prices for", () => {
    expect(orgTerms("partner")).toMatchObject({ records: "Customers", tags: ["businessUnit", "department"] });
    expect(orgTerms("business_unit")).toMatchObject({ records: "Business units", tags: ["department"] });
    expect(orgTerms("department")).toMatchObject({ records: "Departments", tags: [] });
    expect(orgKindOf("anything else")).toBe("partner");
  });
});
