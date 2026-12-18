import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { applyCustomerTerms, sanitizeCustomer } from "./customer-terms";
import { blankDocument } from "./pricing/types";

const ACME = { id: "cus_0123456789abcdef01234567", name: "Acme", discountPct: 12, supportPlan: "standard" as const, devTestEligible: false };

describe("customer terms", () => {
  it("validates customer details", () => {
    expect(sanitizeCustomer({ name: "A" })).toEqual({ ok: false, error: expect.stringContaining("at least 2") });
    expect(sanitizeCustomer({ name: "Acme", agreement: "ea", discountPct: 60 }).ok).toBe(false);
    expect(sanitizeCustomer({ name: "Acme", contactEmail: "not-an-email" }).ok).toBe(false);
    const ok = sanitizeCustomer({ name: "  Acme \n Corp ", agreement: "payg", discountPct: 20, currency: "XXX", region: "West Europe!", supportPlan: "gold", billingAddress: "1 Main St\nSpringfield" });
    expect(ok.ok).toBe(true);
    if (!ok.ok) return;
    expect(ok.customer.name).toBe("Acme Corp");
    expect(ok.customer.discountPct).toBe(0); // pay as you go has no agreement discount
    expect(ok.customer.currency).toBe("USD");
    expect(ok.customer.region).toBe("eastus");
    expect(ok.customer.supportPlan).toBe("basic");
    expect(ok.customer.billingAddress).toBe("1 Main St\nSpringfield");
  });

  it("puts the customer's name and terms on a sheet and switches off Dev/Test when not eligible", () => {
    const sheet = { ...blankDocument(), clientName: "typed by hand", eaDiscountPct: 3, supportPlan: "basic" as const, devTest: true, currency: "EUR" as const };
    const linked = applyCustomerTerms(sheet, ACME);
    expect(linked).toMatchObject({ clientId: ACME.id, clientName: "Acme", eaDiscountPct: 12, supportPlan: "standard", devTest: false, currency: "EUR" });
    expect(applyCustomerTerms(sheet, { ...ACME, devTestEligible: true }).devTest).toBe(true);
    const unlinked = applyCustomerTerms(linked, null);
    expect(unlinked.clientId).toBeUndefined();
    expect(unlinked.eaDiscountPct).toBe(12);
  });
});

describe("customers table", () => {
  it("keeps names unique, counts linked sheets and grants the admin role", async () => {
    const db = new PGlite();
    for (const dir of ["migrations", "db/migrations"]) {
      for (const file of (await readdir(dir)).filter((name) => name.endsWith(".sql")).sort()) {
        if (dir === "db/migrations" && file > "008_customers.sql") continue;
        await db.exec(await readFile(`${dir}/${file}`, "utf8"));
      }
    }
    await db.query("insert into users (id, username, password_hash, role) values ('u1', 'owner', 'hash', 'admin')");
    await db.query("insert into customers (id, name, agreement, discount_pct) values ($1, 'Acme', 'ea', 12)", [ACME.id]);
    await expect(db.query("insert into customers (id, name) values ('cus_x', 'ACME')")).rejects.toThrow();
    await expect(db.query("insert into customers (id, name, discount_pct) values ('cus_y', 'Big', 70)")).rejects.toThrow();

    const document = JSON.stringify(applyCustomerTerms(blankDocument(), ACME));
    await db.query("insert into sheets (id, owner_id, name, document) values ('s1', 'u1', 'One', $1)", [document]);
    await db.query("insert into sheets (id, owner_id, name, document) values ('s2', 'u1', 'Two', $1)", [JSON.stringify(blankDocument())]);
    const counted = await db.query<{ n: number }>(
      "select (select count(*) from sheets s where (s.document::jsonb ->> 'clientId') = c.id) as n from customers c where c.id = $1",
      [ACME.id],
    );
    expect(Number(counted.rows[0].n)).toBe(1);

    const admin = await db.query<{ ok: boolean }>("select 'customers:manage' = any(permissions) as ok from rbac_roles where id = 'role-admin'");
    expect(admin.rows[0].ok).toBe(true);
    await db.close();
  });
});
