import { afterAll, describe, expect, it, vi } from "vitest";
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
