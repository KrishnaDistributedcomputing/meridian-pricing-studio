import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import * as retail from "@/lib/azure/client";
import { sql } from "@/lib/db";

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined }),
}));

const catalog = await import("./catalog/[[...path]]/route");
const pricing = await import("./prices/[[...path]]/route");
const context = await import("./pricing-context/[[...path]]/route");
const sheetsApi = await import("./sheets/[[...path]]/route");
const fallback = await import("./[...slug]/route");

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
    const api = path.startsWith("catalog/") ? catalog : pricing;
    const response = await api.GET(new Request(`http://127.0.0.1:3456/api/${path}?${new URLSearchParams(params)}`), {
      params: Promise.resolve({ path: path.split("/").slice(1) }),
    });
    expect(response.status).toBe(200);
    return response.json();
  }
  afterEach(() => { vi.restoreAllMocks(); });

  it("uses a dated cross rate and rejects stale, unsupported or missing currency pairs", async () => {
    const fx = (to: string) => pricing.GET(new Request("http://127.0.0.1:3456/api/prices/display-fx?from=CAD&to=" + to),
      {params:Promise.resolve({path:["display-fx"]})});
    const mock = vi.spyOn(retail,"queryPrices").mockImplementation(async ({currency}) => ({
      items: [{ ...meter, serviceName:"Virtual Machines", armRegionName:"eastus", armSkuName:"Standard_D2s_v5",
        productName:"Virtual Machines Dsv5 Series", meterName:"D2s v5", skuName:"D2s v5", unitOfMeasure:"1 Hour",
        currencyCode:currency, retailPrice:currency==="CAD"?0.15:currency==="USD"?0.10:0.09 }],
      source:"cache",fetchedAt:currency==="EUR"?"2026-12-20T14:00:00Z":"2026-12-21T10:00:00Z",
    }));
    expect((await fx("XXX")).status).toBe(400);
    expect((await fx("CAD")).status).toBe(400);
    expect(mock).not.toHaveBeenCalled();
    const result = await (await fx("EUR")).json();
    expect(result).toMatchObject({from:"CAD",to:"EUR",fetchedAt:"2026-12-20T14:00:00Z"});
    expect(result.rate).toBeCloseTo(0.6,8);
    mock.mockResolvedValue({items:[],source:"stale",fetchedAt:"2026-12-20T10:00:00Z"});
    expect((await fx("EUR")).status).toBe(503);
  });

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
    const response = await catalog.GET(new Request(`http://127.0.0.1:3456/api/catalog?q=${encodeURIComponent(probe)}`), {
      params: Promise.resolve({}),
    });
    expect(response.status).toBe(200);
    const body = await response.json() as {
      services: { serviceFamily: string; serviceName: string }[];
      families: { name: string; count: number }[];
    };
    expect(body.services).toEqual([{ serviceFamily: "Compute", serviceName: probe, seenCount: 3 }]);
    expect(body.families).toEqual([{ name: "Compute", count: 1 }]);

    const products = await catalog.GET(new Request("http://127.0.0.1:3456/api/catalog/products?service=Virtual%20Machines"), {
      params: Promise.resolve({ path: ["products"] }),
    });
    expect(products.status).toBe(200);

    const rates = await catalog.GET(new Request("http://127.0.0.1:3456/api/catalog/rates"), {
      params: Promise.resolve({ path: ["rates"] }),
    });
    expect(rates.status).toBe(200);

    const prices = await pricing.GET(new Request("http://127.0.0.1:3456/api/prices"), {
      params: Promise.resolve({}),
    });
    expect(prices.status).toBe(200);

    const crawl = await catalog.POST(new Request("http://127.0.0.1:3456/api/catalog/crawl", {
      method: "POST",
      headers: { origin: "http://127.0.0.1:3456" },
    }), { params: Promise.resolve({ path: ["crawl"] }) });
    expect(crawl.status).toBe(401);

    const sheets = await sheetsApi.GET(new Request("http://127.0.0.1:3456/api/sheets"), {
      params: Promise.resolve({}),
    });
    expect(sheets.status).toBe(401);
  });
});

describe("public and protected reads", () => {
  const request = (path: string) => new Request(`http://127.0.0.1:3456/api/${path}`);
  const params = (...path: string[]) => ({ params: Promise.resolve({ path }) });

  it("keeps the price search alias public and protects the refresh dashboard", async () => {
    const search = await pricing.GET(request("prices/search"), params("search"));
    expect(await search.json()).toEqual({ items: [] });
    expect((await pricing.GET(request("prices/refresh"), params("refresh"))).status).toBe(401);
  });

  it("allows service queries but requires a session for pricing context status", async () => {
    const detail = await context.GET(request("pricing-context/service"), params("service"));
    expect(detail.status).toBe(400);
    expect((await context.GET(request("pricing-context/status"), params("status"))).status).toBe(401);
  });

  it("requires cron authorization at both job URLs", async () => {
    const prices = await pricing.GET(request("prices/refresh/cron"), params("refresh", "cron"));
    const build = await context.GET(request("pricing-context/cron"), params("cron"));
    for (const response of [prices, build]) {
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: "Not allowed." });
    }
  });

  it("answers session checks for signed-out visitors", async () => {
    const response = await fallback.GET(request("auth/session"), { params: Promise.resolve({ slug: ["auth", "session"] }) });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ user: null });
  });
});
