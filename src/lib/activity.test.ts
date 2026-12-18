import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { titleCaseName } from "./account-policy";
import {
  activitySentence,
  describeChange,
  scopeForPath,
  scopeFromQuery,
  scopeToQuery,
  subjectFrom,
  timeAgo,
} from "./activity-core";

const holder: { db: PGlite | null } = { db: null };
vi.mock("./db", () => ({
  sql: async (text: string, params: unknown[] = []) => (await (holder.db as PGlite).query(text, params)).rows,
  withTransaction: async () => {
    throw new Error("not used");
  },
}));

describe("describeChange", () => {
  it("names the changes worth a line", () => {
    expect(describeChange("app", "PATCH", ["sheets", "abc"])).toEqual({ area: "sheets", action: "edited sheet", resourceType: "sheet", resourceId: "abc" });
    expect(describeChange("app", "POST", ["customers"])?.action).toBe("added customer");
    expect(describeChange("app", "PATCH", ["org", "members", "u1"])).toMatchObject({ area: "organization", resourceType: "member", resourceId: "u1" });
    expect(describeChange("estimates", "POST", ["est-1", "archive"])).toMatchObject({ area: "estimates", action: "archived estimate", resourceId: "est-1" });
    expect(describeChange("admin", "DELETE", ["roles", "role-9"])).toMatchObject({ area: "admin", action: "deleted a role" });
    expect(describeChange("app", "PATCH", ["auth", "profile"])).toMatchObject({ area: "account" });
  });

  it("skips reads and requests that change nothing", () => {
    expect(describeChange("app", "GET", ["sheets"])).toBeNull();
    expect(describeChange("app", "POST", ["auth", "login"])).toBeNull();
    expect(describeChange("app", "POST", ["prices", "quote"])).toBeNull();
    expect(describeChange("app", "POST", ["catalog", "crawl"])).toBeNull();
    expect(describeChange("estimates", "POST", ["preview"])).toBeNull();
    expect(describeChange("app", "POST", ["orgs", "switch"])).toBeNull();
  });
});

describe("trail scopes", () => {
  it("maps each studio page to its slice of the trail", () => {
    expect(scopeForPath("/overview")).toEqual({ kind: "all" });
    expect(scopeForPath("/customers")).toEqual({ kind: "area", area: "customers" });
    expect(scopeForPath("/settings")).toEqual({ kind: "area", area: "account" });
    expect(scopeForPath("/s/sheet-1/quote")).toEqual({ kind: "resource", resourceType: "sheet", resourceId: "sheet-1" });
    expect(scopeForPath("/estimates/est-1")).toEqual({ kind: "resource", resourceType: "estimate", resourceId: "est-1" });
    expect(scopeForPath("/catalog")).toBeNull();
  });

  it("round-trips through the query string", () => {
    for (const path of ["/overview", "/teams", "/s/a%20b", "/estimates/e1"]) {
      const scope = scopeForPath(path)!;
      const params = new URLSearchParams(scopeToQuery(scope));
      expect(scopeFromQuery(params.get("scope") ?? "", params.get("id") ?? "")).toEqual(scope);
    }
    expect(scopeFromQuery("users", "")).toBeNull();
  });
});

describe("trail wording", () => {
  it("takes a name from the API answer", () => {
    expect(subjectFrom({ sheet: { id: "s1", name: "  Contoso\nlanding zone " } })).toEqual({ subject: "Contoso landing zone", id: "s1" });
    expect(subjectFrom({ ok: true })).toEqual({ subject: "", id: "" });
  });

  it("reads well without a name", () => {
    expect(activitySentence("edited sheet", "")).toEqual({ action: "edited a sheet", subject: "" });
    expect(activitySentence("changed the role of", "", "member").action).toBe("changed the role of a member");
    expect(activitySentence("revoked a read-only link for", "", "sheet").action).toBe("revoked a read-only link for a sheet");
    expect(activitySentence("edited sheet", "Quote")).toEqual({ action: "edited sheet", subject: "Quote" });
  });

  it("says how long ago", () => {
    const now = Date.parse("2026-12-18T12:00:00Z");
    expect(timeAgo("2026-12-18T11:59:30Z", now)).toBe("just now");
    expect(timeAgo("2026-12-18T11:55:00Z", now)).toBe("5 min ago");
    expect(timeAgo("2026-12-18T09:00:00Z", now)).toBe("3 h ago");
    expect(timeAgo("2026-12-17T12:00:00Z", now)).toBe("1 day ago");
  });
});

async function migrated(): Promise<PGlite> {
  const db = new PGlite();
  const listed = async (dir: string) =>
    (await readdir(dir)).filter((file) => file.endsWith(".sql")).sort().map((file) => `${dir}/${file}`);
  for (const file of [...(await listed("migrations")), ...(await listed("db/migrations"))]) {
    await db.exec(await readFile(file, "utf8"));
  }
  return db;
}

describe("stored names and the trail table", () => {
  beforeAll(async () => {
    holder.db = await migrated();
  }, 60_000);
  afterAll(async () => {
    await holder.db?.close();
  });

  it("Title Cases names the way the app does", async () => {
    const db = holder.db as PGlite;
    const names = ["alex chen", "MARY-JANE o'brien", "  josé   álvarez ", "ann 3rd"];
    for (const [index, name] of names.entries()) {
      await db.query("insert into users (id, username, password_hash, display_name) values ($1, $2, 'hash', $3)", [`n${index}`, `name${index}`, name]);
    }
    await db.exec(await readFile("db/migrations/014_titlecase_names.sql", "utf8"));
    const rows = (await db.query<{ id: string; display_name: string }>("select id, display_name from users where id like 'n%' order by id")).rows;
    expect(rows.map((row) => row.display_name)).toEqual(names.map((name) => titleCaseName(name.replace(/\s+/g, " ").trim())));
    expect(rows.map((row) => row.display_name)).toEqual(["Alex Chen", "Mary-Jane O'Brien", "José Álvarez", "Ann 3rd"]);
  });

  it("records a change, folds repeated edits, and keeps the name after a delete", async () => {
    const db = holder.db as PGlite;
    const { recordActivity } = await import("./activity");
    await db.query("insert into organizations (id, name, slug) values ('org-t', 'Test', 'test') on conflict do nothing");
    await db.query("insert into users (id, username, password_hash, display_name) values ('actor', 'actor', 'hash', 'Ada Lovelace')");
    await db.query("insert into sheets (id, owner_id, name, document, org_id) values ('sheet-a', 'actor', 'Landing zone', '{}', 'org-t')");

    const edit = describeChange("app", "PATCH", ["sheets", "sheet-a"])!;
    await recordActivity("org-t", "actor", edit, "");
    await recordActivity("org-t", "actor", edit, "");
    const rows = (await db.query<{ subject: string; action: string }>("select subject, action from activity_log where org_id = 'org-t'")).rows;
    expect(rows).toEqual([{ subject: "Landing zone", action: "edited sheet" }]);

    await db.query("delete from sheets where id = 'sheet-a'");
    await recordActivity("org-t", "actor", describeChange("app", "DELETE", ["sheets", "sheet-a"])!, "");
    const deleted = (await db.query<{ subject: string }>("select subject from activity_log where action = 'deleted sheet'")).rows;
    expect(deleted).toEqual([{ subject: "Landing zone" }]);
  });
});
