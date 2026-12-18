import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { PERMISSIONS, decidePermission, permissionList, scrubAuditText } from "./rbac-catalog";

describe("rbac decisions", () => {
  it("keeps owners and legacy members working, and honors assignments", () => {
    expect(decidePermission({
      isAdmin: true,
      resourcePermissions: [],
      matchedAssignmentPermissions: [],
      hasAnyAssignment: false,
      permission: "admin:manage_rbac",
      resourceType: "workspace",
    })).toBe(true);
    expect(decidePermission({
      isAdmin: false,
      resourcePermissions: ["sheets:delete"],
      matchedAssignmentPermissions: [],
      hasAnyAssignment: true,
      permission: "sheets:delete",
      resourceType: "sheet",
    })).toBe(true);
    expect(decidePermission({
      isAdmin: false,
      resourcePermissions: [],
      matchedAssignmentPermissions: [],
      hasAnyAssignment: false,
      permission: "sheets:create",
      resourceType: "workspace",
    })).toBe(true);
    expect(decidePermission({
      isAdmin: false,
      resourcePermissions: [],
      matchedAssignmentPermissions: ["sheets:read"],
      hasAnyAssignment: true,
      permission: "sheets:create",
      resourceType: "workspace",
    })).toBe(false);
    expect(decidePermission({
      isAdmin: false,
      resourcePermissions: [],
      matchedAssignmentPermissions: ["sheets:read"],
      hasAnyAssignment: true,
      permission: "sheets:read",
      resourceType: "estimate",
    })).toBe(true);
    expect(decidePermission({
      isAdmin: false,
      resourcePermissions: [],
      matchedAssignmentPermissions: [],
      hasAnyAssignment: false,
      permission: "teams:manage",
      resourceType: "team",
    })).toBe(false);
  });

  it("redacts urls and prices from audit text", () => {
    expect(scrubAuditText("role_created")).toBe("role_created");
    expect(scrubAuditText("https://azure.microsoft.com/pricing/calculator/?x=1")).toBe("redacted");
    expect(scrubAuditText("120.50")).toBe("redacted");
  });
});

describe("rbac migration", () => {
  it("seeds the built-in roles and blocks nothing in the catalog", async () => {
    const db = new PGlite();
    for (const name of ["001_init.sql", "002_accounts.sql", "004_teams.sql", "005_saved_estimates.sql", "006_rbac.sql", "007_email_verified.sql", "008_customers.sql", "009_feedback.sql"]) {
      const path = name.startsWith("00") && name < "004" ? `migrations/${name}` : `db/migrations/${name}`;
      const sql = name === "001_init.sql" || name === "002_accounts.sql"
        ? await readFile(`migrations/${name}`, "utf8")
        : await readFile(`db/migrations/${name}`, "utf8");
      await db.exec(sql);
      expect(path).toContain(name);
    }
    const roles = await db.query<{ slug: string; is_system: boolean; permissions: unknown }>(
      "select slug, is_system, permissions from rbac_roles order by slug",
    );
    expect(roles.rows.map((row) => row.slug)).toEqual(["admin", "costing-editor", "costing-owner", "costing-viewer", "finops-auditor"]);
    expect(roles.rows.every((row) => row.is_system === true)).toBe(true);
    const admin = roles.rows.find((row) => row.slug === "admin");
    expect(permissionList(admin?.permissions).sort()).toEqual([...PERMISSIONS].sort());
    const viewer = roles.rows.find((row) => row.slug === "costing-viewer");
    expect(permissionList(viewer?.permissions)).toEqual(["sheets:read"]);
    const auditor = roles.rows.find((row) => row.slug === "finops-auditor");
    expect(permissionList(auditor?.permissions).sort()).toEqual(["admin:view_audit", "sheets:export", "sheets:read"]);
    await db.exec(await readFile("db/migrations/006_rbac.sql", "utf8"));
    const again = await db.query<{ count: string }>("select count(*)::text as count from rbac_roles");
    expect(again.rows[0].count).toBe("5");
    await db.close();
  });
});
