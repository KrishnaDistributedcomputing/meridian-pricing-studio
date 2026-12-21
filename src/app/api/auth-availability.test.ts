import { afterEach, describe, expect, it, vi } from "vitest";
import * as db from "@/lib/db";
import * as auth from "@/lib/auth";
import * as password from "@/lib/password";
import { GET, POST } from "./[...slug]/route";

const origin = "https://meridian.example";
function submit(action: string, body = "{}", source = origin) {
  return POST(new Request(origin + "/api/auth/" + action, {
    method: "POST", headers: { origin: source, "content-type": "application/json" }, body,
  }), { params: Promise.resolve({ slug: ["auth", action] }) });
}

afterEach(() => vi.restoreAllMocks());

describe("account endpoint availability", () => {
  it.each(["login", "register", "forgot-password", "reset-password"])("sanitizes a failed %s without retry", async action => {
    const broken = Object.assign(new Error("sensitive connection details"), { code: "57P03" });
    const calls = vi.spyOn(db, "sql").mockRejectedValue(broken);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const response = await submit(action);
    expect(calls).toHaveBeenCalledOnce();
    expect(response.status).toBe(503);
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(await response.text()).not.toContain("sensitive");
    expect(log.mock.calls).toEqual([["Account request failed", "57P03"]]);
  });

  it("keeps readiness read-only and sanitizes a checkout timeout", async () => {
    const calls = vi.spyOn(db, "sql").mockRejectedValue(new Error("timeout exceeded when trying to connect"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const response = await GET(new Request(origin + "/api/auth/status"), { params: Promise.resolve({ slug: ["auth", "status"] }) });
    expect(response.status).toBe(503);
    expect(log.mock.calls).toEqual([["Account status unavailable", "POOL_TIMEOUT"]]);
    expect(calls).toHaveBeenCalledOnce();
    expect(calls.mock.calls[0][0]).toMatch(/^select 1 from users/);
  });

  it("distinguishes duplicate usernames from a failed account insert", async () => {
    vi.spyOn(auth, "rateLimit").mockResolvedValue(true);
    vi.spyOn(auth, "loginAvailable").mockResolvedValue(true);
    vi.spyOn(password, "hashPassword").mockResolvedValue("fixture");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const insert = vi.spyOn(db, "sql")
      .mockRejectedValueOnce({ code: "23505" })
      .mockRejectedValueOnce({ code: "ETIMEDOUT" });
    const value = "Example-only-47";
    const body = JSON.stringify({ username: "demo.user", organization: "Test org", password: value, confirm: value });
    const duplicate = await submit("register", body);
    expect(duplicate.status).toBe(400);
    expect(await duplicate.text()).toContain("already taken");
    const unavailable = await submit("register", body);
    expect(unavailable.status).toBe(503);
    expect(await unavailable.text()).not.toContain("already taken");
    expect(insert).toHaveBeenCalledTimes(2);
    expect(log.mock.calls).toEqual([["Account request failed", "ETIMEDOUT"]]);
  });

  it("preserves origin, rate limits and validation while a failed server call stays private", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const rate = vi.spyOn(auth, "rateLimit").mockResolvedValueOnce(false).mockResolvedValue(true);
    vi.spyOn(auth, "loginAvailable").mockResolvedValue(true);
    expect((await submit("login", "{}", "https://other.example")).status).toBe(403);
    expect(rate).not.toHaveBeenCalled();
    expect((await submit("login")).status).toBe(429);
    expect((await submit("login", "{")).status).toBe(400);
    expect((await submit("login")).status).toBe(401);
    expect(log).not.toHaveBeenCalled();
    rate.mockRejectedValueOnce(Object.assign(new Error("private details"), { code: "private details" }));
    const failed = await submit("login");
    expect(failed.status).toBe(500);
    expect(await failed.text()).not.toContain("private");
    expect(log.mock.calls).toEqual([["Account request failed", "UNKNOWN"]]);
  });
});
