import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as auth from "@/lib/auth";
import { newDraft, SERVICES } from "@/lib/calculator-builder";
import { CANVAS_FILE_BYTES, serializeCanvas } from "@/lib/calculator/canvas-file";
import { GET, POST } from "./route";

// Isolate the connection while exercising the production migrations, cookies,
// organization lookup, file validator, rate limiter and write predicates.
let db: PGlite;
vi.mock("@/lib/db", () => ({
  sql: async (text: string, params: unknown[]) => (await db.query(text, params)).rows,
}));

let owner: string, otherOrg: string, admin: string, suspended: string;
const url = "https://example.test/api/calculator/canvases";

beforeAll(async () => {
  db = new PGlite();
  await db.exec("create role meridian_runtime");
  for (const dir of ["migrations", "db/migrations", "db/canvas-migrations"]) {
    for (const file of (await readdir(dir)).filter(name => name.endsWith(".sql")).sort()) {
      await db.exec(await readFile(`${dir}/${file}`, "utf8"));
    }
  }
  await db.exec(`
    insert into users (id, username, password_hash) values
      ('u1', 'alice', 'unused'), ('u2', 'bob', 'unused'), ('u3', 'chris', 'unused');
    insert into organizations (id, name, slug, status) values
      ('other', 'Other', 'other', 'active'), ('disabled', 'Disabled', 'disabled', 'suspended');
    insert into memberships (org_id, user_id, role) values
      ('org-default', 'u1', 'member'), ('other', 'u1', 'member'),
      ('org-default', 'u2', 'admin'), ('disabled', 'u3', 'owner');
  `);
  owner = (await auth.openSession("u1", "org-default")).token;
  otherOrg = (await auth.openSession("u1", "other")).token;
  admin = (await auth.openSession("u2", "org-default")).token;
  suspended = (await auth.openSession("u3", "disabled")).token;
}, 120_000);

beforeEach(async () => { await db.exec("delete from calculator_canvases; delete from auth_rate_limits"); });
afterAll(async () => { await db?.close(); });

function file(name = "Retail design") {
  return serializeCanvas({
    name, currency: "CAD", region: "eastus",
    resources: [{ id: "1", draft: newDraft(SERVICES[0], "eastus"), x: 18, y: 30 }],
    networks: [{ id: "2", kind: "vnet", name: "Private", region: "eastus", cidr: "10.0.0.0/16", x: 300, y: 50 }],
    edges: [{ from: "1", to: "2" }],
  });
}

function get(token: string, query = "") {
  return GET(new Request(url + query, { headers: { cookie: `meridian_session=${token}` } }));
}

function post(token: string, body: unknown, site = "same-origin") {
  return POST(new Request(url, {
    method: "POST", body: JSON.stringify(body),
    headers: { "content-type": "application/json", "sec-fetch-site": site, cookie: `meridian_session=${token}` },
  }));
}

describe("private calculator canvases", () => {
  it("grants an existing runtime only the design access required during an upgrade", async () => {
    const access = await db.query(`select
      has_table_privilege('meridian_runtime', 'calculator_canvases', 'select') as can_read,
      has_table_privilege('meridian_runtime', 'calculator_canvases', 'insert') as can_save,
      has_column_privilege('meridian_runtime', 'calculator_canvases', 'document', 'update') as can_edit,
      has_column_privilege('meridian_runtime', 'calculator_canvases', 'owner_id', 'update') as can_transfer,
      has_table_privilege('meridian_runtime', 'calculator_canvases', 'delete') as can_delete`);
    expect(access.rows[0]).toEqual({ can_read: true, can_save: true, can_edit: true, can_transfer: false, can_delete: false });
  });

  it("saves only canonical design JSON, reopens it and lists metadata in most recently edited order", async () => {
    const json = file();
    const response = await post(owner, { json: JSON.stringify(JSON.parse(json), null, 2) });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("private, no-store");
    const first = await response.json();
    expect(first).toEqual({ id: expect.any(String), name: "Retail design", revision: 1, updatedAt: expect.any(String) });
    expect(new Date(first.updatedAt).toISOString()).toBe(first.updatedAt);
    const opened = await get(owner, "?id=" + first.id);
    expect(opened.headers.get("cache-control")).toContain("no-store");
    expect(await opened.json()).toEqual({ ...first, json });
    const second = await (await post(owner, { json: file("Copy") })).json();
    const updates = { id: first.id, revision: 1, json: file("Edited") };
    const edited = await (await post(owner, updates)).json();
    expect(edited).toEqual({ id: first.id, name: "Edited", revision: 2, updatedAt: expect.any(String) });
    const list = await get(owner);
    expect(list.headers.get("cache-control")).toContain("no-store");
    expect(await list.json()).toEqual({ canvases: [edited, second] });
    expect(await (await get(owner, "?id=" + first.id)).json()).toEqual({ ...edited, json: updates.json });
  });

  it("separates organizations and owners even for admins, including stale writes", async () => {
    const json = file();
    const { id } = await (await post(owner, { json })).json();
    for (const token of [otherOrg, admin]) {
      expect(await (await get(token, "?orgId=org-default&owner=u1")).json()).toEqual({ canvases: [] });
      const response = await get(token, "?id=" + id);
      expect(response.status).toBe(404);
      expect(response.headers.get("cache-control")).toContain("no-store");
      expect((await post(token, { id, revision: 1, json })).status).toBe(404);
      expect((await post(token, { id, revision: 2, json })).status).toBe(404);
    }
    expect(await (await get(owner, "?id=" + id)).json()).toMatchObject({ json, revision: 1 });
  });

  it("rechecks membership if access was revoked after reading the session", async () => {
    const json = file();
    const { id } = await (await post(owner, { json })).json();
    const stale = await auth.userFromToken(owner);
    expect(stale?.orgId).toBe("org-default");
    const session = vi.spyOn(auth, "userFromRequest").mockResolvedValue(stale);
    try {
      await db.exec("delete from memberships where org_id = 'org-default' and user_id = 'u1'");
      expect(await (await get(owner)).json()).toEqual({ canvases: [] });
      expect((await get(owner, "?id=" + id)).status).toBe(404);
      expect((await post(owner, { json })).status).toBe(403);
      expect((await post(owner, { id, revision: 1, json })).status).toBe(404);
    } finally {
      session.mockRestore();
      await db.exec("insert into memberships (org_id, user_id, role) values ('org-default','u1','member')");
    }
    expect(await (await get(owner, "?id=" + id)).json()).toMatchObject({ revision: 1, json });
  });

  it("accepts exactly one concurrent update and keeps the winning revision", async () => {
    const { id } = await (await post(owner, { json: file() })).json();
    const edits = [file("Office"), file("Home")];
    const responses = await Promise.all(edits.map(json => post(owner, { id, revision: 1, json })));
    expect(responses.map(response => response.status).sort()).toEqual([200, 409]);
    const winner = responses.findIndex(response => response.ok);
    expect(await (await get(owner, "?id=" + id)).json()).toMatchObject({ revision: 2, json: edits[winner] });
  });

  it("rejects signed-out, suspended and cross-site requests and limits repeated saves", async () => {
    const json = file();
    expect((await get("")).status).toBe(401);
    expect((await post("", { json })).status).toBe(401);
    expect((await get(suspended)).status).toBe(403);
    expect((await post(suspended, { json })).status).toBe(403);
    expect((await post(owner, { json }, "cross-site")).status).toBe(403);
    expect((await post(owner, { json })).status).toBe(200);
    await db.exec("update auth_rate_limits set hits = 20");
    expect((await post(owner, { json })).status).toBe(429);
    expect((await post(admin, { json })).status).toBe(200);
    expect((await (await get(owner)).json()).canvases).toHaveLength(1);
  });

  it("checks the inner UTF-8 byte limit even inside an escaped envelope and rejects unsupported content", async () => {
    const json = file("Café");
    const exact = json.padEnd(json.length + CANVAS_FILE_BYTES - Buffer.byteLength(json));
    expect((await post(owner, { json: exact })).status).toBe(200);
    expect((await post(owner, { json: exact + " " })).status).toBe(413);
    expect((await post(owner, { json: "x".repeat(3 * CANVAS_FILE_BYTES) })).status).toBe(413);
    const { id } = (await (await get(owner)).json()).canvases[0];
    for (const body of [
      null, {}, { json: 1 }, { json: "{" }, { json, owner: "u2" }, { json, orgId: "other" },
      { json: JSON.stringify({ ...JSON.parse(json), prices: [20] }) },
      { json, id }, { json, revision: 1 }, { json, id, revision: 0 }, { json, id, revision: 1.5 },
    ]) {
      const result = await post(owner, body);
      expect(result.status).toBe(400);
      expect(await result.json()).toEqual({ error: expect.any(String) });
    }
    expect((await get(owner, "?id=a&id=b")).status).toBe(400);
    expect(await (await get(owner, "?id=" + id)).json()).toMatchObject({ revision: 1, json });
  });
});
