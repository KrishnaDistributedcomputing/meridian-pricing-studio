import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import * as retail from "@/lib/azure/client";
import { sql } from "@/lib/db";

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined }),
}));

const { GET, POST } = await import("./[...slug]/route");

const probe = "Virtual Machines Test Probe";

describe("public catalog rate selection", () => {
  const service = "Azure Local";
  const meter: retail.RetailItem = {
    serviceName: service, serviceFamily: "Compute", productName: service, skuName: "Standard", armSkuName: "",
    meterName: "Monthly Service Fee", meterId: "fee", unitOfMeasure: "1/Month", type: "Consumption",
    armRegionName: "Global", location: "Global", tierMinimumUnits: 0, currencyCode: "USD", retailPrice: 10, unitPrice: 10,
  };
  const answer = (items: retail.RetailItem[]) => vi.spyOn(retail, "queryPrices").mockResolvedValue({
    items, fetchedAt: "2026-12-21T12:00:00Z", source: "live",
  });
  async function read(params: Record<string, string>, path = "catalog/rates") {
    const response = await GET(new Request(`http://127.0.0.1:3456/api/${path}?${new URLSearchParams(params)}`), {
      params: Promise.resolve({ slug: path.split("/") }),
    });
    expect(response.status).toBe(200);
    return response.json();
  }
  afterEach(() => { vi.restoreAllMocks(); });

  it("retrieves just the chosen product before applying the 60-meter display limit", async () => {
    const other = { ...meter, productName: "Azure Local with disconnected operations" };
    const lookup = answer([...Array.from({ length: 65 }, (_, i) => ({ ...other, meterName: "Core " + i })),
      { ...meter, armRegionName: "eastus" }, { ...meter, currencyCode: "CAD" }, meter]);
    const result = await read({ service, product: service, region: "Global" });
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({ productName: service, armRegionName: "Global", retailPrice: 10 });
    expect(lookup.mock.calls[0][0].filter).toBe("serviceName eq 'Azure Local' and productName eq 'Azure Local' and armRegionName eq 'Global'");
  });

  it("offers actual regional and Global PAYG scopes without substituting their prices", async () => {
    const lookup = answer([...Array.from({ length: 85 }, (_, i) => ({ ...meter, armRegionName: "US Gov", meterName: "Core " + i })),
      { ...meter, armRegionName: "CanadaCentral" }, meter]);
    const result = await read({ service, region: "eastus", product: service });
    expect(result).toMatchObject({ items: [], regions: ["canadacentral"], global: true });
    expect(lookup.mock.calls[1][0].filter).toBe("serviceName eq 'Azure Local' and productName eq 'Azure Local'");
  });

  it("ignores unknown regions, other products and unpriceable Global meters", async () => {
    answer([{ ...meter, armRegionName: "US Gov" }, { ...meter, armRegionName: "" },
      { ...meter, productName: "Azure Local with disconnected operations" },
      { ...meter, type: "Reservation" }, { ...meter, tierMinimumUnits: 5 }]);
    expect(await read({ service, region: "eastus", product: service })).toMatchObject({ items: [], regions: [], global: false });
  });

  it("keeps free-text meter searches separate from an exact product filter", async () => {
    const lookup = answer([meter]);
    const result = await read({ q: "Fee", region: "global" }, "prices/search");
    expect(result.items).toHaveLength(1);
    expect(lookup.mock.calls[0][0].filter).toContain("contains(productName, 'Fee')");
    expect(lookup.mock.calls[0][0].filter).toContain("contains(meterName, 'Fee')");
    expect(lookup.mock.calls[0][0].filter).not.toContain("productName eq");
  });
});

describe("public catalog reads", () => {
  afterAll(async () => {
    await sql("delete from catalog_services where service_name = $1", [probe]);
  });

  it("returns service families to a signed-out visitor", async () => {
    await sql(
      `insert into catalog_services (service_family, service_name, seen_count)
       values ('Compute', $1, 3)
       on conflict (service_family, service_name) do update set seen_count = excluded.seen_count`,
      [probe],
    );
    const response = await GET(new Request(`http://127.0.0.1:3456/api/catalog?q=${encodeURIComponent(probe)}`), {
      params: Promise.resolve({ slug: ["catalog"] }),
    });
    expect(response.status).toBe(200);
    const body = await response.json() as {
      services: { serviceFamily: string; serviceName: string }[];
      families: { name: string; count: number }[];
    };
    expect(body.services).toEqual([{ serviceFamily: "Compute", serviceName: probe, seenCount: 3 }]);
    expect(body.families).toEqual([{ name: "Compute", count: 1 }]);

    const products = await GET(new Request("http://127.0.0.1:3456/api/catalog/products?service=Virtual%20Machines"), {
      params: Promise.resolve({ slug: ["catalog", "products"] }),
    });
    expect(products.status).toBe(200);

    const rates = await GET(new Request("http://127.0.0.1:3456/api/catalog/rates"), {
      params: Promise.resolve({ slug: ["catalog", "rates"] }),
    });
    expect(rates.status).toBe(200);

    const prices = await GET(new Request("http://127.0.0.1:3456/api/prices"), {
      params: Promise.resolve({ slug: ["prices"] }),
    });
    expect(prices.status).toBe(200);

    const crawl = await POST(new Request("http://127.0.0.1:3456/api/catalog/crawl", {
      method: "POST",
      headers: { origin: "http://127.0.0.1:3456" },
    }), { params: Promise.resolve({ slug: ["catalog", "crawl"] }) });
    expect(crawl.status).toBe(401);

    const sheets = await GET(new Request("http://127.0.0.1:3456/api/sheets"), {
      params: Promise.resolve({ slug: ["sheets"] }),
    });
    expect(sheets.status).toBe(401);
  });
});
