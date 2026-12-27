import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as activity from "@/lib/activity";
import * as auth from "@/lib/auth";
import * as retail from "@/lib/azure/client";
import { costModels } from "@/lib/cost-models/catalog";
import * as pricing from "@/lib/cost-models/pricing";
import { BATCH_SIZE, type CostModel, type ModelQuote, type ModelResult } from "@/lib/cost-models/types";
import { blankDocument } from "@/lib/pricing/types";
import * as rbac from "@/lib/rbac";
import * as sheets from "@/lib/sheets";
import { orgId } from "@/lib/tenant";
import { GET, POST } from "./route";
import { POST as save } from "./save/route";

const user: auth.SessionUser = {
  id: "u1", username: "test", role: "member", email: "", displayName: "", emailVerified: false,
  platformAdmin: false, orgId: "active-org", orgName: "Org", orgSlug: "active", orgRole: "member", orgKind: "partner",
};
const url = "https://example.test/api/cost-models";
const model = costModels[0];
const values = model.inputs.map(input => input.initial);
const preview = { id: model.id, values };
const saving = { ...preview, name: "  Forecast  ", expected: "reviewed" };
const document = blankDocument({ name: "Forecast" });

function post(body: unknown, site = "same-origin") {
  return new Request(url, {
    method: "POST", body: JSON.stringify(body),
    headers: { "sec-fetch-site": site, "content-type": "application/json" },
  });
}

function priced(model: CostModel, values: number[], now = Date.now()) {
  const quote: ModelQuote = {
    id: model.id, values, source: "live", fingerprint: "reviewed", pricedAt: new Date(now).toISOString(),
    monthly: 42, annual: 504, upfront: 0, lines: [],
  };
  return { quote, document };
}

describe("landing cost model routes", () => {
  beforeEach(() => {
    vi.spyOn(auth, "rateLimit").mockResolvedValue(true);
    vi.spyOn(auth, "userFromRequest").mockResolvedValue(user);
    vi.spyOn(rbac, "checkPermission").mockImplementation(async () => orgId() === user.orgId);
    vi.spyOn(pricing, "priceModel").mockImplementation(async (model, values) => priced(model, values));
    vi.spyOn(retail, "withLivePrices");
    vi.spyOn(activity, "recordActivity").mockResolvedValue();
    vi.spyOn(sheets, "createSheet").mockImplementation(async () => {
      expect(orgId()).toBe(user.orgId);
      return {
        id: "new", name: document.name, document, owner: user.username, permission: "owner",
        createdAt: "", updatedAt: "", revision: "1",
      };
    });
  });
  afterEach(() => { vi.restoreAllMocks(); });

  it("rejects an incompatible gateway region on preview and save before any pricing or writes",async()=>{
    const gateway = costModels.find(item=>item.id==="tenant-gateway")!;
    const input = {id:gateway.id,region:"canadacentral",values:gateway.inputs.map(i=>i.initial)};
    for (const response of [await POST(post(input)),await save(post({...input,name:"Review",expected:"old"}))]) {
      expect(response.status).toBe(422);
      expect((await response.json()).error).toContain("GPT-5 mini");
    }
    expect(pricing.priceModel).not.toHaveBeenCalled();
    expect(sheets.createSheet).not.toHaveBeenCalled();
  });

  it("fetches just the visible architecture and shares its in-flight quote with the landing batch",async()=>{
    const path=url+"?batch=0&id="+model.id;
    const [one,group]=await Promise.all([GET(new Request(path)),GET(new Request(url+"?batch=0"))]);
    expect((await one.json()).results.map((row:ModelResult)=>row.id)).toEqual([model.id]);
    expect((await group.json()).results.length).toBe(BATCH_SIZE);
    expect(pricing.priceModel).toHaveBeenCalledTimes(BATCH_SIZE);
    for(const request of [path+"&id="+model.id,url+"?id="+model.id,url+"?batch=1&id="+model.id])
      expect((await GET(new Request(request))).status).toBe(400);
  });

  it("exposes only anonymous defaults in the shared cache, in catalog order", async () => {
    const ids: string[] = [];
    for (let start = 0; start < costModels.length; start += BATCH_SIZE) {
      const response = await GET(new Request(url + "?batch=" + start / BATCH_SIZE));
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toContain("s-maxage=300");
      const body = await response.json() as { results: ModelResult[] };
      expect(body.results).toHaveLength(Math.min(BATCH_SIZE, costModels.length - start));
      for (const result of body.results) {
        ids.push(result.id);
        expect(result.quote?.id).toBe(result.id);
        expect(result).not.toHaveProperty("document");
      }
    }
    expect(ids).toEqual(costModels.map(model => model.id));
    expect(auth.userFromRequest).not.toHaveBeenCalled();
    expect(sheets.createSheet).not.toHaveBeenCalled();
  });

  it("limits shared cache lifetime to the oldest contributing price and never caches incomplete batches", async () => {
    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now);
    const old = now - (6 * 3600 - 90) * 1000;
    vi.mocked(pricing.priceModel).mockResolvedValueOnce(priced(model, values, old));
    const response = await GET(new Request(url));
    expect(response.headers.get("cache-control")).toContain("s-maxage=90,");
    vi.mocked(pricing.priceModel).mockRejectedValueOnce(new Error("sensitive data"));
    const partial = await GET(new Request(url));
    expect(partial.headers.get("cache-control")).toContain("no-store");
    const { results } = await partial.json() as { results: ModelResult[] };
    expect(results[0].error).toBeTruthy();
    expect(results[0].error).not.toContain("sensitive data");
    expect(results[0].quote).toBeUndefined();
    expect(results[1].quote?.monthly).toBe(42);
  });

  it("shares only in-flight default lookups across concurrent page loads", async () => {
    const [a, b] = await Promise.all([GET(new Request(url)), GET(new Request(url))]);
    expect(await a.json()).toEqual(await b.json());
    expect(pricing.priceModel).toHaveBeenCalledTimes(BATCH_SIZE);
    await GET(new Request(url));
    expect(pricing.priceModel).toHaveBeenCalledTimes(BATCH_SIZE * 2);
  });

  it("rejects unknown or unbounded price requests before contacting Azure", async () => {
    for (const query of ["-1", "0.5", "0&batch=1", "10000", "0&filter=test"]) {
      expect((await GET(new Request(url + "?batch=" + query))).status).toBe(400);
    }
    for (const body of [null, [], { ...preview, id: "unknown" }, { ...preview, values: [] },
      { ...preview, values: values.map(() => Number.MAX_SAFE_INTEGER) }, { ...preview, refresh: "true" },
      { ...preview, document }, { ...preview, filter: "abc" }]) {
      expect((await POST(post(body))).status).toBe(400);
    }
    expect((await POST(post("a".repeat(8193)))).status).toBe(413);
    expect((await POST(post(preview, "cross-site"))).status).toBe(403);
    expect(pricing.priceModel).not.toHaveBeenCalled();
  });

  it("isolates cached currencies and binds preview and save to the same currency", async () => {
    for (const currency of ["", "usd", "XYZ", null, 1]) {
      expect((await POST(post({...preview, currency}))).status).toBe(400);
      expect((await save(post({...saving, currency}))).status).toBe(400);
    }
    for (const query of ["?currency=USD&currency=EUR","?currency=XYZ"])
      expect((await GET(new Request(url+query))).status).toBe(400);
    expect(pricing.priceModel).not.toHaveBeenCalled();
    await Promise.all(["USD", "CAD"].map(code => GET(new Request(url+"?currency="+code))));
    expect(pricing.priceModel).toHaveBeenCalledTimes(2 * BATCH_SIZE);
    expect((await POST(post({...preview,currency:"EUR"}))).status).toBe(200);
    expect(pricing.priceModel).toHaveBeenCalledWith(model, values, undefined, "EUR");
    expect((await save(post({...saving,currency:"EUR"}))).status).toBe(201);
    expect(pricing.priceModel).toHaveBeenCalledWith(model, values, document.name, "EUR");
  });

  it("prices and saves the same region and rejects unknown locations or extra sites before lookup", async () => {
    for (const bad of [{ region: "global" }, {region:"missing"}, {secondaryRegion:"eastus"}, {region:null}]) {
      expect((await POST(post({...preview, ...bad}))).status).toBe(400);
    }
    expect(pricing.priceModel).not.toHaveBeenCalled();
    const target = {...model, region:"uksouth"};
    expect((await POST(post({...preview, region:"uksouth"}))).status).toBe(200);
    expect(pricing.priceModel).toHaveBeenCalledWith(target, values, undefined, "USD");
    expect((await save(post({...saving, region:"uksouth"}))).status).toBe(201);
    expect(pricing.priceModel).toHaveBeenCalledWith(target, values, document.name, "USD");
  });

  it("prices anonymous previews privately and bypasses the retail cache only on explicit refresh", async () => {
    const response = await POST(post(preview));
    expect(await response.json()).toEqual({ id: model.id, quote: expect.objectContaining({ values, monthly: 42 }) });
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(retail.withLivePrices).not.toHaveBeenCalled();
    expect((await POST(post({ ...preview, refresh: true }))).status).toBe(200);
    expect(retail.withLivePrices).toHaveBeenCalledOnce();
    expect(auth.userFromRequest).not.toHaveBeenCalled();
    expect(sheets.createSheet).not.toHaveBeenCalled();
  });

  it("enforces same-origin, authenticated workspace permissions and retail throttles before pricing", async () => {
    expect((await save(post(saving, "cross-site"))).status).toBe(403);
    expect(auth.userFromRequest).not.toHaveBeenCalled();
    vi.mocked(auth.userFromRequest).mockResolvedValueOnce(null).mockResolvedValueOnce({ ...user, orgId: null });
    expect((await save(post(saving))).status).toBe(401);
    expect((await save(post(saving))).status).toBe(403);
    vi.mocked(rbac.checkPermission).mockResolvedValueOnce(false);
    expect((await save(post(saving))).status).toBe(403);
    expect(auth.rateLimit).not.toHaveBeenCalled();
    vi.mocked(auth.rateLimit).mockResolvedValue(false);
    expect((await save(post(saving))).status).toBe(429);
    expect((await POST(post(preview))).status).toBe(429);
    expect((await GET(new Request(url))).status).toBe(429);
    expect(pricing.priceModel).not.toHaveBeenCalled();
    expect(sheets.createSheet).not.toHaveBeenCalled();
  });

  it("rejects changes to the document and requires a name and reviewed fingerprint", async () => {
    for (const changes of [{ name: " " }, { name: "a".repeat(141) }, { name: "bad\nname" }, { expected: "" },
      { expected: {} }, { document }, { orgId: "elsewhere" }, { values: [] }]) {
      expect((await save(post({ ...saving, ...changes }))).status).toBe(400);
    }
    expect(pricing.priceModel).not.toHaveBeenCalled();
    expect(sheets.createSheet).not.toHaveBeenCalled();
  });

  it("requires review again when rates change and never saves an unavailable price", async () => {
    const changed = await save(post({ ...saving, expected: "previous" }));
    expect(changed.status).toBe(409);
    expect(await changed.json()).toEqual({ error: expect.any(String), quote: expect.objectContaining({ fingerprint: "reviewed" }) });
    vi.mocked(pricing.priceModel).mockRejectedValue(new Error("private"));
    for (const response of [await save(post(saving)), await POST(post(preview))]) {
      expect(response.status).toBe(503);
      expect(response.headers.get("cache-control")).toContain("no-store");
      expect(await response.text()).not.toContain("private");
    }
    expect(sheets.createSheet).not.toHaveBeenCalled();
    expect(activity.recordActivity).not.toHaveBeenCalled();
  });

  it("stores only the reviewed, freshly priced server document in the active workspace", async () => {
    const response = await save(post(saving));
    expect(response.status).toBe(201);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.json()).toEqual({ sheetId: "new" });
    expect(rbac.checkPermission).toHaveBeenCalledWith(user.id, "sheets:create", { resourceType: "workspace" });
    expect(retail.withLivePrices).toHaveBeenCalledOnce();
    expect(pricing.priceModel).toHaveBeenCalledWith(model, values, document.name, "USD");
    expect(sheets.createSheet).toHaveBeenCalledWith(user, document);
    expect(activity.recordActivity).toHaveBeenCalledWith(user.orgId, user.id, expect.objectContaining({ resourceId: "new" }), document.name);
  });
});
