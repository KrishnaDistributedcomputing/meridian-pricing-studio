import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { listAllFeedback, listMyFeedback, submitFeedback, triageFeedback } from "./feedback";
import { FEEDBACK_PRODUCTS, FEEDBACK_TYPES, feedbackCsv, sanitizeFeedback, type FeedbackItem } from "./feedback-core";
import { runInOrg } from "./tenant";

let db: PGlite;
vi.mock("./db", () => ({
  sql: async (text: string, params: unknown[] = []) => (await db.query(text, params)).rows,
}));
const report = { product: "sheets", type: "bug", summary: "Missing disk tier" } as const;

describe("feedback", () => {
  it("requires a known product and feedback type, with an optional pricing category", () => {
    for (const invalid of [undefined, null, "", "unclassified", "unknown", true, ["bug"]]) {
      expect(sanitizeFeedback({ ...report, product: invalid }).ok).toBe(false);
      expect(sanitizeFeedback({ ...report, type: invalid }).ok).toBe(false);
    }
    expect(sanitizeFeedback(report)).toMatchObject({ ok: true, feedback: { ...report, category: "other" } });
    expect(sanitizeFeedback({ ...report, category: "nope" }).ok).toBe(false);
    expect(sanitizeFeedback({ ...report, category: "missing-price", summary: "abc" }).ok).toBe(false);
  });

  it("validates a report and keeps only same-site pages", () => {
    const ok = sanitizeFeedback({
      ...report,
      category: "wrong-price",
      summary: "  D4s v5\n too high ",
      details: "line one\r\nline two",
      region: "canadacentral",
      sheetId: "1bc08a5d-f02a-4458-a0ed-7315a39e589b",
      page: "//evil.example/x",
    });
    expect(ok.ok).toBe(true);
    if (!ok.ok) return;
    expect(ok.feedback.summary).toBe("D4s v5 too high");
    expect(ok.feedback.details).toBe("line one\nline two");
    expect(ok.feedback.page).toBe("");
    expect(ok.feedback.sheetId).toBe("1bc08a5d-f02a-4458-a0ed-7315a39e589b");
    const bad = sanitizeFeedback({ ...report, category: "other", summary: "Region test", region: "West Europe", sheetId: "<script>", page: "/s/abc" });
    expect(bad.ok && bad.feedback.region).toBe("");
    expect(bad.ok && bad.feedback.sheetId).toBe("");
    expect(bad.ok && bad.feedback.page).toBe("/s/abc");
  });

  it("writes a CSV that spreadsheets will not run as formulas", () => {
    const item: FeedbackItem = {
      id: "fb_1", product: "ai", type: "feature", category: "missing-field", summary: "=HYPERLINK(\"x\")", details: "a, b", service: "", sku: "", region: "", expected: "",
      sheetId: "", page: "", status: "new", adminNote: "", author: "alex", createdAt: "2026-12-18T00:00:00.000Z", updatedAt: "2026-12-18T00:00:00.000Z",
    };
    const csv = feedbackCsv([item]).split("\n");
    expect(csv[0]).toContain("Product,Type,Category,Summary");
    expect(csv[1]).toContain("AI costs,Feature request,");
    expect(csv[1]).toContain(`"'=HYPERLINK(""x"")"`);
    expect(csv[1]).toContain('"a, b"');
  });
});

describe("feedback storage", () => {
  beforeAll(async () => {
    db = new PGlite();
    for (const dir of ["migrations", "db/migrations"]) {
      for (const file of (await readdir(dir)).filter((name) => name.endsWith(".sql")).sort()) {
        if (file === "022_feedback_product.sql") {
          await db.query("insert into users (id, username, password_hash) values ('u1', 'alex', 'hash'), ('u2', 'sam', 'hash')");
          await db.query(`insert into feedback (id, user_id, category, summary, status, admin_note)
                          values ('fb_a', 'u1', 'missing-price', 'Ultra disk throughput', 'planned', 'In review')`);
        }
        await db.exec(await readFile(`${dir}/${file}`, "utf8"));
      }
    }
  }, 60_000);
  afterAll(async () => { await db?.close(); });

  it("preserves earlier reports, their replies and the admin triage permission", async () => {
    const mine = await listMyFeedback("u1");
    expect(mine).toMatchObject([{
      product: "unclassified", type: "unclassified", category: "missing-price",
      summary: "Ultra disk throughput", status: "planned", adminNote: "In review", author: "alex",
    }]);
    expect(feedbackCsv(mine)).toContain("Unclassified,Unclassified,A pricing item is missing");
    const admin = await db.query<{ ok: boolean }>("select 'feedback:manage' = any(permissions) as ok from rbac_roles where id = 'role-admin'");
    expect(admin.rows[0].ok).toBe(true);
  });

  it("accepts reports from the previous server during a rolling upgrade", async () => {
    const older = await db.query(`insert into feedback (id, user_id, category, summary)
      values ('fb_b', 'u1', 'other', 'From earlier version') returning product, feedback_type`);
    expect(older.rows).toEqual([{product: "unclassified", feedback_type: "unclassified"}]);
    await db.query("delete from feedback where id = 'fb_b'");
  });

  it("enforces product, type, category and status in the database", async () => {
    await expect(db.query("insert into feedback (id, product, summary) values ('fb_b', 'fabric', 'Missing type')")).rejects.toThrow();
    const insert = "insert into feedback (id, product, feedback_type, summary) values ('fb_c', $1, $2, 'Invalid choices')";
    for (const pair of [["invalid", "bug"], ["ai", "invalid"], ["unclassified", "both"], ["ai", "unclassified"]]) {
      await expect(db.query(insert, pair)).rejects.toThrow();
    }
    await expect(db.query("update feedback set category = 'spam' where id = 'fb_a'")).rejects.toThrow();
    await expect(db.query("update feedback set status = 'closed' where id = 'fb_a'")).rejects.toThrow();
  });

  it("stores every choice, returns only the author's reports and preserves the choices through triage", async () => {
    for (const [index, product] of FEEDBACK_PRODUCTS.entries()) {
      const type = FEEDBACK_TYPES[index % FEEDBACK_TYPES.length];
      const input = { product, type, summary: "Check product " + product, status: "done", userId: "u1", adminNote: "ignored" };
      const saved = await runInOrg("org-default", () => submitFeedback("u2", input));
      expect(saved).toMatchObject({ ok: true, item: {
        product, type, author: "sam", organization: "Default workspace", status: "new", adminNote: "", category: "other",
      } });
    }
    const mine = await listMyFeedback("u2");
    expect(mine).toHaveLength(FEEDBACK_PRODUCTS.length);
    expect(mine.every((item) => item.author === "sam")).toBe(true);
    expect(await listMyFeedback("u1")).toHaveLength(1);
    const item = mine.find((entry) => entry.type === "both")!;
    const updated = { id: item.id, product: item.product, type: "both", status: "planned", adminNote: "Thanks for both suggestions." };
    expect(await triageFeedback(item.id, updated)).toMatchObject({ ok: true, item: updated });
    expect(await listMyFeedback("u2")).toContainEqual(expect.objectContaining(updated));
    const inbox = await listAllFeedback();
    expect(inbox).toHaveLength(FEEDBACK_PRODUCTS.length + 1);
    expect(inbox).toContainEqual(expect.objectContaining(updated));
    const csv = feedbackCsv(inbox);
    expect(csv).toContain(",Both,");
    expect(csv).toContain(",Microsoft Fabric,");
  });
});
