import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";

async function migrated(): Promise<PGlite> {
  const db = new PGlite();
  for (const dir of ["migrations", "db/migrations"]) {
    for (const file of (await readdir(dir)).filter((name) => name.endsWith(".sql")).sort()) {
      await db.exec(await readFile(`${dir}/${file}`, "utf8"));
    }
  }
  return db;
}

describe("email verification for sign-in linking", () => {
  it("starts unverified, and drops verification when the address changes", async () => {
    const db = await migrated();
    await db.query("insert into users (id, username, password_hash, email) values ('u1', 'alex', 'h', 'alex@example.com')");
    const fresh = await db.query<{ email_verified: boolean }>("select email_verified from users where id = 'u1'");
    expect(fresh.rows[0].email_verified).toBe(false);

    await db.query("update users set email_verified = true where id = 'u1'");
    // The same statement updateProfile runs.
    const profile = "update users set display_name = $1, email = $2, email_verified = (email_verified and email = $2) where id = $3";
    await db.query(profile, ["Alex", "alex@example.com", "u1"]);
    const same = await db.query<{ email_verified: boolean }>("select email_verified from users where id = 'u1'");
    expect(same.rows[0].email_verified).toBe(true);

    await db.query(profile, ["Alex", "victim@example.com", "u1"]);
    const changed = await db.query<{ email_verified: boolean }>("select email_verified from users where id = 'u1'");
    expect(changed.rows[0].email_verified).toBe(false);

    await db.query(profile, ["Alex", "alex@example.com", "u1"]);
    const back = await db.query<{ email_verified: boolean }>("select email_verified from users where id = 'u1'");
    expect(back.rows[0].email_verified).toBe(false);
    await db.close();
  });

  it("only offers verified accounts as link targets", async () => {
    const db = await migrated();
    await db.query("insert into users (id, username, password_hash, email, email_verified) values ('attacker', 'mallory', 'h', 'victim@example.com', false)");
    // The same lookup linkOrCreate runs.
    const lookup = "select id, role from users where email = $1 and email <> '' and email_verified = true";
    expect((await db.query(lookup, ["victim@example.com"])).rows).toHaveLength(0);
    await db.query("insert into users (id, username, password_hash, email, email_verified) values ('victim', 'vic', 'h', 'victim@example.com', true)");
    expect((await db.query<{ id: string }>(lookup, ["victim@example.com"])).rows.map((row) => row.id)).toEqual(["victim"]);
    await db.close();
  });
});
