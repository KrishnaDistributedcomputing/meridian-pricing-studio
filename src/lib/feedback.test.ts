import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { feedbackCsv, sanitizeFeedback, type FeedbackItem } from "./feedback-core";

describe("feedback", () => {
  it("validates a report and keeps only same-site pages", () => {
    expect(sanitizeFeedback({ category: "nope", summary: "Missing disk tier" }).ok).toBe(false);
    expect(sanitizeFeedback({ category: "missing-price", summary: "abc" }).ok).toBe(false);
    const ok = sanitizeFeedback({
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
    const bad = sanitizeFeedback({ category: "other", summary: "Region test", region: "West Europe", sheetId: "<script>", page: "/s/abc" });
    expect(bad.ok && bad.feedback.region).toBe("");
    expect(bad.ok && bad.feedback.sheetId).toBe("");
    expect(bad.ok && bad.feedback.page).toBe("/s/abc");
  });

  it("writes a CSV that spreadsheets will not run as formulas", () => {
    const item: FeedbackItem = {
      id: "fb_1", category: "missing-field", summary: "=HYPERLINK(\"x\")", details: "a, b", service: "", sku: "", region: "", expected: "",
      sheetId: "", page: "", status: "new", adminNote: "", author: "alex", createdAt: "2026-12-18T00:00:00.000Z", updatedAt: "2026-12-18T00:00:00.000Z",
    };
    const csv = feedbackCsv([item]).split("\n");
    expect(csv[0]).toContain("Summary");
    expect(csv[1]).toContain(`"'=HYPERLINK(""x"")"`);
    expect(csv[1]).toContain('"a, b"');
  });

  it("stores feedback and grants the admin role the triage permission", async () => {
    const db = new PGlite();
    for (const dir of ["migrations", "db/migrations"]) {
      for (const file of (await readdir(dir)).filter((name) => name.endsWith(".sql")).sort()) {
        if (dir === "db/migrations" && file > "009_feedback.sql") continue;
        await db.exec(await readFile(`${dir}/${file}`, "utf8"));
      }
    }
    await db.query("insert into users (id, username, password_hash) values ('u1', 'alex', 'hash')");
    await db.query("insert into feedback (id, user_id, category, summary) values ('fb_a', 'u1', 'missing-price', 'Ultra disk throughput')");
    await expect(db.query("insert into feedback (id, category, summary) values ('fb_b', 'spam', 'x')")).rejects.toThrow();
    await expect(db.query("update feedback set status = 'closed' where id = 'fb_a'")).rejects.toThrow();
    const admin = await db.query<{ ok: boolean }>("select 'feedback:manage' = any(permissions) as ok from rbac_roles where id = 'role-admin'");
    expect(admin.rows[0].ok).toBe(true);
    await db.close();
  });
});
