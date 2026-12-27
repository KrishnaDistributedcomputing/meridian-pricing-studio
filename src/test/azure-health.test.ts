import { beforeEach, expect, test, vi } from "vitest";
import { sql } from "@/lib/db";
import { GET } from "@/app/api/health/route";

vi.mock("@/lib/db", () => ({ sql: vi.fn() }));
const revision = "a".repeat(40);
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("MERIDIAN_SCHEMA_MODE", "external");
  vi.stubEnv("DATABASE_URL", "fixture");
  vi.stubEnv("MERIDIAN_PACKAGE_REVISION", revision);
  return () => { vi.unstubAllEnvs(); };
});

test("only a ready restricted database returns the deployed revision", async () => {
  vi.mocked(sql).mockResolvedValueOnce([{ ready: true }]);
  const response = await GET();
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({ ready: true, revision });
  expect(vi.mocked(sql).mock.calls[0][0]).toContain("current_user = 'meridian_runtime'");
});

test("unready databases and driver failures disclose no details", async () => {
  vi.mocked(sql).mockResolvedValueOnce([{ ready: false }]).mockRejectedValueOnce(new Error("internal error"));
  for (let i = 0; i < 2; i++) {
    const response = await GET();
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ ready: false });
  }
});

test.each(["MERIDIAN_SCHEMA_MODE", "MERIDIAN_PACKAGE_REVISION", "DATABASE_URL"])("requires %s before querying", async key => {
  vi.stubEnv(key, "");
  expect((await GET()).status).toBe(503);
  expect(sql).not.toHaveBeenCalled();
});
