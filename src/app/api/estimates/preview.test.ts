import ExcelJS from "exceljs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as rbac from "@/lib/rbac";
import * as auth from "@/lib/auth";
import * as parser from "@/lib/estimates/parser";
import { POST } from "./[[...path]]/route";

const user: auth.SessionUser = {
  id: "u1", username: "test", role: "member", email: "", displayName: "", emailVerified: false,
  platformAdmin: false, orgId: "active-org", orgName: "Org", orgSlug: "active", orgRole: "member", orgKind: "partner",
};
const csv = "EstimateName,MonthlyTotal,Currency\nCompute,12,CAD";
const multipart = { "content-type": "multipart/form-data; boundary=TestBoundary" };
const json = { "content-type": "application/json" };
function preview(body: BodyInit, headers: Record<string, string> = {}) {
  const init: RequestInit & { duplex: "half" } = {
    method: "POST", body, duplex: "half", headers: { "sec-fetch-site": "same-origin", ...headers },
  };
  return POST(new Request("https://example.test/api/estimates/preview", init), { params: Promise.resolve({ path: ["preview"] }) });
}

describe("estimate preview upload", () => {
  beforeEach(() => {
    vi.spyOn(auth, "userFromRequest").mockResolvedValue(user);
    vi.spyOn(auth, "rateLimit").mockResolvedValue(true);
    vi.spyOn(parser, "parseUpload");
  });
  afterEach(() => { vi.restoreAllMocks(); });

  it("checks origin, session, active organization and rate limit before parsing", async () => {
    expect((await preview("", { "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect(auth.userFromRequest).not.toHaveBeenCalled();
    vi.mocked(auth.userFromRequest).mockResolvedValueOnce(null).mockResolvedValueOnce({ ...user, orgId: null });
    expect((await preview("")).status).toBe(401);
    expect((await preview("")).status).toBe(403);
    expect(auth.rateLimit).not.toHaveBeenCalled();
    vi.mocked(auth.rateLimit).mockResolvedValueOnce(false);
    expect((await preview("")).status).toBe(429);
    expect(parser.parseUpload).not.toHaveBeenCalled();
  });

  it("preserves the itemized currency, SKU and amounts from a real multipart workbook", async () => {
    const workbook = new ExcelJS.Workbook();
    workbook.addWorksheet("Estimate").addRows([
      ["Estimate name", "Preview"], ["Currency", "CAD"], ["Monthly total", "12.50"], ["Upfront total", "144"],
      ["Service", "Custom name", "Region", "SKU", "Monthly cost", "Upfront cost"],
      ["Virtual Machines", "App", "Canada Central", "Standard_D4s_v5", "12.50", "144"],
    ]);
    const form = new FormData();
    form.set("file", new File([new Uint8Array(await workbook.xlsx.writeBuffer())], "estimate.xlsx"));
    const response = await preview(form);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, kind: "single", estimate: {
      currency: "CAD", monthlyTotal: "12.50", upfrontTotal: "144",
      lines: [{ service: "Virtual Machines", sku: "Standard_D4s_v5", monthlyCost: "12.50", upfrontCost: "144" }],
    } });
  });

  it("reads browser multipart files, pasted tables and mapped rows without saving", async () => {
    const form = new FormData();
    form.set("file", new File([csv], "example.csv"));
    const rows = [{ EstimateName: "Compute", MonthlyTotal: "12", Currency: "CAD" }];
    for (const result of [await preview(form), await preview(JSON.stringify({ paste: csv }), json),
      await preview(JSON.stringify({ mappedRows: rows }), json)]) {
      expect(result.status).toBe(200);
      expect(result.headers.get("cache-control")).toContain("no-store");
      expect(await result.json()).toMatchObject({ ok: true, kind: "bulk", counts: { valid: 1 } });
    }
    expect(parser.parseUpload).toHaveBeenCalledOnce();
  });

  it("bounds declared and actual sizes before form parsing, including absent or understated lengths", async () => {
    expect((await preview("", { ...multipart, "content-length": String(16 * 1024 * 1024) })).status).toBe(413);
    const chunk = new Uint8Array(1024 * 1024);
    for (const headers of [multipart, { ...multipart, "content-length": "1" }, json]) {
      const cancel = vi.fn();
      let chunks = 17;
      const body = new ReadableStream<Uint8Array>({
        pull(controller) {
          if (chunks-- > 0) controller.enqueue(chunk);
          else controller.close();
        },
        cancel,
      });
      expect((await preview(body, headers)).status).toBe(413);
      expect(cancel).toHaveBeenCalledOnce();
    }
    expect(parser.parseUpload).not.toHaveBeenCalled();
  });

  it("rejects unsupported encodings and malformed input without echoing it", async () => {
    expect((await preview("plain text")).status).toBe(415);
    expect((await preview("", { ...multipart, "content-encoding": "gzip" })).status).toBe(415);
    expect((await preview("bad multipart", multipart)).status).toBe(400);
    for (const text of ["{", "null", '{"paste":42}', '{"mappedRows":[null]}']) {
      expect((await preview(text, json)).status).toBe(400);
    }
    expect(parser.parseUpload).not.toHaveBeenCalled();
  });

  it("rejects invalid bulk rows and large comment bodies before storage", async () => {
    vi.spyOn(rbac, "checkPermission").mockResolvedValue(true);
    function send(path: string[], body: string) {
      return POST(new Request("https://example.test/api/estimates/" + path.join("/"), {
        method: "POST", body, headers: { "sec-fetch-site": "same-origin", ...json },
      }), { params: Promise.resolve({ path }) });
    }
    expect((await send(["bulk"], JSON.stringify({ importId: "batch", rows: [null] }))).status).toBe(400);
    expect((await send(["item", "comments"], JSON.stringify({ body: "a".repeat(65536) }))).status).toBe(413);
  });

  it("never exposes unexpected parser errors", async () => {
    const form = new FormData();
    form.set("file", new File([csv], "example.csv"));
    vi.mocked(parser.parseUpload).mockRejectedValueOnce(new Error("private details"));
    const result = await preview(form);
    expect(result.status).toBe(500);
    expect(await result.text()).not.toContain("private details");
  });
});
