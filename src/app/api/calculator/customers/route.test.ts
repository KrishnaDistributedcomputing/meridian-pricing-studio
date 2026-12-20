import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as auth from "@/lib/auth";
import * as db from "@/lib/db";
import * as rbac from "@/lib/rbac";
import { orgId } from "@/lib/tenant";
import { GET } from "./route";

const user: auth.SessionUser = {
  id: "u1", username: "test", role: "member", email: "", displayName: "", emailVerified: false,
  platformAdmin: false, orgId: "active-org", orgName: "Org", orgSlug: "active", orgRole: "member", orgKind: "partner",
};
const request = () => new Request("https://example.test/api/calculator/customers?orgId=other-org&status=archived");

describe("calculator customer pricing", () => {
  beforeEach(() => {
    vi.spyOn(auth, "userFromRequest").mockResolvedValue(user);
    vi.spyOn(rbac, "checkPermission").mockResolvedValue(false);
    vi.spyOn(db, "sql").mockResolvedValue([]);
  });
  afterEach(() => { vi.restoreAllMocks(); });

  it("requires a session, an active organization and a workspace permission", async () => {
    vi.mocked(auth.userFromRequest).mockResolvedValueOnce(null).mockResolvedValueOnce({ ...user, orgId: null });
    expect((await GET(request())).status).toBe(401);
    expect((await GET(request())).status).toBe(403);
    expect(rbac.checkPermission).not.toHaveBeenCalled();
    expect((await GET(request())).status).toBe(403);
    expect(db.sql).not.toHaveBeenCalled();
  });

  it.each(["sheets:create", "customers:manage", "sheets:view_negotiated_pricing"])(
    "returns only active customer pricing in the selected org for %s", async (permission) => {
      vi.mocked(rbac.checkPermission).mockImplementation(async (id, name, scope) =>
        orgId() === "active-org" && id === user.id && scope?.resourceType === "workspace" && name === permission);
      const row = { id: "id1", name: "Account", agreement: "ea", currency: "CAD", region: "canadacentral" };
      vi.mocked(db.sql).mockResolvedValueOnce([
        { ...row, discount_pct: "8.25", contact_email: "private@example.test", notes: "private" },
        { ...row, id: "id2", agreement: "payg", discount_pct: 2 },
      ]);
      const response = await GET(request());
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toContain("no-store");
      expect(db.sql).toHaveBeenCalledWith(expect.stringMatching(/from customers where org_id = \$1 and status = 'active'/i), ["active-org"]);
      expect(await response.json()).toEqual({ customers: [
        { ...row, discountPct: 8.25 }, { ...row, id: "id2", agreement: "payg", discountPct: 0 },
      ] });
    },
  );

  it("does not expose database messages", async () => {
    vi.mocked(rbac.checkPermission).mockResolvedValueOnce(true);
    vi.mocked(db.sql).mockRejectedValueOnce(new Error("private details"));
    const response = await GET(request());
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("private details");
  });
});
