import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/calculator/changes/route";
import { openSession, userFromToken, type SessionUser } from "../auth";
import { createCustomer, updateCustomer } from "../customers";
import type { SqlQuery } from "../db";
import { cloneSheet, createShareLink, createSheet, getSheet, saveSheet, sheetFromToken } from "../sheets";
import { runInOrg } from "../tenant";
import { readChanges, writeChange } from "./change-store";
import { ChangeError, validateChange, type ChangeRegister, type CreateChange, type ProjectChange } from "./changes";

// Only the connection is replaced. Exercise real migrations, session cookies, RBAC, pricing and SQL.
let db: PGlite;
vi.mock("../db", () => ({
  sql: async (text: string, params: unknown[]) => (await db.query(text, params)).rows,
  withTransaction: async (fn: (query: SqlQuery) => Promise<unknown>) =>
    db.transaction((tx) => fn(async <T>(text: string, params: unknown[] = []) => (await tx.query<T>(text, params)).rows)),
}));

const org = "org-default";
const users: Record<string, SessionUser> = {};
const tokens: Record<string, string> = {};
const line = {
  serviceName: "Test VM", quantity: 1, hoursPerMonth: 730,
  prices: { standard: { unit: "month", payg: 100 } },
};
const sheet = { name: "Baseline", currency: "CAD", eaDiscountPct: 35, supportPlan: "developer", unitsPerUsd: 1.5, items: [line] };

beforeAll(async () => {
  db = new PGlite();
  for (const dir of ["migrations", "db/migrations"]) {
    for (const file of (await readdir(dir)).filter((name) => name.endsWith(".sql")).sort()) {
      await db.exec(await readFile(`${dir}/${file}`, "utf8"));
    }
  }
  await db.exec("insert into organizations (id, name, slug) values ('other', 'Other', 'other')");
  for (const id of ["owner", "editor", "viewer", "colleague", "manager", "outsider"]) {
    const tenant = id === "outsider" ? "other" : org;
    await db.query("insert into users (id, username, password_hash) values ($1, $1, 'unused')", [id]);
    await db.query("insert into memberships (org_id, user_id, role) values ($1, $2, $3)", [tenant, id, id === "manager" || id === "outsider" ? "admin" : "member"]);
    tokens[id] = (await openSession(id, tenant)).token;
    users[id] = (await userFromToken(tokens[id]))!;
  }
}, 120_000);

afterAll(async () => { await db?.close(); });

async function setup(document: unknown = sheet) {
  const record = await createSheet(users.owner, document as Parameters<typeof createSheet>[1]);
  await db.query("insert into sheet_shares (sheet_id, user_id, permission) values ($1, 'editor', 'edit'), ($1, 'viewer', 'view')", [record.id]);
  return readChanges(users.owner, record.id);
}

function create(register: ChangeRegister): CreateChange {
  return {
    action: "create", sheetId: register.sheetId, currency: register.currency, expectedUpdatedAt: register.updatedAt,
    title: "Add a replica", reason: "Recover faster", proposedMonthly: 200, proposedUpfront: 500,
    scheduleDays: -3, scopeChange: true, criticalPath: false, benefit: "Shorter recovery",
    workaround: "Restore from backup", stakeholders: "IT", contracts: "No amendment",
    modelName: "Replica", outcome: "Meet RTO", impact: "New compute", source: "Scenario.xlsx",
  };
}

function decide(sheetId: string, change: ProjectChange, action: "approve" | "reject" | "defer") {
  return { sheetId, changeId: change.id, revision: change.revision, action, note: "Reviewed by the owner." };
}

const url = "http://localhost:3000/api/calculator/changes";
function post(user: string, input: unknown, origin = "http://localhost:3000") {
  return POST(new Request(url, {
    method: "POST", headers: { origin, cookie: `meridian_session=${tokens[user]}`, "content-type": "application/json" },
    body: JSON.stringify(input),
  }));
}

describe("project change requests", () => {
  it("checks the session, organization, visible sheets and write origin", () => runInOrg(org, async () => {
    const register = await setup();
    const read = (user: string) => GET(new Request(`${url}?sheetId=${register.sheetId}`, { headers: { cookie: `meridian_session=${tokens[user]}` } }));
    expect((await GET(new Request(url))).status).toBe(401);
    expect((await read("outsider")).status).toBe(404);
    expect((await read("colleague")).status).toBe(404);
    const viewer = await read("viewer");
    expect(viewer.headers.get("cache-control")).toContain("no-store");
    expect(await viewer.json()).toMatchObject({ canEdit: false, canDecide: false, changes: [] });
    expect((await post("outsider", create(register))).status).toBe(404);
    expect((await post("viewer", create(register))).status).toBe(403);
    expect((await post("editor", create(register), "https://other.example")).status).toBe(403);
    await expect(readChanges(users.outsider, register.sheetId)).rejects.toMatchObject({ status: 403 });
    expect((await read("owner")).status).toBe(200);
  }), 30_000);

  it("rejects bad values, excess bytes and attempts to set approval or baseline fields", () => runInOrg(org, async () => {
    const proposal = create(await setup());
    for (const patch of [
      { author: "owner" }, { status: "approved" }, { baselineMonthly: 5 }, { proposedMonthly: Infinity },
      { proposedUpfront: -1 }, { proposedMonthly: "8" }, { scheduleDays: 0.5 }, { scopeChange: 1 },
      { title: " " }, { source: "x".repeat(301) }, { impact: "bad\u0000value" },
    ]) expect(() => validateChange({ ...proposal, ...patch })).toThrow(ChangeError);
    expect((await post("editor", { ...proposal, title: "x".repeat(50_000) })).status).toBe(413);
    expect((await post("editor", { ...proposal, currency: "USD" })).status).toBe(409);
    expect((await post("editor", { ...proposal, decision: { actor: "owner" } })).status).toBe(400);
    expect((await readChanges(users.owner, proposal.sheetId)).changes).toEqual([]);
  }), 30_000);

  it("uses net pricing and session identity, retains decision history and prevents stale decisions", () => runInOrg(org, async () => {
    const register = await setup();
    const { sheetId } = register;
    const response = await post("editor", create(register));
    expect(response.status).toBe(200);
    const saved: ChangeRegister = await response.json();
    expect(saved).toMatchObject({ canEdit: true, canDecide: false, currency: "CAD", monthly: 108.5, upfront: 0 });
    const change = saved.changes[0];
    expect(change).toMatchObject({ status: "pending", author: "editor", baselineMonthly: 108.5, baselineUpfront: 0, revision: 1, history: [] });
    const approve = decide(sheetId, change, "approve");
    for (const actor of ["editor", "manager", "viewer"]) expect((await post(actor, approve)).status).toBe(403);
    expect((await post("owner", { ...approve, note: "" })).status).toBe(400);
    const deferred = (await writeChange(users.owner, decide(sheetId, change, "defer"))).changes[0];
    expect(deferred).toMatchObject({ revision: 2, status: "deferred", decision: { actor: "owner", note: "Reviewed by the owner." } });
    expect((await post("owner", approve)).status).toBe(409);
    const approved = (await writeChange(users.owner, decide(sheetId, deferred, "approve"))).changes[0];
    expect(approved.status).toBe("approved");
    expect(approved.history.map((entry) => entry.status)).toEqual(["deferred", "approved"]);
    expect((await post("owner", decide(sheetId, approved, "reject"))).status).toBe(409);
    expect((await readChanges(users.viewer, sheetId)).monthly).toBe(108.5);
  }), 30_000);

  it("serializes concurrent proposals and lets one decision win for the same revision", () => runInOrg(org, async () => {
    const register = await setup();
    const { sheetId } = register;
    await Promise.all(["First", "Second"].map((title) => writeChange(users.editor, { ...create(register), title })));
    const stored = await readChanges(users.owner, sheetId);
    expect(stored.changes.map((change) => change.title).sort()).toEqual(["First", "Second"]);
    const results = await Promise.all([post("owner", decide(sheetId, stored.changes[0], "approve")), post("owner", decide(sheetId, stored.changes[0], "reject"))]);
    expect(results.map((item) => item.status).sort()).toEqual([200, 409]);
  }), 30_000);

  it("does not let a stale pricing preview overwrite another editor's changes", () => runInOrg(org, async () => {
    const { sheetId } = await setup();
    const original = (await getSheet(sheetId, users.owner.id))!;
    const proposed = { ...original.document, items: [{ ...line, prices: { standard: { unit: "month", payg: 95 } } }] };
    const edit = await saveSheet(sheetId, users.editor.id, { ...original.document, name: "Updated" }, original.revision);
    expect(edit?.revision).not.toBe(original.revision);
    await expect(saveSheet(sheetId, users.owner.id, proposed, original.revision)).rejects.toMatchObject({ status: 409 });
    expect((await getSheet(sheetId, users.owner.id))?.name).toBe("Updated");
    expect(await saveSheet(sheetId, users.viewer.id, proposed, edit?.revision)).toBeNull();
  }), 30_000);

  it("retains both the document edit and the decision when they race", () => runInOrg(org, async () => {
    const register = await setup();
    const { sheetId } = register;
    const [change] = (await writeChange(users.editor, create(register))).changes;
    await Promise.all([
      saveSheet(sheetId, users.editor.id, { ...sheet, name: "Revised", projectChanges: [] }),
      writeChange(users.owner, decide(sheetId, change, "reject")),
    ]);
    const result = await readChanges(users.owner, sheetId);
    expect(result.sheetName).toBe("Revised");
    expect(result.changes).toMatchObject([{ id: change.id, status: "rejected", revision: 2 }]);
  }), 30_000);

  it("keeps changes out of normal reads, public links, imports and clones, even after stale or forged saves", () => runInOrg(org, async () => {
    const register = await setup({ ...sheet, projectChanges: [{ status: "approved" }] });
    expect(register.changes).toHaveLength(0);
    const { sheetId } = register;
    const change = (await writeChange(users.editor, create(register))).changes[0];
    const updated = await saveSheet(sheetId, users.editor.id, { ...sheet, items: [{ ...line, quantity: 2 }], projectChanges: [{ ...change, status: "approved" }] });
    expect(updated?.document).not.toHaveProperty("projectChanges");
    expect((await getSheet(sheetId, users.owner.id))?.document).not.toHaveProperty("projectChanges");
    const link = await createShareLink(sheetId, users.owner.id);
    expect((await sheetFromToken(link!.token))?.document).not.toHaveProperty("projectChanges");
    const cloned = await cloneSheet(sheetId, users.owner, {});
    expect((await readChanges(users.owner, cloned!.sheet.id)).changes).toHaveLength(0);
    expect((await readChanges(users.owner, sheetId)).changes).toEqual([change]);
    expect((await post("editor", create(register))).status).toBe(409);
    expect((await post("owner", decide(sheetId, change, "approve"))).status).toBe(409);
    const closed = await writeChange(users.owner, decide(sheetId, change, "reject"));
    expect(closed.changes[0].status).toBe("rejected");
  }), 30_000);

  it("preserves the register on customer updates and rejects a stale commercial baseline", () => runInOrg(org, async () => {
    const customer = await createCustomer(users.owner.id, { name: "Example Co", agreement: "ea", discountPct: 10 });
    if (!customer.ok) throw new Error(customer.error);
    const register = await setup({ ...sheet, clientId: customer.customer.id });
    const change = (await writeChange(users.editor, create(register))).changes[0];
    await updateCustomer(customer.customer.id, { ...customer.customer, discountPct: 30 });
    expect(await readChanges(users.owner, register.sheetId)).toMatchObject({ changes: [change], monthly: 70 });
    expect((await post("owner", decide(register.sheetId, change, "approve"))).status).toBe(409);
  }), 30_000);

  it("prevents approval when an item has no rate", () => runInOrg(org, async () => {
    const register = await setup({ ...sheet, items: [{ ...line, prices: { standard: { unit: "hour" } } }] });
    expect(register.unpricedCount).toBe(1);
    const change = (await writeChange(users.owner, create(register))).changes[0];
    expect((await post("owner", decide(register.sheetId, change, "approve"))).status).toBe(409);
  }), 30_000);
});
