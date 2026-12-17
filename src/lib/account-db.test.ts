import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { RATE_LIMIT_SQL } from "./rate-limit-sql";

describe("account tables", () => {
  it("rate-limits across calls and honors a single-use reset token", async () => {
    const db = new PGlite();
    const init = await readFile("migrations/001_init.sql", "utf8");
    const accounts = await readFile("migrations/002_accounts.sql", "utf8");
    await db.exec(init);
    await db.exec(accounts);
    await db.query("insert into users (id, username, password_hash, email, role) values ($1, $2, 'hash', $3, 'member')", [
      "user-1",
      "alex.chen",
      "alex@example.com",
    ]);

    const first = await db.query<{ hits: number }>(RATE_LIMIT_SQL, ["login:test", 900]);
    const second = await db.query<{ hits: number }>(RATE_LIMIT_SQL, ["login:test", 900]);
    expect(Number(first.rows[0].hits)).toBe(1);
    expect(Number(second.rows[0].hits)).toBe(2);
    await db.query("update auth_rate_limits set window_start = now() - interval '20 minutes' where bucket = $1", ["login:test"]);
    const reset = await db.query<{ hits: number }>(RATE_LIMIT_SQL, ["login:test", 900]);
    expect(Number(reset.rows[0].hits)).toBe(1);

    await db.query(
      "insert into password_reset_tokens (token_hash, user_id, expires_at) values ('abc', 'user-1', now() + interval '30 minutes')",
    );
    const used = await db.query(
      "update password_reset_tokens set used_at = now() where token_hash = $1 and used_at is null and expires_at > now() returning user_id",
      ["abc"],
    );
    expect(used.rows).toHaveLength(1);
    const again = await db.query(
      "update password_reset_tokens set used_at = now() where token_hash = $1 and used_at is null and expires_at > now() returning user_id",
      ["abc"],
    );
    expect(again.rows).toHaveLength(0);

    await expect(
      db.query("insert into users (id, username, password_hash) values ('user-2', 'Alex.Chen', 'hash')"),
    ).rejects.toThrow();
    await db.close();
  });

  it("expires a share link ninety days after it was created", async () => {
    const db = new PGlite();
    await db.exec(await readFile("migrations/001_init.sql", "utf8"));
    await db.exec(await readFile("migrations/002_accounts.sql", "utf8"));
    await db.query("insert into users (id, username, password_hash) values ('user-1', 'alex.chen', 'hash')");
    await db.query("insert into sheets (id, owner_id, name, document) values ('sheet-1', 'user-1', 'Quote', '{}')");
    await db.query(
      "insert into share_links (token, sheet_id, created_by, created_at) values ('oldtokenoldtokenoldtoken', 'sheet-1', 'user-1', now() - interval '100 days')",
    );
    await db.query(
      "insert into share_links (token, sheet_id, created_by, created_at) values ('newtokennewtokennewtoken', 'sheet-1', 'user-1', now() - interval '10 days')",
    );
    await db.exec(await readFile("migrations/003_share_link_expiry.sql", "utf8"));
    const open = await db.query<{ token: string }>(
      "select token from share_links where revoked_at is null and expires_at > now() order by token",
    );
    expect(open.rows.map((row) => row.token)).toEqual(["newtokennewtokennewtoken"]);
    const fresh = await db.query<{ days: number }>(
      "insert into share_links (token, sheet_id, created_by, expires_at) values ('freshtokenfreshtokenfreshtok', 'sheet-1', 'user-1', now() + interval '90 days') returning extract(day from expires_at - now()) as days",
    );
    expect(Number(fresh.rows[0].days)).toBeGreaterThanOrEqual(89);
    expect(Number(fresh.rows[0].days)).toBeLessThanOrEqual(90);
    await db.close();
  });

  it("stores one identity per provider subject", async () => {
    const db = new PGlite();
    await db.exec(await readFile("migrations/001_init.sql", "utf8"));
    await db.exec(await readFile("migrations/002_accounts.sql", "utf8"));
    await db.exec(await readFile("db/migrations/003_oauth.sql", "utf8"));
    await db.query("insert into users (id, username, password_hash) values ('user-1', 'alex.chen', 'hash')");
    await db.query(
      "insert into oauth_identities (id, user_id, provider, provider_subject, email, display_name) values ('id-1', 'user-1', 'google', 'sub-1', 'alex@example.com', 'Alex')",
    );
    await expect(
      db.query(
        "insert into oauth_identities (id, user_id, provider, provider_subject) values ('id-2', 'user-1', 'google', 'sub-1')",
      ),
    ).rejects.toThrow();
    await expect(
      db.query("insert into oauth_identities (id, user_id, provider, provider_subject) values ('id-3', 'user-1', 'okta', 'sub-2')"),
    ).rejects.toThrow();
    await db.close();
  });

  it("keeps one membership and one sheet link per team", async () => {
    const db = new PGlite();
    await db.exec(await readFile("migrations/001_init.sql", "utf8"));
    await db.exec(await readFile("migrations/002_accounts.sql", "utf8"));
    await db.exec(await readFile("db/migrations/004_teams.sql", "utf8"));
    await db.query("insert into users (id, username, password_hash) values ('user-1', 'alex.chen', 'hash'), ('user-2', 'blair.nunez', 'hash')");
    await db.query("insert into sheets (id, owner_id, name, document) values ('sheet-1', 'user-1', 'Quote', '{}')");
    await db.query("insert into teams (id, name, description, created_by) values ('team-1', 'Platform', 'Shared estimates', 'user-1')");
    await db.query("insert into team_members (team_id, user_id, role) values ('team-1', 'user-1', 'owner')");
    await db.query("insert into team_sheets (team_id, sheet_id, added_by) values ('team-1', 'sheet-1', 'user-1')");
    await expect(
      db.query("insert into team_members (team_id, user_id, role) values ('team-1', 'user-1', 'editor')"),
    ).rejects.toThrow();
    await expect(
      db.query("insert into team_sheets (team_id, sheet_id, added_by) values ('team-1', 'sheet-1', 'user-1')"),
    ).rejects.toThrow();
    await expect(
      db.query("insert into team_members (team_id, user_id, role) values ('team-1', 'user-2', 'guest')"),
    ).rejects.toThrow();
    await db.close();
  });
});
