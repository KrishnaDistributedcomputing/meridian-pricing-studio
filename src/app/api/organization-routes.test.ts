import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as activity from "@/lib/activity";
import * as auth from "@/lib/auth";
import { blankDocument } from "@/lib/pricing/types";
import * as rbac from "@/lib/rbac";
import * as sheets from "@/lib/sheets";
import { hasOrg, orgId } from "@/lib/tenant";
import * as capacity from "./capacity/[[...path]]/route";
import * as customers from "./customers/[[...path]]/route";
import * as feedback from "./feedback/[[...path]]/route";
import * as sheetRoutes from "./sheets/[[...path]]/route";
import * as teams from "./teams/[[...path]]/route";
import * as users from "./users/[[...path]]/route";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));

const routes = { capacity, customers, feedback, sheets: sheetRoutes, teams, users };
const origin = "http://127.0.0.1:3456";
const member: auth.SessionUser = {
  id: "u1", username: "ada", displayName: "Ada", email: "", emailVerified: false,
  role: "member", platformAdmin: false, orgId: "org-test", orgName: "Test",
  orgSlug: "test", orgRole: "member", orgKind: "partner",
};

afterEach(() => { vi.restoreAllMocks(); });

describe.each(Object.entries(routes))("/api/%s", (name, route) => {
  const url = `${origin}/api/${name}`;
  const base = { params: Promise.resolve({}) };

  it("requires a session", async () => {
    const response = await route.GET(new Request(url), base);
    expect(response.status).toBe(401);
  });

  it("requires an active organization", async () => {
    vi.spyOn(auth, "userFromRequest").mockResolvedValue({ ...member, orgId: null, orgRole: null });
    const response = await route.GET(new Request(url), base);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "no_org" });
  });

  it("rejects cross-origin writes before reading the session", async () => {
    const session = vi.spyOn(auth, "userFromRequest").mockResolvedValue(null);
    const request = new Request(url, { method: "POST", headers: { origin: "https://other.example" } });
    expect((await route.POST(request, base)).status).toBe(403);
    expect(session).not.toHaveBeenCalled();
  });
});

describe("PATCH /api/sheets/:id", () => {
  function patch(body: string) {
    const request = new Request(`${origin}/api/sheets/s1`, {
      method: "PATCH", headers: { origin, "content-type": "application/json" }, body,
    });
    return sheetRoutes.PATCH(request, { params: Promise.resolve({ path: ["s1"] }) });
  }

  beforeEach(() => {
    vi.spyOn(auth, "userFromRequest").mockResolvedValue(member);
    vi.spyOn(activity, "withActivity").mockImplementation((_family, _request, _path, _user, handle) => handle());
    vi.spyOn(rbac, "checkPermission").mockResolvedValue(true);
  });

  it("keeps the full activity path and scopes the save to the session organization", async () => {
    const save = vi.spyOn(sheets, "saveSheet").mockImplementation(async (id, owner): Promise<sheets.SheetRecord> => {
      expect(orgId()).toBe(member.orgId);
      return { id, owner, revision: "rev2", name: "Test", document: blankDocument(), permission: "edit", createdAt: "", updatedAt: "" };
    });
    const response = await patch('{"document":{"name":"Test"},"expectedRevision":"rev1"}');
    expect(response.status).toBe(200);
    expect(activity.withActivity).toHaveBeenCalledWith("app", expect.any(Request), ["sheets", "s1"], member, expect.any(Function));
    expect(rbac.checkPermission).toHaveBeenCalledWith(member.id, "sheets:edit", { resourceType: "sheet", resourceId: "s1" });
    expect(save).toHaveBeenCalledWith("s1", member.id, { name: "Test" }, "rev1");
    expect(hasOrg()).toBe(false);
  });

  it("rejects malformed revisions before saving", async () => {
    const save = vi.spyOn(sheets, "saveSheet");
    const response = await patch('{"document":{},"expectedRevision":42}');
    expect(response.status).toBe(400);
    expect(save).not.toHaveBeenCalled();
  });

  it("returns a JSON error for a malformed body", async () => {
    const response = await patch("{");
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "The request was not valid JSON." });
  });

  it("hides internal errors from the response", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(sheets, "saveSheet").mockRejectedValue(new Error("database detail"));
    const response = await patch("{}");
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "Something went wrong." });
  });
});

it("requires edit permission before refreshing a sheet's prices", async () => {
  vi.spyOn(auth, "userFromRequest").mockResolvedValue(member);
  vi.spyOn(activity, "withActivity").mockImplementation((_family, _request, _path, _user, handle) => handle());
  const permission = vi.spyOn(rbac, "checkPermission").mockResolvedValue(false);
  const refresh = vi.spyOn(sheets, "checkSheetPrices");
  const request = new Request(`${origin}/api/sheets/s1/price-check`, { method: "POST", headers: { origin } });
  const response = await sheetRoutes.POST(request, { params: Promise.resolve({ path: ["s1", "price-check"] }) });
  expect(response.status).toBe(403);
  expect(permission).toHaveBeenCalledWith(member.id, "sheets:edit", { resourceType: "sheet", resourceId: "s1" });
  expect(refresh).not.toHaveBeenCalled();
});
