import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { openSession, userFromToken } from "@/lib/auth";
import { defaultDisplay } from "@/lib/display-format";
import { PATCH } from "./route";

// Use the real migrations, cookie lookup and update query with an isolated database.
let db: PGlite;
vi.mock("@/lib/db", () => ({
  sql: async (text: string, params: unknown[]) => (await db.query(text, params)).rows,
}));

let laptop: string, phone: string, colleague: string;
const toronto = "America/Toronto";
const profile = { currency: "USD", notation: "symbol", precision: "4", locale: "de-DE", clock: "24", dateFormat: "iso", timeZone: toronto };

beforeAll(async () => {
  db = new PGlite();
  for (const dir of ["migrations", "db/migrations"]) {
    for (const name of (await readdir(dir)).filter(file => file.endsWith(".sql")).sort()) {
      await db.exec(await readFile(`${dir}/${name}`, "utf8"));
    }
  }
  await db.exec(`
    insert into users (id, username, password_hash) values ('u1', 'alice', 'unused'), ('u2', 'bob', 'unused');
    insert into organizations (id, name, slug) values ('other', 'Other', 'other');
    insert into memberships (org_id, user_id, role) values
      ('org-default', 'u1', 'member'), ('other', 'u1', 'member'), ('org-default', 'u2', 'admin');
  `);
  laptop = (await openSession("u1", "org-default")).token;
  phone = (await openSession("u1", "other")).token;
  colleague = (await openSession("u2", "org-default")).token;
}, 120_000);

beforeEach(async () => { await db.exec("update users set display_preferences = null"); });
afterAll(async () => { await db?.close(); });

function patch(token: string, change: unknown, extra: Record<string, unknown> = {}, site = "same-origin") {
  return PATCH(new Request("https://example.test/api/auth/formats", {
    method: "PATCH",
    headers: {
      "sec-fetch-site": site, "content-type": "application/json",
      ...(token ? { cookie: `meridian_session=${token}` } : {}),
    },
    body: JSON.stringify({ username: "alice", deviceZone: toronto, change, ...extra }),
  }));
}

describe("profile display formats", () => {
  it("retains every setting across existing and new sessions in different organizations", async () => {
    expect((await userFromToken(phone))?.displayPreferences).toBeNull();
    const saved = await patch(laptop, profile, { deviceZone: "Asia/Tokyo" });
    expect(saved.status).toBe(200);
    expect(saved.headers.get("cache-control")).toContain("no-store");
    expect(await saved.json()).toEqual({ displayPreferences: profile });
    expect(await userFromToken(phone)).toMatchObject({ orgId: "other", displayPreferences: profile });
    const fresh = await openSession("u1", "org-default");
    expect(await userFromToken(fresh.token)).toMatchObject({ orgId: "org-default", displayPreferences: profile });
    expect((await userFromToken(colleague))?.displayPreferences).toBeNull();
  });

  it("saves a working currency without changing another user's account or older preferences", async () => {
    expect((await patch(laptop, { currency: "CHF", clock: "24" })).status).toBe(200);
    expect((await patch(phone, { locale: "fr-FR" })).status).toBe(200);
    expect((await userFromToken(laptop))?.displayPreferences).toMatchObject({ currency: "CHF", clock: "24", locale: "fr-FR" });
    expect((await userFromToken(colleague))?.displayPreferences).toBeNull();
  });

  it("pins the first device zone and merges concurrent field changes from different devices", async () => {
    expect((await patch(laptop, { precision: "4" })).status).toBe(200);
    const results = await Promise.all([
      patch(laptop, { locale: "de-DE", notation: "symbol" }),
      patch(phone, { clock: "24", dateFormat: "iso" }, { deviceZone: "Asia/Tokyo" }),
    ]);
    expect(results.map(r => r.status)).toEqual([200, 200]);
    expect((await userFromToken(laptop))?.displayPreferences).toEqual(profile);
  });

  it("only imports legacy choices once and keeps a reset safe from late imports", async () => {
    expect((await patch(phone, profile, { importPrevious: true })).status).toBe(200);
    expect((await patch(laptop, defaultDisplay, { importPrevious: true })).status).toBe(409);
    expect((await userFromToken(laptop))?.displayPreferences).toEqual(profile);
    expect((await patch(laptop, defaultDisplay)).status).toBe(200);
    expect((await patch(phone, profile, { importPrevious: true })).status).toBe(409);
    expect((await userFromToken(phone))?.displayPreferences).toEqual(defaultDisplay);
  });

  it("rejects signed-out, cross-origin and stale-account writes even from an organization admin", async () => {
    expect((await patch("", profile)).status).toBe(401);
    expect((await patch(laptop, profile, {}, "cross-site")).status).toBe(403);
    expect((await patch(colleague, profile)).status).toBe(409);
    expect((await patch(colleague, profile, { username: "bob", userId: "u1" })).status).toBe(400);
    expect((await userFromToken(laptop))?.displayPreferences).toBeNull();
    expect((await userFromToken(colleague))?.displayPreferences).toBeNull();
  });

  it("rejects invalid fields, zones, types and oversized requests without changing saved preferences", async () => {
    expect((await patch(phone, profile)).status).toBe(200);
    for (const change of [
      null, {}, [], { currency: "XXX" }, { currency: 0 }, { precision: 3 }, { precision: "7" }, { dateFormat: "constructor" },
      { clock: "23" }, { locale: "unknown" }, { notation: "name" }, { timeZone: "Not/AZone" },
      { locale: "fr-FR", role: "owner" },
    ]) expect((await patch(laptop, change)).status).toBe(400);
    expect((await patch(laptop, profile, { deviceZone: "Invalid" })).status).toBe(400);
    expect((await patch(laptop, profile, { importPrevious: "true" })).status).toBe(400);
    expect((await patch(laptop, { locale: "x".repeat(2049) })).status).toBe(413);
    expect((await userFromToken(laptop))?.displayPreferences).toEqual(profile);
  });
});
