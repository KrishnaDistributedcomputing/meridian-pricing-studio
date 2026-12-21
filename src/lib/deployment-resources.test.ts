import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDeploymentResources } from "./deployment-resources";

const root = "/subscriptions/11111111-1111-1111-1111-111111111111/resourceGroups/rg-demo/providers/";
const site = root + "Microsoft.Web/sites/demo";
const plan = root + "Microsoft.Web/serverfarms/demo-plan";
const postgres = root + "Microsoft.DBforPostgreSQL/flexibleServers/demo-db";
const identity = "http://127.0.0.1:41418/MSI/token";
const now = "2026-05-08T11:23:45.000Z";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(now));
  vi.stubEnv("MERIDIAN_AZURE_SITE_ID", "");
  vi.stubEnv("MERIDIAN_AZURE_PLAN_ID", "");
  vi.stubEnv("MERIDIAN_AZURE_POSTGRES_ID", "");
  vi.stubEnv("IDENTITY_ENDPOINT", identity);
  vi.stubEnv("IDENTITY_HEADER", "identity-secret");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function mockAzure(arm: (url: URL) => Response) {
  const fetcher = vi.fn(async (url: URL) => {
    if (url.hostname === "127.0.0.1") return Response.json({ access_token: "token-secret" });
    return arm(url);
  });
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}

describe("Azure deployment inventory", () => {
  it("leaves unconfigured resources empty and rejects a different type, extra paths and URL parameters", async () => {
    const fetcher = mockAzure(() => Response.json({}));
    expect((await getDeploymentResources(1)).resources.every((r) => r.status === "unconfigured")).toBe(true);
    vi.stubEnv("MERIDIAN_AZURE_SITE_ID", plan);
    vi.stubEnv("MERIDIAN_AZURE_PLAN_ID", plan + "/config");
    vi.stubEnv("MERIDIAN_AZURE_POSTGRES_ID", postgres + "?x=1");
    const snapshot = await getDeploymentResources(7);
    expect(snapshot.resources.map((r) => r.name)).toEqual([null, null, null]);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("reads only configured IDs, keeps credentials server-side, summarizes hourly periods and coalesces reads", async () => {
    vi.stubEnv("MERIDIAN_AZURE_SITE_ID", site);
    vi.stubEnv("MERIDIAN_AZURE_PLAN_ID", plan);
    vi.stubEnv("MERIDIAN_AZURE_POSTGRES_ID", postgres);
    const fetcher = mockAzure((url) => {
      if (!url.pathname.endsWith("/metrics")) {
        if (url.pathname === site) return Response.json({ location: "eastus", properties: {
          state: "Running", siteConfig: { linuxFxVersion: "NODE|22-lts", appSettings: ["app-secret"] },
        } });
        if (url.pathname === plan) return Response.json({ sku: { name: "B1", capacity: 2 }, properties: { status: "Ready" } });
        return Response.json({ properties: { storage: { storageSizeGB: 32 }, backup: { backupRetentionDays: 7 }, administratorLogin: "private-login" } });
      }
      const names = url.searchParams.get("metricnames")!.split(",");
      const [start, end] = url.searchParams.get("timespan")!.split("/").map(Date.parse);
      const data = Array.from({ length: (end - start) / 3_600_000 }, (_, i) => ({
        timeStamp: new Date(start + i * 3_600_000).toISOString(), total: 2, average: i % 2 ? 30 : 10,
      }));
      return Response.json({ value: names.map((value) => ({ name: { value }, timeseries: [{ data }] })) });
    });

    const [day, same] = await Promise.all([getDeploymentResources(1), getDeploymentResources(1)]);
    expect(day).toEqual(same);
    expect(fetcher).toHaveBeenCalledTimes(7);
    expect(fetcher).toHaveBeenCalledWith(
      new URL(identity + "?api-version=2019-08-01&resource=https%3A%2F%2Fmanagement.azure.com%2F"),
      expect.objectContaining({ redirect: "error", headers: { "X-IDENTITY-HEADER": "identity-secret" } }),
    );
    for (const [url] of fetcher.mock.calls.slice(1)) {
      expect(url.origin).toBe("https://management.azure.com");
      expect([site, plan, postgres]).toContain(url.pathname.replace("/providers/Microsoft.Insights/metrics", ""));
      expect(fetcher).toHaveBeenCalledWith(url, expect.objectContaining({ headers: { Authorization: "Bearer token-secret" } }));
      if (url.pathname.endsWith("/metrics")) {
        expect(url.searchParams.get("timespan")).toBe("2026-05-07T11:00:00.000Z/2026-05-08T11:00:00.000Z");
        expect(url.searchParams.get("aggregation")).toBe(url.pathname.startsWith(site) ? "total" : "average");
      }
    }
    expect(JSON.stringify(day)).not.toMatch(/secret|private-login/);
    const [app, hosting, db] = day.resources;
    expect(day.resources.every((r) => r.status === "ready")).toBe(true);
    expect(app).toMatchObject({ state: "Running", region: "eastus", name: "demo", portalUrl: "https://portal.azure.com/#resource" + site + "/overview" });
    expect(app.metrics[0].value).toBe(48);
    expect(hosting).toMatchObject({ sku: "B1", details: [{ label: "Instances", value: "2" }] });
    expect(hosting.metrics[0].value).toBe(20);
    expect(db.metrics[3]).toMatchObject({ label: "Active connections", unit: "count", value: 20 });
    expect(db.details.map((d) => d.value)).toEqual(["32 GiB", "7 days"]);

    const week = await getDeploymentResources(7);
    expect(week.resources[0].metrics[0].trend).toHaveLength(168);
    expect(week.resources[0].metrics[0].value).toBe(336);
    vi.setSystemTime(Date.parse(now) + 301_000);
    expect((await getDeploymentResources(1)).fetchedAt).not.toBe(day.fetchedAt);
  });

  it("keeps zeros, gaps and access failures distinct without leaking response text", async () => {
    vi.stubEnv("MERIDIAN_AZURE_SITE_ID", site);
    vi.stubEnv("MERIDIAN_AZURE_PLAN_ID", plan);
    mockAzure((url) => {
      if (url.pathname.startsWith(plan)) return new Response("sensitive-error", { status: 403 });
      if (url.pathname === site) return Response.json({ properties: { state: "Stopped" } });
      const data = [{ timeStamp: "2026-05-07T12:00:00Z", total: 0 }, { timeStamp: "2026-05-08T11:00:00Z", total: 20 }];
      return Response.json({ value: [{ name: { value: "Requests" }, timeseries: [{ data }] }] });
    });
    const { resources } = await getDeploymentResources(1);
    expect(resources.map((r) => r.status)).toEqual(["partial", "unavailable", "unconfigured"]);
    expect(resources[0].metrics[0].trend.slice(0, 3)).toEqual([null, 0, null]);
    expect(resources[0].metrics.map((m) => m.value)).toEqual([0, null]);
    expect(JSON.stringify(resources)).not.toContain("sensitive-error");
  });

  it("returns non-sensitive unavailable states if the identity service times out", async () => {
    vi.stubEnv("MERIDIAN_AZURE_SITE_ID", site);
    const fetcher = vi.fn().mockRejectedValue(new Error("sensitive-error"));
    vi.stubGlobal("fetch", fetcher);
    const result = await getDeploymentResources(1);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(result.resources[0].status).toBe("unavailable");
    expect(JSON.stringify(result)).not.toContain("sensitive-error");
  });

  it("does not send a managed identity header to a public host", async () => {
    vi.stubEnv("MERIDIAN_AZURE_POSTGRES_ID", postgres);
    vi.stubEnv("IDENTITY_ENDPOINT", "https://example.com/msi/token");
    const fetcher = mockAzure(() => Response.json({}));
    const result = await getDeploymentResources(1);
    expect(fetcher).not.toHaveBeenCalled();
    expect(result.resources[2].status).toBe("unavailable");
  });

  it("retains resource details when the metrics response is incomplete or malformed", async () => {
    vi.stubEnv("MERIDIAN_AZURE_PLAN_ID", plan);
    mockAzure((url) => url.pathname === plan
      ? Response.json({ properties: { status: "Ready" } })
      : Response.json({ value: "unexpected" }));
    const result = await getDeploymentResources(7);
    expect(result.resources[1]).toMatchObject({ status: "partial", state: "Ready" });
    expect(result.resources[1].metrics.map((m) => m.value)).toEqual([null, null]);
  });
});
