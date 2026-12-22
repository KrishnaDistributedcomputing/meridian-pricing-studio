import { vi } from "vitest";
import { compareRetail, refreshEstimate } from "./refresh";
import * as retail from "./retail-match";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import ExcelJS from "exceljs";
import { afterEach, describe, expect, it as vitestIt } from "vitest";
import { runInOrg } from "../tenant";
import { BULK_HEADERS, parseUpload, templateWorkbook, XLSX_MIME, type ParsedEstimate } from "./parser";
import { validateCostingUrl } from "./url-validator";
import {
  addComment,
  addVersion,
  deleteComment,
  listComments,
  archiveEstimate,
  compareVersions,
  copyScenario,
  downloadVersion,
  grantAccess,
  listEstimateAudit,
  listEstimates,
  openEstimate,
  restoreEstimate,
  revokeGrant,
  saveBulk,
  saveSingle,
  setCostingUrl,
  softDelete,
  transferOwnership,
  updateGrant,
  type EstimateDb,
} from "./store";

const COSTING = "https://azure.microsoft.com/en-us/pricing/calculator/?service=virtual-machines&region=canadacentral#sku=Standard_D4s_v5";
const COSTING_V2 = "https://azure.com/en-us/pricing/calculator/share/northwind?x=1&y=2#kept";

const databases: PGlite[] = [];

afterEach(async () => {
  await Promise.all(databases.splice(0).map((db) => db.close()));
});

// The store reads the organization from the request scope, as the API sets it.
const it = (name: string, fn: () => Promise<void>) => vitestIt(name, () => runInOrg("org-default", fn));

describe("saved estimates", () => {
  it("01 stores a workbook, reopens the figures, and downloads the same bytes", async () => {
    const { db } = await harness();
    const bytes = await singleWorkbook();
    const parsed = await parseUpload("northwind.xlsx", bytes);
    expect(parsed.ok && parsed.kind).toBe("single");
    if (!parsed.ok || parsed.kind !== "single") return;
    expect(parsed.estimate.lines).toHaveLength(2);
    expect(parsed.estimate.lines[0].service).toBe(parsed.estimate.lines[1].service);
    const saved = await saveSingle(db, "owner", { fileName: "northwind.xlsx", mimeType: XLSX_MIME, bytes, estimate: parsed.estimate });
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    const opened = await openEstimate(db, "owner", saved.id);
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    expect(opened.version.monthlyTotal).toBe("120.50");
    expect(opened.version.currency).toBe("USD");
    expect(opened.costingUrl).toBe(COSTING);
    expect(opened.lines).toHaveLength(2);
    const file = await downloadVersion(db, "owner", saved.id);
    expect(file.ok).toBe(true);
    if (!file.ok) return;
    expect(file.sha256).toBe(sha(bytes));
    expect(sha(file.bytes)).toBe(sha(bytes));
    await expectAuditClean(db);
  });

  it("02 keeps the costing link exact, allows a blank link, and never fetches Azure", async () => {
    const calls: string[] = [];
    const original = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      calls.push(String(input));
      throw new Error("Azure must not be fetched");
    }) as typeof fetch;
    try {
      const { db } = await harness();
      const bytes = await singleWorkbook({ url: COSTING_V2 });
      const parsed = await mustSingle(bytes);
      const saved = await saveSingle(db, "owner", { fileName: "link.xlsx", mimeType: XLSX_MIME, bytes, estimate: parsed });
      expect(saved.ok).toBe(true);
      if (!saved.ok) return;
      const opened = await openEstimate(db, "owner", saved.id);
      expect(opened.ok && opened.costingUrl).toBe(COSTING_V2);
      const blankBytes = await singleWorkbook({ url: "" });
      const blankParsed = await mustSingle(blankBytes);
      expect(blankParsed.costingUrl).toBeNull();
      const blank = await saveSingle(db, "owner", { fileName: "blank.xlsx", mimeType: XLSX_MIME, bytes: blankBytes, estimate: blankParsed });
      expect(blank.ok).toBe(true);
      if (!blank.ok) return;
      const missing = await openEstimate(db, "owner", blank.id);
      expect(missing.ok && missing.urlState).toBe("missing");
      const rejected = await setCostingUrl(db, "owner", saved.id, 1, "https://example.com/pricing/calculator/?x=1");
      expect(rejected.ok).toBe(false);
      const still = await openEstimate(db, "owner", saved.id);
      expect(still.ok && still.costingUrl).toBe(COSTING_V2);
      expect(still.ok && still.version.monthlyTotal).toBe("120.50");
      expect(calls).toEqual([]);
      await expectAuditClean(db);
    } finally {
      globalThis.fetch = original;
    }
  });

  it("03 previews a bulk file per row, saves only the chosen rows, and ignores a retry", async () => {
    const { db, raw } = await harness();
    const template = await templateWorkbook();
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(Buffer.from(template) as unknown as Parameters<typeof book.xlsx.load>[0]);
    expect(book.worksheets.map((sheet) => sheet.name)).toEqual(["Estimates", "Instructions"]);
    const headers: string[] = [];
    book.getWorksheet("Estimates")?.getRow(1).eachCell((cell) => headers.push(String(cell.text || cell.value)));
    expect(headers).toEqual([...BULK_HEADERS]);
    const bytes = await bulkWorkbook([
      ["Northwind", "Northwind", "Retail", "USD", "120.50", "1446.00", "0", "2024-03-01T00:00:00.000Z", "Retail", "Primary", COSTING, "prod"],
      ["Contoso", "Contoso", "Api", "USD", "0", "", "", "2024-04-01T00:00:00.000Z", "Retail", "Primary", "", ""],
      ["Fabrikam", "Fabrikam", "Bad", "USD", "nope", "", "", "", "", "", COSTING, ""],
      ["Skipped", "Skipped", "Later", "USD", "10", "", "", "", "", "", "", ""],
    ]);
    const parsed = await parseUpload("bulk.xlsx", bytes);
    expect(parsed.ok && parsed.kind).toBe("bulk");
    if (!parsed.ok || parsed.kind !== "bulk") return;
    const rejected = parsed.rows.find((row) => row.estimate.name === "Fabrikam");
    expect(rejected?.status).toBe("rejected");
    expect(rejected?.rowNumber).toBe(4);
    expect(parsed.rows.find((row) => row.estimate.name === "Contoso")?.estimate.costingUrl).toBeNull();
    expect(parsed.rows.find((row) => row.estimate.name === "Northwind")?.estimate.costingUrl).toBe(COSTING);
    const previewOnly = await raw.query<{ count: string }>("select count(*)::text as count from saved_estimates");
    expect(previewOnly.rows[0].count).toBe("0");
    const chosen = (name: string) => name === "Northwind" || name === "Contoso" || name === "Fabrikam";
    const first = await saveBulk(db, "owner", "batch-1", parsed.rows.map((row) => ({
      rowNumber: row.rowNumber,
      selected: chosen(row.estimate.name),
      fields: row.fields,
    })));
    expect(first.saved).toHaveLength(2);
    expect(first.rejected.map((row) => row.rowNumber)).toContain(4);
    const names = await raw.query<{ name: string }>("select name from saved_estimates order by name");
    expect(names.rows.map((row) => row.name)).toEqual(["Contoso", "Northwind"]);
    const files = await raw.query<{ count: string }>("select count(*)::text as count from saved_estimate_files");
    expect(files.rows[0].count).toBe("0");
    const again = await saveBulk(db, "owner", "batch-1", parsed.rows.map((row) => ({
      rowNumber: row.rowNumber,
      selected: chosen(row.estimate.name),
      fields: row.fields,
    })));
    expect(again.saved).toEqual([]);
    const after = await raw.query<{ count: string }>("select count(*)::text as count from saved_estimates");
    expect(after.rows[0].count).toBe("2");
  });

  it("04 rejects damaged files and leaves nothing behind when the preview is cancelled", async () => {
    const { raw } = await harness();
    const encrypted = await parseUpload("locked.xlsx", Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from("EncryptionInfo")]));
    expect(encrypted.ok).toBe(false);
    if (encrypted.ok) return;
    expect(encrypted.error).toBe("This workbook is password-protected. Remove the password and upload it again.");
    const old = await parseUpload("old.xls", Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]));
    expect(old.ok).toBe(false);
    if (old.ok) return;
    expect(old.error).toBe("Older .xls workbooks are not read. Save the file as .xlsx, or upload a CSV or JSON export.");
    const corrupt = await parseUpload("broken.xlsx", Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from("not-a-zip")]));
    expect(corrupt.ok).toBe(false);
    if (corrupt.ok) return;
    expect(corrupt.error).toBe("This file is damaged or not a valid workbook. Export it again from Azure Pricing Calculator.");
    await parseUpload("cancel.xlsx", await singleWorkbook());
    const count = await raw.query<{ count: string }>("select count(*)::text as count from saved_estimates");
    expect(count.rows[0].count).toBe("0");
  });

  it("05 keeps version one untouched and resolves a pinned link to that version", async () => {
    const { db } = await harness();
    const bytes = await singleWorkbook();
    const estimate = await mustSingle(bytes);
    estimate.scenario = "Pilot";
    const saved = await saveSingle(db, "owner", { fileName: "v1.xlsx", mimeType: XLSX_MIME, bytes, estimate });
    if (!saved.ok) throw new Error(saved.error);
    const next = await addVersion(db, "owner", saved.id, {
      expectedVersion: 1,
      estimate: { ...estimate, scenario: "Extended", currency: "CAD", monthlyTotal: "200.00", annualTotal: "2400.00", upfrontTotal: "30", costingUrl: null,
        lines: [{ ...estimate.lines[0], service: "Storage", originalSettings: {} }], urlError: null },
      bytes: null,
      fileName: "",
      mimeType: "",
    });
    expect(next.ok && "version" in next && next.version).toBe(2);
    const first = await openEstimate(db, "owner", saved.id, 1);
    const second = await openEstimate(db, "owner", saved.id, 2);
    expect(first.ok && first.version.monthlyTotal).toBe("120.50");
    expect(first.ok && first.costingUrl).toBe(COSTING);
    expect(second.ok && second.urlState).toBe("missing");
    const file = await downloadVersion(db, "owner", saved.id, 1);
    expect(file.ok && file.sha256).toBe(sha(bytes));
    await db.query("update saved_estimate_versions set uploaded_at = '2024-01-02' where estimate_id = $1 and version_number=1", [saved.id]);
    const grant = await grantAccess(db, "owner", saved.id, { granteeType: "user", granteeId: "viewer", role: "viewer", scope: "version", pinnedVersion: 1 });
    if (!grant.ok) throw new Error(grant.error);
    await grantAccess(db, "owner", saved.id, { granteeType: "user", granteeId: "other", role: "viewer", scope: "entire", canAccessUrl: true });
    expect(await listEstimates(db, "other", { tab: "shared", missingUrl: true })).toMatchObject([{currentVersion: 2, missingUrl: true}]);
    for (const tab of ["all", "shared"]) {
      expect(await listEstimates(db, "viewer", { tab, missingUrl: true })).toEqual([]);
      expect(await listEstimates(db, "viewer", { tab, currency: "CAD" })).toEqual([]);
      expect(await listEstimates(db, "viewer", { tab, scenario: "Extended" })).toEqual([]);
      expect(await listEstimates(db, "viewer", { tab, scenario: "Pilot", from: "2024-01-01", to: "2024-01-03" })).toHaveLength(1);
      expect(await listEstimates(db, "viewer", { tab, category: "Storage" })).toEqual([]);
      expect(await listEstimates(db, "viewer", { tab, category: "Virtual Machines", currency: "USD" })).toMatchObject([{
        currentVersion: 1, currency: "USD", monthlyTotal: "120.50", annualTotal: "1446.00", upfrontTotal: "0", costingUrl: null,
      }]);
    }
    await updateGrant(db, "owner", saved.id, grant.id, { canAccessUrl: true });
    const linked = await setCostingUrl(db, "owner", saved.id, 2, COSTING_V2);
    expect(linked.ok).toBe(true);
    const firstAgain = await openEstimate(db, "owner", saved.id, 1);
    const secondAgain = await openEstimate(db, "owner", saved.id, 2);
    expect(firstAgain.ok && firstAgain.costingUrl).toBe(COSTING);
    expect(secondAgain.ok && secondAgain.costingUrl).toBe(COSTING_V2);
    for (const actor of ["owner", "other"]) {
      expect(await openEstimate(db, actor, saved.id)).toMatchObject({ currentVersion: 2, version: { currency: "CAD" }, costingUrl: COSTING_V2 });
      expect(await listEstimates(db, actor, { tab: "all" })).toMatchObject([{ currentVersion: 2, currency: "CAD", category: "Storage", monthlyTotal: "200.00", costingUrl: COSTING_V2 }]);
    }
    for (const tab of ["all", "shared"]) {
      expect(await listEstimates(db, "viewer", { tab })).toMatchObject([{ currentVersion: 1, costingUrl: COSTING }]);
    }
    const pinned = await openEstimate(db, "viewer", saved.id);
    expect(pinned.ok && pinned.version.versionNumber).toBe(1);
    const denied = await openEstimate(db, "viewer", saved.id, 2);
    expect(denied.ok).toBe(false);
    // A second pin must not inherit the first pin's URL permission.
    await grantAccess(db, "owner", saved.id, { granteeType: "user", granteeId: "viewer", role: "viewer", scope: "version", pinnedVersion: 2 });
    expect(await openEstimate(db, "viewer", saved.id, 1)).toMatchObject({ costingUrl: COSTING });
    expect(await openEstimate(db, "viewer", saved.id)).toMatchObject({ currentVersion: 2, costingUrl: null });
    expect(await listEstimates(db, "viewer", { tab: "all" })).toMatchObject([{ currentVersion: 2, costingUrl: null }]);
  });

  it("06 lets a viewer read figures and withholds the link and file until granted", async () => {
    const { db, raw } = await harness();
    const bytes = await singleWorkbook();
    const saved = await saveSingle(db, "owner", { fileName: "shared.xlsx", mimeType: XLSX_MIME, bytes, estimate: await mustSingle(bytes) });
    if (!saved.ok) throw new Error(saved.error);
    await raw.query("insert into teams (id, name, created_by, org_id) values ('team-1', 'Finance', 'owner', 'org-default')");
    await raw.query("insert into team_members (team_id, user_id, role) values ('team-1', 'other', 'viewer')");
    const grant = await grantAccess(db, "owner", saved.id, { granteeType: "user", granteeId: "viewer", role: "viewer", scope: "entire" });
    if (!grant.ok) throw new Error(grant.error);
    await grantAccess(db, "owner", saved.id, { granteeType: "team", granteeId: "team-1", role: "viewer", scope: "entire" });
    const viewer = await openEstimate(db, "viewer", saved.id);
    expect(viewer.ok && viewer.version.monthlyTotal).toBe("120.50");
    expect(viewer.ok && viewer.urlState).toBe("hidden");
    expect(viewer.ok && viewer.costingUrl).toBeNull();
    const blocked = await downloadVersion(db, "viewer", saved.id);
    expect(blocked.ok).toBe(false);
    await updateGrant(db, "owner", saved.id, grant.id, { canAccessUrl: true });
    const withUrl = await openEstimate(db, "viewer", saved.id);
    expect(withUrl.ok && withUrl.costingUrl).toBe(COSTING);
    await updateGrant(db, "owner", saved.id, grant.id, { canDownloadFile: true });
    const file = await downloadVersion(db, "viewer", saved.id);
    expect(file.ok).toBe(true);
    const team = await openEstimate(db, "other", saved.id);
    expect(team.ok && team.version.monthlyTotal).toBe("120.50");
    const revoked = await revokeGrant(db, "owner", saved.id, grant.id);
    expect(revoked.ok && revoked.teamAccessRemains).toBe(false);
    const gone = await openEstimate(db, "viewer", saved.id);
    expect(gone.ok).toBe(false);
    const stranger = await openEstimate(db, "viewer", saved.id);
    expect(stranger.ok).toBe(false);
    expect((await openEstimate(db, "other", saved.id)).ok).toBe(true);
  });

  it("07 keeps duplicate names, repeated lines, exact money, and flags a bare dollar sign", async () => {
    const { db } = await harness();
    const bytes = await bulkWorkbook([
      ["Northwind", "Northwind", "Retail", "USD", "120.50", "1446.00", "0", "2024-03-01T00:00:00.000Z", "Retail", "A", COSTING, ""],
      ["Northwind", "Northwind", "Retail", "USD", "80", "960", "", "2024-05-01T00:00:00.000Z", "Retail", "B", "", ""],
      ["Symbol", "Symbol", "Retail", "", "$42.00", "", "", "", "", "", "", ""],
    ]);
    const parsed = await parseUpload("money.xlsx", bytes);
    if (!parsed.ok || parsed.kind !== "bulk") throw new Error("bulk parse failed");
    const flagged = parsed.rows.find((row) => row.fields.EstimateName === "Symbol");
    expect(flagged?.status).toBe("flagged");
    expect(flagged?.reasons.join(" ")).toMatch(/\$|Currency/);
    const saved = await saveBulk(db, "owner", "money-1", parsed.rows.filter((row) => row.status === "valid").map((row) => ({
      rowNumber: row.rowNumber,
      selected: true,
      fields: row.fields,
    })));
    expect(saved.saved).toHaveLength(2);
    const zero = await openEstimate(db, "owner", saved.saved[0]);
    const blank = await openEstimate(db, "owner", saved.saved[1]);
    const both = [zero, blank].filter((row) => row.ok);
    expect(both).toHaveLength(2);
    if (!zero.ok || !blank.ok) return;
    const upfronts = [zero.version.upfrontTotal, blank.version.upfrontTotal];
    expect(upfronts).toContain("0");
    expect(upfronts).toContain(null);
    expect([zero.version.monthlyTotal, blank.version.monthlyTotal].sort()).toEqual(["120.50", "80"]);
    expect(zero.name).toBe(blank.name);
    const detailed = await mustSingle(await singleWorkbook());
    const one = await saveSingle(db, "owner", { fileName: "lines.xlsx", mimeType: XLSX_MIME, bytes: await singleWorkbook(), estimate: detailed });
    if (!one.ok) throw new Error(one.error);
    const opened = await openEstimate(db, "owner", one.id);
    expect(opened.ok && opened.lines).toHaveLength(2);
    expect(opened.ok && opened.version.currency).toBe("USD");
    expect(opened.ok && opened.version.monthlyTotal).toBe("120.50");
  });

  it("08 blocks a stale version, keeps import history on transfer, and restores a deleted estimate as private", async () => {
    const { db, raw } = await harness();
    const bytes = await singleWorkbook();
    const estimate = await mustSingle(bytes);
    const saved = await saveSingle(db, "owner", { fileName: "race.xlsx", mimeType: XLSX_MIME, bytes, estimate });
    if (!saved.ok) throw new Error(saved.error);
    const second = await addVersion(db, "owner", saved.id, {
      expectedVersion: 1,
      estimate: { ...estimate, monthlyTotal: "130.00", costingUrl: null, urlError: null },
      bytes: null,
      fileName: "",
      mimeType: "",
    });
    expect(second.ok).toBe(true);
    const stale = await addVersion(db, "owner", saved.id, {
      expectedVersion: 1,
      estimate: { ...estimate, monthlyTotal: "999.00", costingUrl: null, urlError: null },
      bytes,
      fileName: "race.xlsx",
      mimeType: XLSX_MIME,
    });
    expect(stale.ok).toBe(false);
    if (stale.ok) return;
    expect(stale.code).toBe("conflict");
    const untouched = await downloadVersion(db, "owner", saved.id, 1);
    expect(untouched.ok && untouched.sha256).toBe(sha(bytes));
    const copy = await addVersion(db, "owner", saved.id, {
      expectedVersion: 1,
      saveAsCopy: true,
      estimate: { ...estimate, monthlyTotal: "999.00", costingUrl: null, urlError: null },
      bytes: null,
      fileName: "",
      mimeType: "",
    });
    expect(copy.ok).toBe(true);
    if (!copy.ok) return;
    expect(copy.id).not.toBe(saved.id);
    const versions = await raw.query<{ owner_id: string; version_number: number }>(
      "select owner_id, version_number from saved_estimate_versions where estimate_id = $1 order by version_number",
      [saved.id],
    );
    expect(versions.rows.map((row) => row.owner_id)).toEqual(["owner", "owner"]);
    await grantAccess(db, "owner", saved.id, { granteeType: "user", granteeId: "viewer", role: "viewer", scope: "entire" });
    const moved = await transferOwnership(db, "owner", saved.id, "other");
    expect(moved.ok).toBe(true);
    const owners = await raw.query<{ owner_id: string }>("select owner_id from saved_estimate_versions where estimate_id = $1", [saved.id]);
    expect(owners.rows.every((row) => row.owner_id === "owner")).toBe(true);
    expect((await openEstimate(db, "other", saved.id)).ok).toBe(true);
    expect((await openEstimate(db, "owner", saved.id)).ok).toBe(false);
    const removed = await softDelete(db, "other", saved.id);
    expect(removed.ok).toBe(true);
    const deadline = await raw.query<{ days: number }>(
      "select extract(day from recovery_deadline_at - now()) as days from saved_estimates where id = $1",
      [saved.id],
    );
    expect(Number(deadline.rows[0].days)).toBeGreaterThanOrEqual(29);
    expect(Number(deadline.rows[0].days)).toBeLessThanOrEqual(30);
    expect((await openEstimate(db, "viewer", saved.id)).ok).toBe(false);
    expect((await openEstimate(db, "other", saved.id)).ok).toBe(true);
    await restoreEstimate(db, "other", saved.id);
    expect((await openEstimate(db, "viewer", saved.id)).ok).toBe(false);
    expect((await openEstimate(db, "other", saved.id)).ok).toBe(true);
    const active = await saveSingle(db, "owner", { fileName: "archive.xlsx", mimeType: XLSX_MIME, bytes, estimate });
    if (!active.ok) throw new Error(active.error);
    await archiveEstimate(db, "owner", active.id);
    const blocked = await addVersion(db, "owner", active.id, {
      expectedVersion: 1,
      estimate,
      bytes: null,
      fileName: "",
      mimeType: "",
    });
    expect(blocked.ok).toBe(false);
  });

  it("09 compares dates and costs without changing versions, and keeps negotiated prices separate from the role", async () => {
    const { db, raw } = await harness();
    const bytes = await singleWorkbook();
    const estimate = await mustSingle(bytes);
    const saved = await saveSingle(db, "owner", { fileName: "compare.xlsx", mimeType: XLSX_MIME, bytes, estimate });
    if (!saved.ok) throw new Error(saved.error);
    await addVersion(db, "owner", saved.id, {
      expectedVersion: 1,
      estimate: { ...estimate, monthlyTotal: "200.00", annualTotal: "2400.00", createdUtc: "2025-01-15T00:00:00.000Z", costingUrl: null, urlError: null },
      bytes: null,
      fileName: "",
      mimeType: "",
    });
    const before = await snapshot(raw, saved.id);
    const compared = await compareVersions(db, "owner", saved.id, 1, 2);
    expect(compared.ok).toBe(true);
    if (!compared.ok) return;
    expect(compared.monthlyDelta).toBe("79.50");
    expect(compared.left.originalPricingDate).toContain("2024-03-01");
    expect(compared.right.originalPricingDate).toContain("2025-01-15");
    expect(compared.left.uploadedAt).toBeTruthy();
    expect(compared.right.uploadedAt).toBeTruthy();
    expect(await snapshot(raw, saved.id)).toEqual(before);
    await addVersion(db, "owner", saved.id, {
      expectedVersion: 2,
      estimate: { ...estimate, currency: "EUR", monthlyTotal: "180.00", costingUrl: null, urlError: null },
      bytes: null,
      fileName: "",
      mimeType: "",
    });
    const mixed = await compareVersions(db, "owner", saved.id, 2, 3);
    expect(mixed.ok).toBe(false);
    if (mixed.ok) return;
    expect(mixed.code).toBe("currency");
    const afterMixed = await snapshot(raw, saved.id);
    expect(afterMixed.slice(0, 2)).toEqual(before);
    expect(afterMixed[2]).toMatch(/^EUR:/);
    const hiddenBytes = await singleWorkbook({ name: "Negotiated" });
    const hiddenEstimate = await mustSingle(hiddenBytes);
    const hidden = await saveSingle(db, "owner", {
      fileName: "negotiated.xlsx",
      mimeType: XLSX_MIME,
      bytes: hiddenBytes,
      estimate: hiddenEstimate,
      negotiated: true,
    });
    if (!hidden.ok) throw new Error(hidden.error);
    await addVersion(db, "owner", hidden.id, {
      expectedVersion: 1,
      estimate: { ...hiddenEstimate, monthlyTotal: "150.00", costingUrl: null, urlError: null },
      bytes: null,
      fileName: "",
      mimeType: "",
      negotiated: true,
    });
    const grant = await grantAccess(db, "owner", hidden.id, { granteeType: "user", granteeId: "viewer", role: "editor" });
    expect(grant.ok).toBe(true);
    const editor = await openEstimate(db, "viewer", hidden.id);
    expect(editor.ok && editor.pricingHidden).toBe(true);
    expect(editor.ok && editor.version.monthlyTotal).toBeNull();
    const blocked = await compareVersions(db, "viewer", hidden.id, 1, 2);
    expect(blocked.ok).toBe(false);
    if (blocked.ok) return;
    expect(blocked.code).toBe("negotiated");
    const owner = await openEstimate(db, "owner", hidden.id, 2);
    expect(owner.ok && owner.version.monthlyTotal).toBe("150.00");
  });

  it("returns audit events newest-first only to people who can open the estimate", async () => {
    const { db } = await harness();
    const bytes = await singleWorkbook();
    const parsed = await mustSingle(bytes);
    const saved = await saveSingle(db, "owner", { fileName: "audit.xlsx", mimeType: XLSX_MIME, bytes, estimate: parsed });
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    const trail = await listEstimateAudit(db, "owner", saved.id);
    expect(trail.ok).toBe(true);
    if (!trail.ok) return;
    expect(trail.events.map((event) => event.event)).toContain("created");
    expect(trail.events[0]).toMatchObject({ actorId: "owner", actorName: "owner", outcome: "success", versionNumber: 1 });
    expect(trail.events[0].createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    const stamps = trail.events.map((event) => event.createdAt);
    expect(stamps).toEqual([...stamps].sort((left, right) => right.localeCompare(left)));
    const stranger = await listEstimateAudit(db, "other", saved.id);
    expect(stranger.ok).toBe(false);
    if (stranger.ok) return;
    expect(stranger.code).toBe("denied");
    const grant = await grantAccess(db, "owner", saved.id, { granteeType: "user", granteeId: "viewer", role: "viewer" });
    expect(grant.ok).toBe(true);
    const shared = await listEstimateAudit(db, "viewer", saved.id);
    expect(shared.ok).toBe(true);
    if (!shared.ok) return;
    expect(shared.events.some((event) => event.event === "shared")).toBe(true);
    expect(shared.events[0].event).toBe("shared");
  });

  it("10 lets a viewer comment on a read-only import and remove only their own comments", async () => {
    const { db } = await harness();
    const bytes = await singleWorkbook();
    const saved = await saveSingle(db, "owner", { fileName: "c.xlsx", mimeType: XLSX_MIME, bytes, estimate: await mustSingle(bytes) });
    if (!saved.ok) throw new Error(saved.error);
    expect((await addComment(db, "viewer", saved.id, { body: "Hi" })).ok).toBe(false);
    await grantAccess(db, "owner", saved.id, { granteeType: "user", granteeId: "viewer", role: "viewer", scope: "entire" });
    expect((await addComment(db, "viewer", saved.id, { body: "  " })).ok).toBe(false);
    expect((await addComment(db, "viewer", saved.id, { body: "Why 2 VMs?", version: 1 })).ok).toBe(true);
    expect((await addComment(db, "owner", saved.id, { body: "High availability" })).ok).toBe(true);
    const listed = await listComments(db, "owner", saved.id);
    if (!listed.ok) throw new Error(listed.error);
    expect(listed.comments.map((c) => c.body).sort()).toEqual(["High availability", "Why 2 VMs?"]);
    const theirs = listed.comments.find((c) => c.body === "Why 2 VMs?")!;
    expect(theirs.mine).toBe(false);
    expect(theirs.versionNumber).toBe(1);
    expect((await deleteComment(db, "owner", saved.id, theirs.id)).ok).toBe(false);
    expect((await deleteComment(db, "viewer", saved.id, theirs.id)).ok).toBe(true);
    const opened = await openEstimate(db, "owner", saved.id);
    expect(opened.ok && opened.version.monthlyTotal).toBe("120.50");
  });
});

async function harness() {
  const raw = new PGlite();
  databases.push(raw);
  await raw.exec(await readFile("migrations/001_init.sql", "utf8"));
  await raw.exec(await readFile("migrations/002_accounts.sql", "utf8"));
  await raw.exec(await readFile("db/migrations/004_teams.sql", "utf8"));
  await raw.exec(await readFile("db/migrations/005_saved_estimates.sql", "utf8"));
  await raw.exec(await readFile("db/migrations/006_rbac.sql", "utf8"));
  await raw.exec(await readFile("db/migrations/007_email_verified.sql", "utf8"));
  await raw.exec(await readFile("db/migrations/008_customers.sql", "utf8"));
  await raw.exec(await readFile("db/migrations/009_feedback.sql", "utf8"));
  await raw.exec(await readFile("db/migrations/010_organizations.sql", "utf8"));
  await raw.exec(await readFile("db/migrations/016_org_kind_tags.sql", "utf8"));
  await raw.exec(await readFile("db/migrations/017_estimate_comments.sql", "utf8"));
  for (const id of ["owner", "viewer", "other"]) {
    await raw.query("insert into users (id, username, password_hash, role) values ($1, $2, 'hash', 'member')", [id, id]);
  }
  const query = async <T,>(text: string, params: unknown[] = []) => (await raw.query<T>(text, params)).rows as T[];
  const db: EstimateDb = {
    query,
    transaction: (fn) => raw.transaction(async (tx) => fn(async <T,>(text: string, params: unknown[] = []) => (await tx.query<T>(text, params)).rows as T[])),
  };
  return { db, raw };
}

async function mustSingle(bytes: Uint8Array): Promise<ParsedEstimate> {
  const parsed = await parseUpload("estimate.xlsx", bytes);
  if (!parsed.ok || parsed.kind !== "single") throw new Error(parsed.ok ? "expected one estimate" : parsed.error);
  return parsed.estimate;
}

async function singleWorkbook(extra?: { url?: string; name?: string }) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Estimate");
  [
    ["Estimate name", extra?.name ?? "Northwind"],
    ["Currency", "USD"],
    ["Monthly total", "120.50"],
    ["Annual total", "1446.00"],
    ["Upfront total", "0"],
    ["CreatedUTC", "2024-03-01T00:00:00.000Z"],
    ["Customer", "Northwind"],
    ["Project", "Retail"],
    ["Costing URL", extra?.url ?? COSTING],
    [],
    ["Service", "Label", "Region", "SKU", "Quantity", "Usage", "Licensing", "Term", "Monthly cost", "Upfront cost"],
    ["Virtual Machines", "App", "Canada Central", "Standard_D4s_v5", "2", "730 Hours", "License included", "1 Year", "60.25", "0"],
    ["Virtual Machines", "App", "Canada Central", "Standard_D4s_v5", "2", "730 Hours", "License included", "1 Year", "60.25", "0"],
  ].forEach((row) => sheet.addRow(row));
  return new Uint8Array(await workbook.xlsx.writeBuffer());
}

async function bulkWorkbook(rows: string[][]) {
  const workbook = new ExcelJS.Workbook();
  const instructions = workbook.addWorksheet("Instructions");
  instructions.addRow(["Ignore this sheet"]);
  const sheet = workbook.addWorksheet("Estimates");
  sheet.addRow([...BULK_HEADERS]);
  rows.forEach((row) => sheet.addRow(row));
  sheet.addRow([]);
  return new Uint8Array(await workbook.xlsx.writeBuffer());
}

describe("costing sheet files", () => {
  it("reads a JSON export and a short Azure share link", async () => {
    const bytes = new TextEncoder().encode(JSON.stringify({
      name: "Contoso",
      currency: "USD",
      monthlyTotal: "88.10",
      costingUrl: "https://azure.com/e/contoso",
      lines: [{ service: "Virtual Machines", label: "D4s v5", monthlyCost: "88.10" }],
    }));
    const parsed = await parseUpload("contoso.json", bytes);
    expect(parsed.ok && parsed.kind).toBe("single");
    if (!parsed.ok || parsed.kind !== "single") return;
    expect(parsed.estimate.name).toBe("Contoso");
    expect(parsed.estimate.monthlyTotal).toBe("88.10");
    expect(parsed.estimate.costingUrl).toBe("https://azure.com/e/contoso");
    expect(parsed.estimate.lines).toHaveLength(1);
    const link = validateCostingUrl("https://azure.com/e/contoso");
    expect(link.ok && !link.blank && link.url).toBe("https://azure.com/e/contoso");
    expect(validateCostingUrl("https://azure.microsoft.com/en-us/pricing/calculator/").ok).toBe(false);
  });
});

function sha(bytes: Uint8Array) {
  return createHash("sha256").update(bytes).digest("hex");
}

async function expectAuditClean(db: EstimateDb) {
  const rows = await db.query<{ event: string; outcome: string }>("select event, outcome from saved_estimate_audit");
  const text = rows.map((row) => `${row.event} ${row.outcome}`).join(" ");
  expect(text).not.toMatch(/https:\/\//);
  expect(text).not.toContain("120.50");
}

async function snapshot(raw: PGlite, id: string) {
  const rows = await raw.query<{ currency: string; monthly_total: string }>(
    "select currency, monthly_total::text as monthly_total from saved_estimate_versions where estimate_id = $1 order by version_number",
    [id],
  );
  return rows.rows.map((row) => `${row.currency}:${row.monthly_total}`);
}

async function refreshableInput() {
  const fileName = "original.json";
  const bytes = new TextEncoder().encode(JSON.stringify({
    name: "Northwind", currency: "USD", monthlyTotal: "120.50", annualTotal: "1446.00",
    upfrontTotal: "0", costingUrl: COSTING,
    lines: ["App", "Backup"].map(label => ({
      service: "Virtual Machines", label, region: "Canada Central", sku: "Standard_D4s_v5",
      quantity: "2", usage: "730 Hours", monthlyCost: "60.25", upfrontCost: "0",
    })),
  }));
  const parsed = await parseUpload(fileName, bytes);
  if (!parsed.ok || parsed.kind !== "single") throw new Error(parsed.ok ? "expected one estimate" : parsed.error);
  return { fileName, mimeType: "application/json", bytes, estimate: parsed.estimate };
}

describe("refreshing existing estimates", () => {
  it("keeps new and legacy Excel imports and their scenario copies fixed without consulting retail prices", async () => {
    const { db, raw } = await harness();
    const bytes = await singleWorkbook();
    const estimate = await mustSingle(bytes);
    expect(estimate.assumptions.inputFormat).toBe("xlsx");
    estimate.customer = "Northwind";
    const saved = await saveSingle(db, "owner", { estimate, fileName: "original.xlsx", mimeType: XLSX_MIME, bytes });
    if (!saved.ok) throw new Error(saved.error);
    const original = await snapshot(raw, saved.id);
    const mock = vi.spyOn(retail, "matchRetailLines").mockResolvedValue([]);
    const flags = { workbookSnapshot: true, refreshable: false };
    const rejected = { ok: false, code: "workbook_snapshot" };
    const confirm = { fingerprint: "0".repeat(64), checkedAt: new Date().toISOString() };
    async function verifySnapshot(id: string) {
      expect(await listEstimates(db, "owner", { tab: "all" })).toContainEqual(expect.objectContaining({ id, ...flags }));
      expect(await openEstimate(db, "owner", id)).toMatchObject({ ok: true, ...flags });
      expect(await refreshEstimate(db, "owner", id, 1)).toMatchObject(rejected);
      expect(await refreshEstimate(db, "owner", id, 1, confirm)).toMatchObject(rejected);
      expect(await snapshot(raw, id)).toEqual(original);
    }
    try {
      await verifySnapshot(saved.id);
      expect(await listEstimates(db, "owner", { tab: "all", customer: "  NORTHWIND " })).toMatchObject([{ id: saved.id }]);
      expect(await listEstimates(db, "owner", { tab: "all", customer: "Contoso" })).toEqual([]);
      // Workbooks imported before the format marker was introduced retain their original file.
      await raw.query("update saved_estimate_versions set assumptions = '{}'::jsonb where estimate_id = $1", [saved.id]);
      await verifySnapshot(saved.id);
      const copy = await copyScenario(db, "owner", saved.id);
      if (!copy.ok) throw new Error(copy.error);
      await verifySnapshot(copy.id);
      expect(mock).not.toHaveBeenCalled();
      const file = await downloadVersion(db, "owner", saved.id);
      expect(file.ok && sha(file.bytes)).toBe(sha(bytes));
    } finally { mock.mockRestore(); }
  });

  it("keeps the original JSON untouched until confirmation, and only writes a reviewed, current version", async () => {
    const { db, raw } = await harness();
    const input = await refreshableInput();
    const { bytes, estimate } = input;
    estimate.monthlyTotal = "122.50";
    estimate.annualTotal = "1475.00";
    estimate.upfrontTotal = "30";
    estimate.lines[0].originalSettings = { "Meter ID": "source meter" };
    const saved = await saveSingle(db, "owner", input);
    if (!saved.ok) throw new Error(saved.error);
    const original = await snapshot(raw, saved.id);
    const mock = vi.spyOn(retail, "matchRetailLines");
    const results = [
      { matched: true, monthlyCost: "61.25", upfrontCost: "5", reason: "Matched" },
      { matched: false, monthlyCost: "0", upfrontCost: "0", reason: "No current rate" },
    ];
    mock.mockResolvedValue(results);
    try {
      const result = await refreshEstimate(db, "owner", saved.id, 1);
      if (!result.ok || !("review" in result)) throw new Error("No preview");
      const { review } = result;
      expect(review).toMatchObject({
        changed: 1, matched: 1, monthly: { before: "122.50", after: "123.50" },
        annual: { before: "1475.00", after: "1487.00" }, upfront: { after: "35" },
        unallocated: { monthly: "2.00", annual: "5.00", upfront: "30" },
      });
      expect(review.rows[1].monthly.after).toBe("60.25");
      expect(await snapshot(raw, saved.id)).toEqual(original);
      const confirm = { fingerprint: review.fingerprint, checkedAt: review.checkedAt };
      expect((await refreshEstimate(db, "owner", saved.id, 1, { ...confirm, fingerprint: "0".repeat(64) })).ok).toBe(false);
      expect((await refreshEstimate(db, "owner", saved.id, 1, { ...confirm, checkedAt: "2020-10-10" })).ok).toBe(false);
      mock.mockResolvedValueOnce([{ ...results[0], monthlyCost: "62" }, results[1]]);
      expect(await refreshEstimate(db, "owner", saved.id, 1, confirm)).toMatchObject({ ok: false, code: "conflict" });
      expect(await snapshot(raw, saved.id)).toEqual(original);
      expect(await refreshEstimate(db, "owner", saved.id, 1, confirm)).toMatchObject({ ok: true, version: 2 });
      expect(await refreshEstimate(db, "owner", saved.id, 1, confirm)).toMatchObject({ ok: false, code: "conflict" });
      expect(await snapshot(raw, saved.id)).toEqual([...original, "USD:123.50"]);
      const first = await downloadVersion(db, "owner", saved.id, 1);
      expect(first.ok && first.sha256).toBe(sha(bytes));
      const opened = await openEstimate(db, "owner", saved.id);
      expect(opened).toMatchObject({ ok: true, workbookSnapshot: false, refreshable: true });
      expect(opened.ok && opened.lines[0].originalSettings).toMatchObject({ "Meter ID": "source meter" });
      expect(opened.ok && opened.costingUrl).toBeNull();
      const second = await downloadVersion(db, "owner", saved.id, 2);
      if (!second.ok) throw new Error(second.error);
      const revised = await mustSingle(second.bytes);
      expect(revised.lines.length).toBe(2);
      expect(Number(revised.monthlyTotal)).toEqual(123.5);
      expect(revised.lines[0].originalSettings["Meter ID"]).toBe("source meter");
      const audit = await listEstimateAudit(db, "owner", saved.id);
      expect(audit.ok && audit.events.some(x => x.event === "pricing_refreshed")).toBe(true);
    } finally { mock.mockRestore(); }
  });

  it("protects negotiated, view-only, summary-only, archived and other-organization records", async () => {
    const { db } = await harness();
    const input = await refreshableInput();
    const { estimate } = input;
    const saved = await saveSingle(db, "owner", { ...input, negotiated: true });
    const summary = await saveSingle(db, "owner", { ...input, estimate: { ...estimate, lines: [], summaryOnly: true } });
    if (!saved.ok || !summary.ok) throw Error("Expected version 1");
    await grantAccess(db, "owner", saved.id, { granteeType: "user", granteeId: "viewer", role: "viewer", scope: "entire", canViewNegotiated: true });
    await grantAccess(db, "owner", saved.id, { granteeType: "user", granteeId: "other", role: "editor", scope: "entire", canViewNegotiated: false });
    const mock = vi.spyOn(retail, "matchRetailLines");
    mock.mockResolvedValue(estimate.lines.map(line => ({ matched: true, monthlyCost: "46", upfrontCost: "0", reason: line.service })));
    try {
      for (const user of ["other", "viewer"]) expect((await refreshEstimate(db, user, saved.id, 1)).ok).toBe(false);
      expect((await refreshEstimate(db, "owner", summary.id, 1)).ok).toBe(false);
      expect((await runInOrg("org-elsewhere", () => refreshEstimate(db, "owner", saved.id, 1))).ok).toBe(false);
      expect(mock).not.toHaveBeenCalled();
      const view = await refreshEstimate(db, "owner", saved.id, 1);
      if (!view.ok || !("review" in view)) throw Error("Expected comparison");
      expect(view.review.blocked).toMatch(/negotiated/i);
      expect((await refreshEstimate(db, "owner", saved.id, 1, view.review)).ok).toBe(false);
      await archiveEstimate(db, "owner", saved.id);
      expect((await refreshEstimate(db, "owner", saved.id, 1)).ok).toBe(false);
    } finally { mock.mockRestore(); }
  });

  vitestIt("keeps zero, sub-cent, unchanged and unavailable amounts distinct", async () => {
    const estimate = await mustSingle(await singleWorkbook());
    const rates = estimate.lines.map(line => ({ matched: true, monthlyCost: line.monthlyCost, upfrontCost: line.upfrontCost, reason: "" }));
    expect(compareRetail(estimate, rates, false).blocked).toMatch(/unchanged/i);
    expect(compareRetail(estimate, rates.map(row => ({ ...row, matched: false })), false).blocked).toMatch(/no lines/i);
    rates[0].monthlyCost = "0";
    rates[1].monthlyCost = "60.250000012";
    expect(compareRetail(estimate, rates, false).monthly.after).toBe("60.250000012");
    expect(compareRetail(estimate, rates, false).changed).toBe(2);
  });
});
