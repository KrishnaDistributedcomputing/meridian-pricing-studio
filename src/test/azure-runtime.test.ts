import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { RATE_LIMIT_SQL } from "../lib/rate-limit-sql";

describe("Azure runtime permissions", () => {
  let db: PGlite;
  let policy: string;
  beforeAll(async () => {
    db = new PGlite();
    policy = await readFile("infra/azure/runtime.sql", "utf8");
    await db.exec("create table schema_migrations(name text primary key); create table pricing_schema_migrations(name text primary key)");
    for (const dir of ["migrations", "db/migrations", "db/canvas-migrations", "db/planning-migrations", "db/pricing-migrations"]) {
      for (const file of (await readdir(dir)).filter(name => name.endsWith(".sql")).sort()) {
        await db.exec(await readFile(dir + "/" + file, "utf8"));
      }
    }
    await db.exec("begin; set local search_path=pg_catalog,public;" + policy + "commit");
    await db.exec("set role meridian_runtime");
  }, 60000);
  afterAll(async () => { await db?.close(); });

  it("requires each new Meridian table and sequence to have an explicit runtime decision", async () => {
    const result = await db.query(`select relname from pg_class where relnamespace = 'public'::regnamespace
      and ((relkind = 'r' and not has_table_privilege(oid,'select'))
      or (relkind = 'S' and not has_sequence_privilege(oid,'usage')))`);
    expect(result.rows).toEqual([]);
    const check = await readFile("infra/azure/check-runtime.sql", "utf8");
    expect((await db.query(check)).rows).toHaveLength(1);
  });

  it("can use accounts, rate limits, sheets, feedback, price refresh and pricing context", async () => {
    await db.exec(`
      insert into users (id,username,password_hash) values ('u','test','opaque');
      insert into sheets (id,owner_id,name,document,org_id) values ('s','u','quote','{}','org-default');
      update sheets set name = 'updated' where id = 's';
      insert into calculator_canvases (id, org_id, owner_id, name, document)
        values ('c', 'org-default', 'u', 'Draft', '{}');
      update calculator_canvases set name = 'Design', revision = revision + 1, updated_at = now(), document = '{}' where id = 'c';
      insert into feedback (id,user_id,summary,product,feedback_type) values ('f','u','Budget','avd','feature');
      insert into sheet_email_reviews (id,fingerprint) values ('review','fixture');
      delete from sheet_email_reviews where id='review' returning id;
      insert into price_refresh_runs (trigger) values ('cron');
      update price_refresh_runs set finished_at=now() where id=1;
      insert into pc_builds (id,phase) values ('b',0);
      delete from pc_builds where id='b';
    `);
    await db.query(RATE_LIMIT_SQL, ["test",60]);
    await db.query(RATE_LIMIT_SQL, ["test",60]);
    expect((await db.query("select revision from calculator_canvases where id='c'")).rows).toEqual([{revision: 2}]);
    expect((await db.query("select name from sheets where id='s'")).rows).toEqual([{name: "updated"}]);
    expect((await db.query("select count(*)::int as n from price_refresh_runs where finished_at is not null")).rows).toEqual([{n: 1}]);
  });

  it("cannot perform DDL, grant roles, change the migration ledger, overwrite audit events or truncate", async () => {
    for (const statement of [
      "create table public.illegal(id int)", "create schema illegal", "create role illegal", "alter table users add column illegal int",
      "delete from schema_migrations", "insert into pricing_schema_migrations values ('bad')", "truncate feedback",
      "delete from agent_runs", "delete from agent_revisions", "update agent_reviews set base=99",
      "update agent_artifacts set payload='{}'", "update agent_jobs set actor='u'", "delete from calculator_canvases", "update calculator_canvases set owner_id = 'u'", "update calculator_canvases set org_id = 'org-default'",
      "delete from rbac_audit", "update saved_estimate_audit set event='bad'", "update ref_regions set name='bad'",
      "select setval('price_refresh_runs_id_seq', 10)",
    ]) await expect(db.query(statement)).rejects.toMatchObject({code: "42501"});
  });

  it("refuses PUBLIC and direct privilege drift and incomplete job grants at startup", async () => {
    const check = await readFile("infra/azure/check-runtime.sql", "utf8");
    for (const change of [
      "grant update(actor) on agent_jobs to public",
      "grant insert(name) on schema_migrations to meridian_runtime",
      "grant update on sequence price_refresh_runs_id_seq to meridian_runtime",
      "grant select on feedback to meridian_runtime with grant option",
      "grant delete on feedback to meridian_runtime",
      "revoke update on price_refresh_runs from meridian_runtime",
      "alter default privileges in schema public grant select on tables to meridian_runtime",
      "create schema excess authorization meridian_runtime",
    ]) {
      await db.exec("begin; reset role; " + change + "; set role meridian_runtime");
      try {
        expect((await db.query(check)).rows, change).toHaveLength(0);
      } finally {
        await db.exec("rollback");
      }
    }
    expect((await db.query(check)).rows).toHaveLength(1);
  });

  it("stops the migration before a public column grant can bypass the role policy", async () => {
    await db.exec("begin; reset role; grant update(actor) on agent_jobs to public");
    try {
      await expect(db.exec(policy)).rejects.toThrow(/Unsafe PUBLIC/);
    } finally {
      await db.exec("rollback");
    }
    expect((await db.query("select current_user as name")).rows).toEqual([{name:"meridian_runtime"}]);
  });

  it("denies new objects, reconciles upgrades and rolls back an unsuccessful grant change", async () => {
    await db.exec("reset role; create table new_private_table (id int); grant delete on feedback to meridian_runtime");
    await db.exec("begin;" + policy + "commit");
    await db.exec("begin; grant delete on feedback to meridian_runtime; rollback; set role meridian_runtime");
    await expect(db.query("delete from feedback")).rejects.toMatchObject({code:"42501"});
    await expect(db.query("select * from new_private_table")).rejects.toMatchObject({code:"42501"});
    expect((await db.query("select has_table_privilege('feedback','insert') as can_submit")).rows).toEqual([{can_submit:true}]);
  });
});
