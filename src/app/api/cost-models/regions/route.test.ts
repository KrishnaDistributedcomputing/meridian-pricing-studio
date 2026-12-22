import {afterEach, expect, it, vi} from "vitest";
import * as auth from "@/lib/auth";
import * as coverage from "@/lib/cost-models/region-prices";
import {GET} from "./route";

const get = (query = "id=tenant-gateway") => GET(new Request("https://example.test/api/cost-models/regions?"+query));
afterEach(()=>vi.restoreAllMocks());

it("accepts only a published id and no caller filters",async()=>{
  const query = vi.spyOn(coverage,"regionalCoverage");
  for (const invalid of ["","id=unknown","id=ai&id=ai","id=ai&filter=arbitrary"]) expect((await get(invalid)).status).toBe(400);
  expect(query).not.toHaveBeenCalled();
});
it("coalesces concurrent lookups, limits freshness and never caches failures as exclusions",async()=>{
  const limit = vi.spyOn(auth,"rateLimit").mockResolvedValue(true);
  const data = {id:"tenant-gateway",primary:{},secondary:{},checks:{primary:["Standard v2"],secondary:[]},fetchedAt:new Date().toISOString()};
  const query = vi.spyOn(coverage,"regionalCoverage").mockResolvedValue(data);
  const [first,second] = await Promise.all([get(),get()]);
  expect(query).toHaveBeenCalledTimes(1);
  expect(first.headers.get("cache-control")).toContain("s-maxage=600");
  expect(await second.json()).toEqual(data);
  query.mockRejectedValueOnce(Error("Request failed"));
  const failed = await get();
  expect(failed.status).toBe(503);
  expect(failed.headers.get("cache-control")).toContain("no-store");
  limit.mockResolvedValue(false);
  expect((await get()).status).toBe(429);
});
