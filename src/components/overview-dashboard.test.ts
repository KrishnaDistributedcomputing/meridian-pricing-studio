import { describe, expect, it } from "vitest";
import { sheetsForCustomer, totalsByCurrency } from "./overview-dashboard";

function sheet(id: string, extra: Partial<Parameters<typeof sheetsForCustomer>[0][number]>) {
  return { id, name: id, updatedAt: "2026-12-01T00:00:00.000Z", items: 1, monthly: 100, annual: 1200, upfront: 0, tco3y: 3600, currency: "USD", region: "eastus", clientId: null, clientName: "", projectName: "", ...extra };
}

describe("customer overview", () => {
  const contoso = { id: "cus_aaaaaaaaaaaaaaaaaaaaaaaa", name: "Contoso" };
  const sheets = [
    sheet("linked", { clientId: contoso.id, clientName: "Contoso Ltd" }),
    sheet("named", { clientName: " contoso " }),
    sheet("other-link", { clientId: "cus_bbbbbbbbbbbbbbbbbbbbbbbb", clientName: "Contoso" }),
    sheet("none", {}),
  ];

  it("takes linked sheets and unlinked sheets that name the customer", () => {
    expect(sheetsForCustomer(sheets, contoso).map((item) => item.id)).toEqual(["linked", "named"]);
  });

  it("never adds amounts in different currencies together", () => {
    const totals = totalsByCurrency([sheet("a", { monthly: 10 }), sheet("b", { monthly: 5 }), sheet("c", { monthly: 7, currency: "CAD" })]);
    expect(totals.get("USD")).toMatchObject({ monthly: 15, count: 2 });
    expect(totals.get("CAD")).toMatchObject({ monthly: 7, count: 1 });
  });
});
