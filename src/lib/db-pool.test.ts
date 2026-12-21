import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";

const client = { query: vi.fn(async (_text: string) => ({ rows: [] })), release: vi.fn() };
const query = vi.fn(async (_text: string) => ({ rows: [] }));
const connect = vi.fn(async () => client);
const configs = vi.fn();
vi.mock("pg", () => ({
  default: {
    Pool: class extends EventEmitter {
      constructor(options: unknown) { super(); configs(options); }
      query = query;
      connect = connect;
    },
  },
}));

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("Postgres pool resilience", () => {
  it("handles a dropped pricing connection separately from the app database", async () => {
    vi.stubGlobal("pricingPool", undefined);
    vi.stubEnv("PRICING_DATABASE_URL", "postgresql://fixture.invalid/pricing");
    const { pricingSql } = await import("./pricing-context/db");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await pricingSql("select 1");
    const pool = (globalThis as unknown as { pricingPool: EventEmitter }).pricingPool;
    expect(pool.emit("error", new Error("sensitive"))).toBe(true);
    expect(log.mock.calls).toEqual([["Idle database connection closed", "UNKNOWN"]]);
    await pricingSql("select 2");
    expect(configs).toHaveBeenCalledOnce();
    expect(configs).toHaveBeenCalledWith(expect.objectContaining({ max: 4, connectionTimeoutMillis: 10_000 }));
  });

  it("bounds connection acquisition, handles an idle disconnect and shares one pool with transactions", async () => {
    vi.stubGlobal("dbPool", undefined);
    vi.stubEnv("DATABASE_URL", "postgresql://fixture.invalid/db");
    const { sql, withTransaction } = await import("./db");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await withTransaction(async run => { await run("select 1"); });
    expect(client.release).toHaveBeenCalledOnce();
    expect(client.query.mock.calls.map(([text]) => text)).toEqual(["begin", "select 1", "commit"]);
    const pool = (globalThis as unknown as { dbPool: EventEmitter }).dbPool;
    const lost = Object.assign(new Error("private connection details"), { code: "ECONNRESET" });
    expect(pool.emit("error", lost)).toBe(true);
    expect(pool.emit("error", { code: "private connection details" })).toBe(true);
    expect(log.mock.calls).toEqual([
      ["Idle database connection closed", "ECONNRESET"],
      ["Idle database connection closed", "UNKNOWN"],
    ]);
    query.mockRejectedValueOnce(lost);
    await expect(sql("insert into example values (1)")).rejects.toBe(lost);
    expect(query).toHaveBeenCalledOnce();
    await expect(sql("select 2")).resolves.toEqual([]);
    expect(configs).toHaveBeenCalledOnce();
    expect(configs).toHaveBeenCalledWith(expect.objectContaining({ max: 5, connectionTimeoutMillis: 10_000 }));
    expect(pool.listenerCount("error")).toBe(1);
  });
});
