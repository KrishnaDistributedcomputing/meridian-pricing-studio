import { beforeEach, describe, expect, it, vi } from "vitest";
import { rateLimit, userFromRequest, type SessionUser } from "@/lib/auth";
import { getDeploymentResources } from "@/lib/deployment-resources";
import { GET } from "./route";

vi.mock("@/lib/auth", () => ({ userFromRequest: vi.fn(), rateLimit: vi.fn() }));
vi.mock("@/lib/deployment-resources", () => ({ getDeploymentResources: vi.fn() }));

const admin = { id: "a", orgId: "org", role: "admin", platformAdmin: true } as SessionUser;
const read = (query = "") => GET(new Request("https://app.example/api/admin/azure-resources" + query));

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(userFromRequest).mockResolvedValue(admin);
  vi.mocked(rateLimit).mockResolvedValue(true);
  vi.mocked(getDeploymentResources).mockImplementation(async (days) => ({
    days, fetchedAt: new Date().toISOString(), resources: [],
  }));
});

describe("Azure resource dashboard API", () => {
  it("requires authentication, platform access and an active organization before reading", async () => {
    vi.mocked(userFromRequest).mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ ...admin, platformAdmin: false })
      .mockResolvedValueOnce({ ...admin, orgId: null });
    for (const status of [401, 403, 403]) {
      const response = await read();
      expect(response.status).toBe(status);
      expect(response.headers.get("cache-control")).toContain("no-store");
    }
    expect(getDeploymentResources).not.toHaveBeenCalled();
  });

  it("limits the request to a single supported time window", async () => {
    for (const query of ["?days=2", "?days=1&days=7", "?resourceId=other", "?days="]) {
      expect((await read(query)).status).toBe(400);
    }
    expect(getDeploymentResources).not.toHaveBeenCalled();
  });

  it("uses a private response and defaults to the last 24 complete hours", async () => {
    expect((await (await read()).json()).days).toBe(1);
    const week = await read("?days=7");
    expect(week.headers.get("cache-control")).toBe("private, no-store");
    expect((await week.json()).days).toBe(7);
    expect(rateLimit).toHaveBeenCalledWith("deployment:a", 30, 60);
  });

  it("stops excessive reads and never returns raw failures", async () => {
    vi.mocked(rateLimit).mockResolvedValueOnce(false);
    expect((await read()).status).toBe(429);
    expect(getDeploymentResources).not.toHaveBeenCalled();
    vi.mocked(getDeploymentResources).mockRejectedValueOnce(new Error("internal context"));
    const failure = await read();
    expect(failure.status).toBe(503);
    expect(await failure.text()).not.toContain("internal context");
  });
});
