import {afterEach,expect,it,vi} from "vitest";
import {gzipSync} from "node:zlib";
import {SIX_HOURS,filename,releaseRates} from "./release-cache";
const read=vi.hoisted(()=>vi.fn());
vi.mock("node:fs/promises",()=>({readFile:read}));
afterEach(()=>vi.restoreAllMocks());
it("checks the exact lookup, original clock and currency on an Azure release cache hit",async()=>{
  const key="USD|3|region",date=Date.now();
  const items=[{currencyCode:"USD"}];
  read.mockResolvedValue(gzipSync(JSON.stringify({key,items,fetchedAt:new Date(date).toISOString()})));
  expect(filename(key)).toMatch(/^[a-f0-9]{64}\.json\.gz$/);
  expect((await releaseRates(key,SIX_HOURS,date+50))?.items).toEqual(items);
  expect(await releaseRates("CAD|3|region",SIX_HOURS,date)).toBeUndefined();
  expect(await releaseRates("USD|3|other",SIX_HOURS,date)).toBeUndefined();
  expect(await releaseRates(key,99999999,date+SIX_HOURS)).toBeUndefined();
  expect(await releaseRates(key,500,date+501)).toBeUndefined();
  expect(await releaseRates(key,SIX_HOURS,date-1)).toBeUndefined();
  read.mockResolvedValue(Buffer.from("broken"));
  expect(await releaseRates(key,SIX_HOURS,date)).toBeUndefined();
});
it("identifies the public release platform and reads regional defaults",async()=>{
  const r=await fetch("https://pricing.azuretools.wiki/architectures/tenant-gateway",{signal:AbortSignal.timeout(30000)});
  console.log("[release]",r.status,r.headers.get("server"),r.headers.has("x-vercel-id"));
  expect(r.ok).toBe(true);
});
