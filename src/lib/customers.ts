import "server-only";

import { randomBytes } from "node:crypto";
import { sql, withTransaction } from "./db";
import { orgId } from "./tenant";
import { CUSTOMER_ID, applyCustomerTerms, sanitizeCustomer, type Agreement, type Customer } from "./customer-terms";
import type { CurrencyCode, EstimateDocument, SupportPlan } from "./pricing/types";

type Row = {
  id: string;
  name: string;
  legal_name: string;
  agreement: Agreement;
  discount_pct: string | number;
  currency: CurrencyCode;
  region: string;
  support_plan: SupportPlan;
  dev_test_eligible: boolean | string;
  contact_name: string;
  contact_email: string;
  billing_address: string;
  notes: string;
  status: "active" | "archived";
  sheet_count?: string | number;
  updated_at: string;
};

const LINKED = "(s.document::jsonb ->> 'clientId')";

function toCustomer(row: Row): Customer {
  return {
    id: row.id,
    name: row.name,
    legalName: row.legal_name,
    agreement: row.agreement,
    discountPct: Number(row.discount_pct),
    currency: row.currency,
    region: row.region,
    supportPlan: row.support_plan,
    devTestEligible: row.dev_test_eligible === true || row.dev_test_eligible === "t" || row.dev_test_eligible === "true",
    contactName: row.contact_name,
    contactEmail: row.contact_email,
    billingAddress: row.billing_address,
    notes: row.notes,
    status: row.status,
    sheetCount: Number(row.sheet_count ?? 0),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

export async function listCustomers(): Promise<Customer[]> {
  const rows = await sql<Row>(
    `select c.*, (select count(*) from sheets s where s.org_id = c.org_id and ${LINKED} = c.id) as sheet_count
     from customers c
     where c.org_id = $1
     order by c.status, lower(c.name)`,
    [orgId()],
  );
  return rows.map(toCustomer);
}

export async function getCustomer(id: string): Promise<Customer | null> {
  if (!CUSTOMER_ID.test(id)) return null;
  const rows = await sql<Row>(
    `select c.*, (select count(*) from sheets s where s.org_id = c.org_id and ${LINKED} = c.id) as sheet_count from customers c where c.id = $1 and c.org_id = $2`,
    [id, orgId()],
  );
  return rows[0] ? toCustomer(rows[0]) : null;
}

async function nameTaken(name: string, exceptId = ""): Promise<boolean> {
  const rows = await sql("select 1 from customers where org_id = $3 and lower(name) = lower($1) and id <> $2", [name, exceptId, orgId()]);
  return rows.length > 0;
}

export async function createCustomer(userId: string, input: unknown): Promise<{ ok: true; customer: Customer } | { ok: false; error: string }> {
  const parsed = sanitizeCustomer(input);
  if (!parsed.ok) return parsed;
  const c = parsed.customer;
  if (await nameTaken(c.name)) return { ok: false, error: "A customer with that name already exists." };
  const id = `cus_${randomBytes(12).toString("hex")}`;
  await sql(
    `insert into customers (id, name, legal_name, agreement, discount_pct, currency, region, support_plan, dev_test_eligible,
       contact_name, contact_email, billing_address, notes, created_by, org_id)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
    [id, c.name, c.legalName, c.agreement, c.discountPct, c.currency, c.region, c.supportPlan, c.devTestEligible, c.contactName, c.contactEmail, c.billingAddress, c.notes, userId, orgId()],
  );
  return { ok: true, customer: (await getCustomer(id))! };
}

/** Saves the customer and re-applies its terms to every sheet linked to it. */
export async function updateCustomer(id: string, input: unknown): Promise<{ ok: true; customer: Customer; sheetsUpdated: number } | { ok: false; error: string; status?: number }> {
  if (!(await getCustomer(id))) return { ok: false, error: "Customer not found.", status: 404 };
  const parsed = sanitizeCustomer(input);
  if (!parsed.ok) return parsed;
  const c = parsed.customer;
  if (await nameTaken(c.name, id)) return { ok: false, error: "A customer with that name already exists." };
  await sql(
    `update customers set name = $2, legal_name = $3, agreement = $4, discount_pct = $5, currency = $6, region = $7, support_plan = $8,
       dev_test_eligible = $9, contact_name = $10, contact_email = $11, billing_address = $12, notes = $13, updated_at = now()
     where id = $1 and org_id = $14`,
    [id, c.name, c.legalName, c.agreement, c.discountPct, c.currency, c.region, c.supportPlan, c.devTestEligible, c.contactName, c.contactEmail, c.billingAddress, c.notes, orgId()],
  );
  const customer = (await getCustomer(id))!;
  const sheetsUpdated = await propagate(customer);
  return { ok: true, customer, sheetsUpdated };
}

async function propagate(customer: Customer): Promise<number> {
  // Serialize with sheet saves and change decisions so term propagation cannot replay an old register.
  return withTransaction(async (query) => {
    const rows = await query<{ id: string; document: string }>(
      `select s.id, s.document from sheets s where s.org_id = $2 and ${LINKED} = $1 order by s.id for update`,
      [customer.id, orgId()],
    );
    for (const row of rows) {
      const existing = JSON.parse(row.document) as EstimateDocument;
      const document = applyCustomerTerms(existing, customer);
      if (JSON.stringify(existing) === JSON.stringify(document)) continue;
      await query("update sheets set document = $2, updated_at = now() where id = $1 and org_id = $3", [row.id, JSON.stringify(document), orgId()]);
    }
    return rows.length;
  });
}

export async function setCustomerStatus(id: string, status: "active" | "archived"): Promise<boolean> {
  const rows = await sql("update customers set status = $2, updated_at = now() where id = $1 and org_id = $3 returning id", [id, status, orgId()]);
  return rows.length > 0;
}

/** Deletes a customer nobody uses yet. One with linked sheets is archived instead, so history stays intact. */
export async function deleteCustomer(id: string): Promise<{ ok: true } | { ok: false; error: string; status?: number }> {
  const customer = await getCustomer(id);
  if (!customer) return { ok: false, error: "Customer not found.", status: 404 };
  if (customer.sheetCount > 0) return { ok: false, error: `${customer.sheetCount} pricing ${customer.sheetCount === 1 ? "sheet uses" : "sheets use"} this customer. Archive it instead.`, status: 409 };
  await sql("delete from customers where id = $1 and org_id = $2", [id, orgId()]);
  return { ok: true };
}

/** Called on every sheet create and save, so a sheet always carries its customer's current terms. */
export async function withCustomerTerms(document: EstimateDocument): Promise<EstimateDocument> {
  if (!document.clientId) return document;
  const customer = await getCustomer(document.clientId);
  return applyCustomerTerms(document, customer);
}
