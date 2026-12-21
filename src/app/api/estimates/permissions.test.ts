import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import ExcelJS from "exceljs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { openSession, sessionTokenHash } from "@/lib/auth";
import { switchOrg } from "@/lib/orgs";
import { runInOrg } from "@/lib/tenant";
import { appDb } from "@/lib/estimates/app-db";
import { addVersion, grantAccess, revokeGrant, saveSingle, updateGrant } from "@/lib/estimates/store";
import { parseUpload } from "@/lib/estimates/parser";
import type { SqlQuery } from "@/lib/db";
import { GET, POST } from "./[[...path]]/route";

// Only the SQL connection is replaced. Session cookies, permissions, tenant scope,
// actual request handlers and the full migration chain run as they do in the app.
let local: PGlite;
vi.mock("@/lib/db", () => ({
  sql: async (text: string, args: unknown[] = []) => (await local.query(text, args)).rows,
  withTransaction: <T,>(fn: (query: SqlQuery) => Promise<T>) =>
    local.transaction(tx => fn(async <U,>(text: string, args: unknown[] = []) => (await tx.query<U>(text, args)).rows)),
}));
const cookies = new Map<string, string>();
const orgA = "org-a", orgB = "org-b";
const db = appDb();
const inA = <T,>(fn: () => Promise<T>) => runInOrg(orgA, fn);

function request(actor: string, suffix = "", data?: FormData | object) {
  const headers = new Headers({ cookie: cookies.get(actor) ?? "", "sec-fetch-site": "same-origin" });
  if (data && !(data instanceof FormData)) headers.set("content-type", "application/json");
  return new Request("https://example.test/api/estimates" + suffix, {
    method: data ? "POST" : "GET", headers,
    body: data instanceof FormData ? data : data ? JSON.stringify(data) : undefined,
  });
}
function send(actor: string, suffix = "", data?: FormData | object) {
  const path = suffix.split("?")[0].split("/").filter(Boolean);
  return (data ? POST : GET)(request(actor, suffix, data), { params: Promise.resolve({ path }) });
}
async function read(actor: string, suffix = "") {
  const response = await send(actor, suffix);
  expect(response.status).toBe(200);
  return response.json();
}
async function expectDenied(actor: string, id: string) {
  for (const action of ["", "/download", "/audit"]) {
    const response = await send(actor, "/" + id + action);
    expect(response.status).toBe(403);
    const body = await response.json();
    expect(body.error).toEqual(expect.any(String));
    expect(body.error).not.toMatch(/Private alpha|Private beta|72.35|89.11|azure.com/);
    expect(body.ok).not.toBe(true);
    expect(Object.keys(body).filter(k => !["ok", "error", "code"].includes(k))).toEqual([]);
  }
}
async function seed(owner: string, org: string, name: string) {
  const bytes = Buffer.from(JSON.stringify({ name, currency: "USD", monthlyTotal: "72.35", costingUrl: "https://azure.com/e/test" }));
  const parsed = await parseUpload("test.json", bytes);
  if (!parsed.ok || parsed.kind !== "single") throw Error("Invalid fixture");
  return runInOrg(org, async () => {
    const file = { bytes, estimate: parsed.estimate, fileName: "test.json", mimeType: "application/json", negotiated: true };
    const result = await saveSingle(db, owner, file);
    if (!result.ok) throw Error(result.error);
    const second = { ...parsed.estimate, currency: "CAD", monthlyTotal: "89.11", costingUrl: "https://azure.com/e/new" };
    expect(await addVersion(db, owner, result.id, { ...file, expectedVersion: 1, bytes: Buffer.from(JSON.stringify(second)), estimate: second })).toMatchObject({ok: true});
    return result.id;
  });
}

beforeAll(async () => {
  local = new PGlite();
  for (const dir of ["migrations", "db/migrations"]) {
    for (const file of (await readdir(dir)).filter(f => f.endsWith(".sql")).sort()) {
      await local.exec(await readFile(dir + "/" + file, "utf8"));
    }
  }
  await local.exec(`insert into organizations (id,name,slug) values ('org-a','A','a'),('org-b','B','b'),('org-in','Imports','in')`);
  for (const [actor, org, role] of [
    ["anna", orgA, "member"], ["ben", orgB, "member"], ["dual", orgA, "member"], ["admin", orgA, "admin"],
    ["peer", orgA, "member"], ["importer", "org-in", "member"], ["reader", "org-in", "member"],
  ]) {
    await db.query("insert into users (id,username,password_hash) values ($1,$1,'fixture')", [actor]);
    await db.query("insert into memberships (org_id,user_id,role) values ($1,$2,$3)", [org, actor, role]);
    cookies.set(actor, "meridian_session=" + (await openSession(actor, org)).token);
  }
  await local.exec(`insert into memberships (org_id,user_id,role) values ('org-b','dual','member');
    insert into teams (id, name, created_by, org_id) values ('team-a','Team A','anna','org-a');
    insert into team_members (team_id,user_id,role) values ('team-a','dual','viewer');`);
}, 60000);
afterAll(async () => { await local.close(); });

describe("estimate requests in isolated organizations", () => {
  it("limits team pins, prices, downloads and audit to the active membership, even after changes", async () => {
    const a = await seed("anna", orgA, "Private alpha"), b = await seed("ben", orgB, "Private beta");
    for (const invalid of [{ pinnedVersion: 3 }, { canViewNegotiated: "false" }]) {
      const result = await send("anna", "/" + a + "/grants", { granteeType: "team", granteeId: "team-a", ...invalid });
      expect(result.status).toBe(400);
    }
    const grant = await inA(() => grantAccess(db, "anna", a, {
      granteeType: "team", granteeId: "team-a", role: "viewer", scope: "version", pinnedVersion: 1,
      canAccessUrl: true, canDownloadFile: true,
    }));
    if (!grant.ok) throw Error(grant.error);
    await runInOrg(orgB, () => grantAccess(db, "ben", b, { granteeType: "user", granteeId: "dual", role: "viewer", scope: "entire", canViewNegotiated: true }));
    // Only members of A with a grant (or its administrator or owner) can read A.
    for (const user of ["peer", "ben"]) await expectDenied(user, a);
    for (const user of ["admin", "anna", "dual"]) await expectDenied(user, b);
    for (const user of ["admin", "anna"]) {
      expect((await read(user, "?tab=all")).estimates).toMatchObject([{ id: a, currentVersion: 2, monthlyTotal: "89.11" }]);
      expect((await read(user, "/" + a)).versions).toEqual([1,2]);
      expect((await send(user, "/" + a + "/download")).status).toBe(200);
      expect((await read(user, "/" + a + "/audit")).events).toContainEqual(expect.objectContaining({ event: "file_downloaded" }));
    }
    const listing = (user = "dual") => read(user, "?tab=all").then(result => result.estimates);
    const hidden = { currency: "", monthlyTotal: null, costingUrl: null, currentVersion: 1 };
    for (const tab of ["all", "shared"]) {
      expect((await read("dual", "?tab=" + tab)).estimates).toMatchObject([hidden]);
      expect((await read("dual", "?tab=" + tab + "&currency=USD")).estimates).toEqual([]);
    }
    expect(await read("dual", "/" + a)).toMatchObject({ pricingHidden: true, version: { monthlyTotal: null }, versions: [1] });
    expect((await send("dual", "/" + a + "/download")).status).toBe(403);
    expect((await send("dual", "/" + a + "?v=2")).status).toBe(403);
    await inA(() => updateGrant(db, "anna", a, grant.id, { canViewNegotiated: true }));
    expect(await listing()).toMatchObject([{ id: a, currentVersion: 1, monthlyTotal: "72.35", currency: "USD", costingUrl: "https://azure.com/e/test" }]);
    const file = await send("dual", "/" + a + "/download");
    expect(file.status).toBe(200);
    expect(await file.json()).toMatchObject({ name: "Private alpha", monthlyTotal: "72.35" });
    expect((await send("dual", "/" + a + "/download?v=2")).status).toBe(403);
    const events = (await read("dual", "/" + a + "/audit")).events;
    expect(events).toContainEqual(expect.objectContaining({ actorId: "dual", event: "file_downloaded", versionNumber: 1 }));
    expect(events).not.toContainEqual(expect.objectContaining({ versionNumber: 2 }));
    const hash = sessionTokenHash(request("dual"))!;
    expect(await switchOrg("dual", hash, orgB)).toMatchObject({id: orgB});
    expect(await listing()).toMatchObject([{ id: b, currentVersion: 2, monthlyTotal: "89.11" }]);
    await expectDenied("dual", a);
    expect(await switchOrg("dual", hash, orgA)).toMatchObject({id: orgA});
    await inA(() => revokeGrant(db, "anna", a, grant.id));
    expect(await listing()).toEqual([]);
    await expectDenied("dual", a);
    await inA(() => grantAccess(db, "anna", a, { granteeType: "user", granteeId: "dual", role: "viewer", scope: "entire" }));
    expect(await listing()).toMatchObject([{id: a}]);
    await db.query("delete from memberships where user_id='dual' and org_id='org-a'");
    // A stale cookie may switch to the remaining active membership, never to A.
    for (let i = 0; i < 2; i++) {
      expect(await listing()).toMatchObject([{id: b}]);
      await expectDenied("dual", a);
    }
    expect(await switchOrg("dual", hash, orgA)).toBeNull();
    await db.query("update organizations set status='suspended' where id='org-b'");
    for (const actor of ["dual", "ben"]) {
      expect((await send(actor, "?tab=all")).status).toBe(403);
      await expectDenied(actor, b);
    }
    expect(await listing("admin")).toMatchObject([{id: a}]);
  }, 30000);

  it("imports UTF-8 and preserves both negotiated choices on every row and retry", async () => {
    for (const negotiated of [false, true]) {
      const upload = new FormData();
      const csv = "EstimateName,Customer,Project,MonthlyTotal,Currency\nQuébec,Montréal,東京,29.50,CAD\n東京,北京,大阪,29.50,CAD";
      upload.set("file", new File([negotiated ? "\uFEFF" + csv : csv], "estimates.csv"));
      const preview = await (await send("importer","/preview",upload)).json();
      expect(preview.rows).toMatchObject([{ estimate: { name: "Québec", customer: "Montréal", project: "東京" } }, { estimate: {name: "東京"} }]);
      const rows = preview.rows.map(({rowNumber, fields}: {rowNumber: number; fields: object}) => ({rowNumber, selected: true, fields}));
      const payload = { importId: preview.importId, rows, negotiated };
      for (const invalid of [undefined, null, "false", 1]) {
        expect((await send("importer", "/bulk", { ...payload, negotiated: invalid })).status).toBe(400);
      }
      const saved = await (await send("importer", "/bulk", payload)).json();
      expect(saved.saved).toHaveLength(2);
      expect(await (await send("importer", "/bulk", { ...payload, negotiated: !negotiated })).json()).toMatchObject({saved: [], skippedDuplicates: [2,3]});
      for (const [index,id] of saved.saved.entries()) {
        const source = preview.rows[index].estimate;
        expect(await read("importer", "/" + id)).toMatchObject({name: source.name, customer: source.customer, project: source.project, negotiated, version: { monthlyTotal: "29.50" }});
        await runInOrg("org-in", () => grantAccess(db, "importer", id, {granteeType: "user", granteeId: "reader", role: "viewer"}));
        const monthlyTotal = negotiated ? null : "29.50";
        expect(await read("reader", "/" + id)).toMatchObject({ negotiated, pricingHidden: negotiated, version: { monthlyTotal } });
        expect((await read("reader", "?tab=shared")).estimates).toContainEqual(expect.objectContaining({ id, negotiated, monthlyTotal }));
      }
    }
  }, 30000);

  it("aborts an unmapped revision without a false activity and appends exactly one mapped revision", async () => {
    const id = await seed("importer", "org-in", "Mapping fixture");
    const workbook = new ExcelJS.Workbook();
    workbook.addWorksheet("Custom").addRows([["Mystery export"],["Widget","Place","Fee"],["Virtual Machines","East US","$10.00"]]);
    const file = new File([new Uint8Array(await workbook.xlsx.writeBuffer())], "custom.xlsx");
    async function upload(mapped: boolean) {
      const form = new FormData();
      form.set("file", file);
      form.set("expectedVersion", "2");
      if (mapped) form.set("columnMap", JSON.stringify({ sheet: "Custom", headerRow: 2, monthly: 2, service: 0, region: 1 }));
      return send("importer","/" + id + "/versions", form);
    }
    expect(await (await upload(false)).json()).toMatchObject({code: "mapping", mode: "lines", sheet: "Custom"});
    expect((await read("importer", "/" + id)).versions).toEqual([1,2]);
    expect(await db.query("select id from activity_log where resource_id=$1", [id])).toEqual([]);
    expect(await (await upload(true)).json()).toMatchObject({ ok: true, id, version: 3 });
    expect((await upload(true)).status).toBe(409);
    expect(await read("importer", "/" + id)).toMatchObject({versions: [1,2,3], version: { monthlyTotal: "10.00" }});
  }, 30000);
});
