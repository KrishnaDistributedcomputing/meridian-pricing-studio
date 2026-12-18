import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import {
  availableActions,
  capacityRegister,
  monthlyFor,
  nextStatus,
  priceOptions,
  quotaFamily,
  quotaWarning,
  sanitizeCapacityInput,
} from "./capacity-core";

const requester = { isRequester: true, canApprove: false };
const approver = { isRequester: false, canApprove: true };

describe("capacity requests", () => {
  it("validates an ask and normalises the SKU", () => {
    expect(sanitizeCapacityInput({ title: "ab", sku: "D4s_v5", region: "eastus", quantity: 2 }).ok).toBe(false);
    const ok = sanitizeCapacityInput({ title: " GPU cluster ", sku: "NC24ads_A100_v4", region: "eastus", quantity: "8", neededBy: "2027-02-01", commitment: "ri-1" });
    expect(ok.ok).toBe(true);
    if (!ok.ok) return;
    expect(ok.value.sku).toBe("Standard_NC24ads_A100_v4");
    expect(ok.value.quantity).toBe(8);
    expect(ok.value.title).toBe("GPU cluster");
    const spaced = sanitizeCapacityInput({ title: "Spaced region", sku: "D4s_v5", region: "East US", quantity: 1 });
    expect(spaced.ok && spaced.value.region).toBe("eastus");
    expect(sanitizeCapacityInput({ title: "Bad region", sku: "D4s_v5", region: "east-us!", quantity: 1 }).ok).toBe(false);
    expect(sanitizeCapacityInput({ title: "Too many", sku: "D4s_v5", region: "eastus", quantity: 20000 }).ok).toBe(false);
  });

  it("maps sizes to their quota family", () => {
    expect(quotaFamily("Standard_D4s_v5")).toBe("Ds_v5");
    expect(quotaFamily("Standard_NC24ads_A100_v4")).toBe("NCads_A100_v4");
    expect(quotaFamily("Standard_E16-4ds_v5")).toBe("Eds_v5");
  });

  it("runs the approval workflow and only lets approvers decide", () => {
    expect(nextStatus("draft", "submit", requester)).toEqual({ ok: true, status: "submitted" });
    expect(nextStatus("submitted", "approve", requester).ok).toBe(false);
    expect(nextStatus("submitted", "approve", approver)).toEqual({ ok: true, status: "approved" });
    expect(nextStatus("submitted", "reject", approver, "").ok).toBe(false);
    expect(nextStatus("submitted", "reject", approver, "Use West US 2")).toEqual({ ok: true, status: "rejected" });
    expect(nextStatus("approved", "fulfil", approver)).toEqual({ ok: true, status: "fulfilled" });
    expect(nextStatus("fulfilled", "cancel", approver).ok).toBe(false);
    expect(nextStatus("rejected", "reopen", requester)).toEqual({ ok: true, status: "draft" });
    expect(nextStatus("draft", "submit", { isRequester: false, canApprove: false }).ok).toBe(false);
    expect(availableActions("submitted", requester)).toEqual(["cancel"]);
    expect(availableActions("submitted", approver)).toEqual(["approve", "reject", "cancel"]);
  });

  it("prices the ask under every purchase option", () => {
    const rates = { payg: 0.192, sp1: 0.15, sp3: 0.1, ri1: 1000, ri3: 1800 };
    const options = priceOptions(rates, 4, 12);
    const by = Object.fromEntries(options.map((option) => [option.commitment, option]));
    expect(by.payg.monthly).toBeCloseTo(560.64, 2);
    expect(by["capacity-reservation"].monthly).toBe(by.payg.monthly);
    expect(by["ri-1"].monthly).toBeCloseTo(333.33, 2);
    expect(by["ri-3"].monthly).toBeCloseTo(200, 2);
    expect(by["sp-3"].monthly).toBeCloseTo(292, 2);
    expect(by["ri-1"].termTotal).toBeCloseTo(4000, 0);
    expect(by["ri-3"].savingsPct).toBeGreaterThan(0.6);
    expect(priceOptions({ payg: 1 }, 1, 12).find((option) => option.commitment === "ri-1")?.monthly).toBeNull();
    expect(monthlyFor(rates, 4, "ri-3")).toBeCloseTo(200, 2);
    expect(monthlyFor(null, 4, "payg")).toBeNull();
  });

  it("rolls approved asks into the register against quota", () => {
    const base = { sku: "Standard_D4s_v5", region: "eastus", family: "Ds_v5", vcpusPerUnit: 4, monthlyEstimate: 100 };
    const register = capacityRegister(
      [
        { ...base, id: "a", quantity: 10, status: "approved" },
        { ...base, id: "b", quantity: 5, status: "fulfilled", sku: "Standard_D8s_v5", vcpusPerUnit: 8 },
        { ...base, id: "c", quantity: 4, status: "submitted" },
        { ...base, id: "d", quantity: 50, status: "draft" },
        { ...base, id: "e", quantity: 50, status: "rejected" },
      ],
      [{ region: "eastus", family: "ds_v5", vcpuLimit: 96 }, { region: "westus2", family: "NCads_A100_v4", vcpuLimit: 48 }],
    );
    expect(register).toHaveLength(2);
    const row = register[0];
    expect(row.committedVcpus).toBe(80);
    expect(row.pendingVcpus).toBe(16);
    expect(row.limit).toBe(96);
    expect(row.headroom).toBe(16);
    expect(row.overQuota).toBe(false);
    expect(row.monthly).toBe(200);
    expect(row.skus).toEqual(["Standard_D4s_v5", "Standard_D8s_v5"]);
    expect(quotaWarning(row, 16)).toBe("");
    expect(quotaWarning(row, 32)).toMatch(/past the 96 vCPU quota/);
    expect(quotaWarning(register[1], 8)).toBe("");
    expect(quotaWarning(undefined, 8)).toMatch(/No vCPU quota/);
  });

  it("applies the migration, enforces the workflow states and grants approvers", async () => {
    const db = new PGlite();
    for (const dir of ["migrations", "db/migrations"]) {
      for (const file of (await readdir(dir)).filter((name) => name.endsWith(".sql")).sort()) {
        await db.exec(await readFile(`${dir}/${file}`, "utf8"));
      }
    }
    await db.query("insert into users (id, username, password_hash) values ('u1', 'alex', 'hash')");
    const org = await db.query<{ id: string }>("select id from organizations limit 1");
    const orgId = org.rows[0]?.id ?? "org-default";
    await db.query(
      "insert into capacity_requests (id, org_id, title, sku, region, quantity, vcpus_per_unit, family, requested_by) values ('cap_a', $1, 'GPU cluster', 'Standard_NC24ads_A100_v4', 'eastus', 4, 24, 'NCads_A100_v4', 'u1')",
      [orgId],
    );
    await expect(db.query("update capacity_requests set status = 'shipped' where id = 'cap_a'")).rejects.toThrow();
    await expect(db.query("update capacity_requests set quantity = 0 where id = 'cap_a'")).rejects.toThrow();
    await db.query("insert into capacity_quotas (org_id, region, family, vcpu_limit) values ($1, 'eastus', 'NCads_A100_v4', 96)", [orgId]);
    await expect(db.query("insert into capacity_quotas (org_id, region, family, vcpu_limit) values ($1, 'eastus', 'NCads_A100_v4', 48)", [orgId])).rejects.toThrow();
    const admin = await db.query<{ ok: boolean }>("select 'capacity:approve' = any(permissions) as ok from rbac_roles where id = 'role-admin'");
    expect(admin.rows[0].ok).toBe(true);
    await db.close();
  });
});

describe("capacity placement", () => {
  const base = { title: "Zonal ask", sku: "Standard_D4s_v5", quantity: 2 };
  it("keeps a zone only in a region that has zones", () => {
    const zonal = sanitizeCapacityInput({ ...base, region: "eastus", placement: "zonal", zone: 2 });
    expect(zonal.ok && zonal.value).toMatchObject({ placement: "zonal", zone: 2 });
    const noZones = sanitizeCapacityInput({ ...base, region: "northcentralus", placement: "zonal", zone: 2 });
    expect(noZones.ok && noZones.value).toMatchObject({ placement: "regional", zone: null });
    expect(sanitizeCapacityInput({ ...base, region: "eastus", placement: "zonal", zone: 4 }).ok).toBe(false);
    const regional = sanitizeCapacityInput({ ...base, region: "eastus", zone: 1 });
    expect(regional.ok && regional.value).toMatchObject({ placement: "regional", zone: null });
  });
});
