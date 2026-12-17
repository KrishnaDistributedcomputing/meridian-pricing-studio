import { afterAll, describe, expect, it, vi } from "vitest";
import { sql } from "@/lib/db";

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined }),
}));

const { GET, POST } = await import("./[...slug]/route");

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
