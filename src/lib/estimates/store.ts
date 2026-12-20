import { orgId } from "../tenant";
import ExcelJS from "exceljs";
import { decimalSubtract } from "./money";
import type { ParsedEstimate, ParsedLine } from "./parser";
import { classifyRow } from "./parser";
import { validateCostingUrl } from "./url-validator";
import { resolve, seesPrices, seesVersion } from "./access";
import { asBytes, audit, id, iso, on, orgSql, relationReady, sha256, tagsOf, textNum, timestamp, type Access, type EstimateDb, type EstimateRow, type QueryFn } from "./store-core";

export type { EstimateDb, Failure, QueryFn } from "./store-core";
export { grantAccess, listGrants, revokeGrant, updateGrant } from "./grants";
export { addComment, deleteComment, listComments } from "./comments";

export async function saveSingle(
  db: EstimateDb,
  actorId: string,
  input: { fileName: string; mimeType: string; bytes: Uint8Array; estimate: ParsedEstimate; negotiated?: boolean },
) {
  if (!input.estimate.currency || input.estimate.monthlyTotal == null) {
    return { ok: false as const, code: "invalid", error: input.estimate.currencyFlag || "Currency and a monthly total are required." };
  }
  if (input.estimate.urlError) return { ok: false as const, code: "url", error: input.estimate.urlError };
  return db.transaction(async (query) => {
    const created = await insertEstimate(query, actorId, input.estimate, {
      negotiated: Boolean(input.negotiated),
      bytes: input.bytes,
      fileName: input.fileName,
      mimeType: input.mimeType,
      importId: null,
      importRow: null,
    });
    await audit(query, created.id, 1, actorId, "created", "success");
    return { ok: true as const, id: created.id };
  });
}

export async function saveBulk(
  db: EstimateDb,
  actorId: string,
  importId: string,
  rows: { rowNumber: number; selected: boolean; fields: Record<string, string> }[],
) {
  return db.transaction(async (query) => {
    const saved: string[] = [];
    const skippedDuplicates: number[] = [];
    const rejected: { rowNumber: number; reasons: string[] }[] = [];
    for (const row of rows) {
      if (!row.selected) continue;
      const classified = classifyRow(row.rowNumber, row.fields);
      if (classified.status !== "valid" || !classified.estimate.currency || classified.estimate.monthlyTotal == null) {
        rejected.push({ rowNumber: row.rowNumber, reasons: classified.reasons });
        continue;
      }
      const existing = await query<{ id: string }>(
        `select id from saved_estimate_versions where owner_id = $1 and import_id = $2 and import_row_number = $3`,
        [actorId, importId, row.rowNumber],
      );
      if (existing.length) {
        skippedDuplicates.push(row.rowNumber);
        continue;
      }
      const created = await insertEstimate(query, actorId, classified.estimate, {
        negotiated: false,
        bytes: null,
        fileName: "",
        mimeType: "",
        importId,
        importRow: row.rowNumber,
      });
      await audit(query, created.id, 1, actorId, "imported", "success");
      saved.push(created.id);
    }
    return { ok: true as const, saved, skippedDuplicates, rejected };
  });
}

async function insertEstimate(
  query: QueryFn,
  actorId: string,
  estimate: ParsedEstimate,
  extra: { negotiated: boolean; bytes: Uint8Array | null; fileName: string; mimeType: string; importId: string | null; importRow: number | null },
) {
  const estimateId = id();
  const versionId = id();
  await query(
    `insert into saved_estimates (id, owner_id, current_version, name, customer, project, tags, scenario_label, price_level, is_negotiated_pricing, org_id, business_unit, department)
     values ($1, $2, 1, $3, $4, $5, $6::text[], $7, $8, $9, $10, $11, $12)`,
    [estimateId, actorId, estimate.name, tagText(estimate.customer), estimate.project, estimate.tags, estimate.scenario, estimate.priceLevel, extra.negotiated, orgId(), tagText(estimate.businessUnit), tagText(estimate.department)],
  );
  await insertVersion(query, {
    versionId,
    estimateId,
    versionNumber: 1,
    actorId,
    ownerId: actorId,
    estimate,
    importId: extra.importId,
    importRow: extra.importRow,
    changeNote: "",
  });
  if (extra.bytes && extra.bytes.byteLength > 0) {
    await query(
      `insert into saved_estimate_files (id, version_id, file_name, mime_type, byte_size, sha256_checksum, file_bytes)
       values ($1, $2, $3, $4, $5, $6, $7)`,
      [id(), versionId, extra.fileName, extra.mimeType, extra.bytes.byteLength, sha256(extra.bytes), Buffer.from(extra.bytes)],
    );
  }
  if (estimate.costingUrl) await insertUrl(query, versionId, actorId, estimate.costingUrl);
  return { id: estimateId, versionId };
}

async function insertVersion(
  query: QueryFn,
  input: {
    versionId: string;
    estimateId: string;
    versionNumber: number;
    actorId: string;
    ownerId: string;
    estimate: ParsedEstimate;
    importId: string | null;
    importRow: number | null;
    changeNote: string;
  },
) {
  await query(
    `insert into saved_estimate_versions (
      id, estimate_id, version_number, author_id, owner_id, original_pricing_date, currency,
      monthly_total, annual_total, upfront_total, agreement, scenario, support_plan, assumptions,
      change_note, summary_only, import_id, import_row_number
    ) values (
      $1, $2, $3, $4, $5, $6, $7,
      $8::numeric, $9::numeric, $10::numeric, $11, $12, $13, $14::jsonb,
      $15, $16, $17, $18
    )`,
    [
      input.versionId,
      input.estimateId,
      input.versionNumber,
      input.actorId,
      input.ownerId,
      timestamp(input.estimate.createdUtc),
      input.estimate.currency,
      input.estimate.monthlyTotal,
      input.estimate.annualTotal,
      input.estimate.upfrontTotal,
      input.estimate.agreement,
      input.estimate.scenario,
      input.estimate.supportPlan,
      JSON.stringify(input.estimate.assumptions),
      input.changeNote,
      input.estimate.summaryOnly || input.estimate.lines.length === 0,
      input.importId,
      input.importRow,
    ],
  );
  for (const line of input.estimate.lines) await insertLine(query, input.versionId, line);
}

async function insertLine(query: QueryFn, versionId: string, line: ParsedLine) {
  await query(
    `insert into saved_estimate_line_items (
      id, version_id, line_order, service, label, region, sku, quantity, usage, licensing, term,
      meter_ids, rates, monthly_cost, upfront_cost, original_settings
    ) values ($1,$2,$3,$4,$5,$6,$7,$8::numeric,$9,$10,$11,$12::jsonb,$13::jsonb,$14::numeric,$15::numeric,$16::jsonb)`,
    [
      id(),
      versionId,
      line.lineOrder,
      line.service,
      line.label,
      line.region,
      line.sku,
      line.quantity,
      line.usage,
      line.licensing,
      line.term,
      JSON.stringify(line.meterIds),
      JSON.stringify(line.rates),
      line.monthlyCost,
      line.upfrontCost,
      JSON.stringify(line.originalSettings),
    ],
  );
}

async function insertUrl(query: QueryFn, versionId: string, actorId: string, url: string) {
  await query(
    `update saved_estimate_costing_urls set status = 'removed' where version_id = $1 and status = 'active'`,
    [versionId],
  );
  await query(
    `insert into saved_estimate_costing_urls (id, version_id, url, status, author_id) values ($1, $2, $3, 'active', $4)`,
    [id(), versionId, url, actorId],
  );
}

export async function addVersion(
  db: EstimateDb,
  actorId: string,
  estimateId: string,
  input: { expectedVersion: number; estimate: ParsedEstimate; bytes: Uint8Array | null; fileName: string; mimeType: string; changeNote?: string; saveAsCopy?: boolean; negotiated?: boolean; retailRefresh?: boolean },
) {
  if (!input.estimate.currency || input.estimate.monthlyTotal == null) {
    return { ok: false as const, code: "invalid", error: input.estimate.currencyFlag || "Currency and a monthly total are required." };
  }
  if (input.estimate.urlError) return { ok: false as const, code: "url", error: input.estimate.urlError };
  if (input.saveAsCopy) {
    const copy = await saveSingle(db, actorId, {
      fileName: input.fileName,
      mimeType: input.mimeType,
      bytes: input.bytes && input.bytes.byteLength > 0 ? input.bytes : new Uint8Array(),
      estimate: input.estimate,
      negotiated: Boolean(input.negotiated),
    });
    return copy.ok ? { ok: true as const, id: copy.id, copied: true } : copy;
  }
  return db.transaction(async (query) => {
    const found = await resolve(query, actorId, estimateId);
    if (!found || (found.access.role !== "owner" && found.access.role !== "editor") || found.row.status !== "active" || (input.retailRefresh && found.row.is_negotiated_pricing)) {
      return { ok: false as const, code: "denied", error: "You cannot add a version to this estimate." };
    }
    const updated = await query<{ current_version: number }>(
      `update saved_estimates set current_version = current_version + 1, updated_at = now(), name = $3
       where id = $1 and org_id = ${orgSql()} and current_version = $2 and status = 'active' returning current_version`,
      [estimateId, input.expectedVersion, input.estimate.name || found.row.name],
    );
    if (!updated.length) {
      const current = await query<{ current_version: number }>(`select current_version from saved_estimates where id = $1 and org_id = ${orgSql()}`, [estimateId]);
      await audit(query, estimateId, input.expectedVersion, actorId, "version_conflict", "conflict");
      return { ok: false as const, code: "conflict", error: input.retailRefresh ? "A newer version was saved. Reload and review prices again." : "A newer version was saved. Reload this estimate, or save the upload as a private copy.", currentVersion: current[0]?.current_version };
    }
    const versionNumber = updated[0].current_version;
    const versionId = id();
    await insertVersion(query, {
      versionId,
      estimateId,
      versionNumber,
      actorId,
      ownerId: actorId,
      estimate: input.estimate,
      importId: null,
      importRow: null,
      changeNote: input.changeNote ?? "",
    });
    if (input.bytes && input.bytes.byteLength) {
      await query(
        `insert into saved_estimate_files (id, version_id, file_name, mime_type, byte_size, sha256_checksum, file_bytes)
         values ($1, $2, $3, $4, $5, $6, $7)`,
        [id(), versionId, input.fileName, input.mimeType, input.bytes.byteLength, sha256(input.bytes), Buffer.from(input.bytes)],
      );
    }
    if (input.estimate.costingUrl) await insertUrl(query, versionId, actorId, input.estimate.costingUrl);
    await audit(query, estimateId, versionNumber, actorId, input.retailRefresh ? "pricing_refreshed" : "version_added", "success");
    return { ok: true as const, id: estimateId, version: versionNumber };
  });
}

export async function setCostingUrl(db: EstimateDb, actorId: string, estimateId: string, versionNumber: number, url: string) {
  const check = validateCostingUrl(url);
  if (!check.ok) return { ok: false as const, code: "url", error: check.error };
  return db.transaction(async (query) => {
    const found = await resolve(query, actorId, estimateId);
    if (!found || found.row.status !== "active" || (found.access.role !== "owner" && found.access.role !== "editor") || !seesVersion(found.access, versionNumber)) {
      return { ok: false as const, code: "denied", error: "You cannot change the costing link on this version." };
    }
    const versions = await query<{ id: string }>(
      `select id from saved_estimate_versions where estimate_id = $1 and version_number = $2`,
      [estimateId, versionNumber],
    );
    if (!versions[0]) return { ok: false as const, code: "missing", error: "That version does not exist." };
    if (check.blank) {
      await query(`update saved_estimate_costing_urls set status = 'removed' where version_id = $1 and status = 'active'`, [versions[0].id]);
    } else {
      await insertUrl(query, versions[0].id, actorId, check.url);
    }
    await audit(query, estimateId, versionNumber, actorId, check.blank ? "url_cleared" : "url_set", "success");
    return { ok: true as const };
  });
}

export async function openEstimate(db: EstimateDb, actorId: string, estimateId: string, version?: number) {
  const found = await db.query<EstimateRow>(`select * from saved_estimates where id = $1 and org_id = ${orgSql()}`, [estimateId]).then(async (rows) => {
    const row = rows[0];
    if (!row) return null;
    return resolve(db.query, actorId, estimateId);
  });
  if (!found) return { ok: false as const, code: "denied", error: "That estimate is not available." };
  const chosen = version ?? (found.access.versions === "all" ? found.row.current_version : Math.max(...found.access.versions));
  if (!seesVersion(found.access, chosen)) return { ok: false as const, code: "denied", error: "That version is not included in your access." };
  const versions = await db.query<Record<string, unknown>>(
    `select id, version_number, uploaded_at, original_pricing_date, currency,
            monthly_total::text as monthly_total, annual_total::text as annual_total, upfront_total::text as upfront_total,
            agreement, scenario, support_plan, assumptions, change_note, summary_only
     from saved_estimate_versions where estimate_id = $1 and version_number = $2`,
    [estimateId, chosen],
  );
  const versionRow = versions[0];
  if (!versionRow) return { ok: false as const, code: "missing", error: "That version does not exist." };
  const lines = await db.query<Record<string, unknown>>(
    `select line_order, service, label, region, sku, quantity::text as quantity, usage, licensing, term,
            meter_ids, rates, monthly_cost::text as monthly_cost, upfront_cost::text as upfront_cost, original_settings
     from saved_estimate_line_items where version_id = $1 order by line_order`,
    [versionRow.id],
  );
  const urls = await db.query<{ url: string }>(
    `select url from saved_estimate_costing_urls where version_id = $1 and status = 'active' order by created_at desc limit 1`,
    [versionRow.id],
  );
  const files = await db.query<{ file_name: string }>(`select file_name from saved_estimate_files where version_id = $1`, [versionRow.id]);
  const prices = seesPrices(found.row, found.access);
  const urlAllowed = prices && found.access.canUrl;
  return {
    ok: true as const,
    id: found.row.id,
    name: found.row.name,
    customer: found.row.customer,
    project: found.row.project,
    businessUnit: found.row.business_unit ?? "",
    department: found.row.department ?? "",
    tags: tagsOf(found.row.tags),
    scenarioLabel: found.row.scenario_label,
    priceLevel: found.row.price_level,
    negotiated: found.row.is_negotiated_pricing,
    status: found.row.status,
    currentVersion: found.row.current_version,
    ownerId: found.row.owner_id,
    deletedAt: iso(found.row.deleted_at),
    recoveryDeadlineAt: iso(found.row.recovery_deadline_at),
    updatedAt: iso(found.row.updated_at),
    role: found.access.role,
    pricingHidden: !prices,
    urlState: !urlAllowed ? "hidden" : urls[0] ? "present" : "missing",
    costingUrl: urlAllowed ? urls[0]?.url ?? null : null,
    fileAvailable: Boolean(files[0]) && prices && found.access.canFile,
    fileName: files[0]?.file_name ?? null,
    version: presentVersion(versionRow, prices),
    lines: lines.map((line) => presentLine(line, prices)),
    versions: await versionNumbers(db.query, estimateId, found.access),
  };
}

export async function listEstimateAudit(db: EstimateDb, actorId: string, estimateId: string) {
  const found = await resolve(db.query, actorId, estimateId);
  if (!found) return { ok: false as const, code: "denied", error: "That estimate is not available." };
  const rows = await db.query<{
    id: string;
    event: string;
    outcome: string;
    version_number: number | null;
    actor_id: string;
    actor_name: string | null;
    created_at: string | Date;
  }>(
    `select a.id, a.event, a.outcome, a.version_number, a.actor_id,
            coalesce(nullif(u.display_name, ''), u.username, a.actor_id) as actor_name,
            a.created_at
     from saved_estimate_audit a
     left join users u on u.id = a.actor_id
     where a.estimate_id = $1
     order by a.created_at desc, a.id desc`,
    [estimateId],
  );
  return {
    ok: true as const,
    events: rows.map((row) => ({
      id: row.id,
      event: row.event,
      outcome: row.outcome,
      versionNumber: row.version_number == null ? null : Number(row.version_number),
      actorId: row.actor_id,
      actorName: row.actor_name || row.actor_id,
      createdAt: iso(row.created_at) ?? "",
    })),
  };
}

function presentVersion(row: Record<string, unknown>, prices: boolean) {
  return {
    id: String(row.id),
    versionNumber: Number(row.version_number),
    uploadedAt: iso(row.uploaded_at),
    originalPricingDate: iso(row.original_pricing_date),
    currency: String(row.currency),
    monthlyTotal: prices ? textNum(row.monthly_total) : null,
    annualTotal: prices ? textNum(row.annual_total) : null,
    upfrontTotal: prices ? textNum(row.upfront_total) : null,
    agreement: String(row.agreement ?? ""),
    scenario: String(row.scenario ?? ""),
    supportPlan: String(row.support_plan ?? ""),
    assumptions: row.assumptions ?? {},
    changeNote: String(row.change_note ?? ""),
    summaryOnly: Boolean(row.summary_only),
  };
}

function presentLine(row: Record<string, unknown>, prices: boolean) {
  return {
    lineOrder: Number(row.line_order),
    service: String(row.service ?? ""),
    label: String(row.label ?? ""),
    region: String(row.region ?? ""),
    sku: String(row.sku ?? ""),
    quantity: textNum(row.quantity),
    usage: String(row.usage ?? ""),
    licensing: String(row.licensing ?? ""),
    term: String(row.term ?? ""),
    meterIds: row.meter_ids ?? [],
    rates: prices ? row.rates ?? {} : {},
    monthlyCost: prices ? textNum(row.monthly_cost) : null,
    upfrontCost: prices ? textNum(row.upfront_cost) : null,
    originalSettings: prices ? row.original_settings ?? {} : {},
  };
}

async function versionNumbers(query: QueryFn, estimateId: string, access: Access): Promise<number[]> {
  const rows = await query<{ version_number: number }>(
    `select version_number from saved_estimate_versions where estimate_id = $1 order by version_number`,
    [estimateId],
  );
  return rows.map((row) => Number(row.version_number)).filter((version) => seesVersion(access, version));
}

export async function downloadVersion(db: EstimateDb, actorId: string, estimateId: string, versionNumber?: number) {
  const opened = await openEstimate(db, actorId, estimateId, versionNumber);
  if (!opened.ok) return opened;
  if (opened.pricingHidden) return { ok: false as const, code: "denied", error: "You do not have access to these prices." };
  const version = await db.query<{ id: string }>(
    `select id from saved_estimate_versions where estimate_id = $1 and version_number = $2`,
    [estimateId, opened.version.versionNumber],
  );
  const files = await db.query<{ file_name: string; mime_type: string; file_bytes: unknown; sha256_checksum: string }>(
    `select file_name, mime_type, file_bytes, sha256_checksum from saved_estimate_files where version_id = $1`,
    [version[0].id],
  );
  if (files[0]) {
    if (!opened.fileAvailable) return { ok: false as const, code: "denied", error: "You do not have access to the original file." };
    const bytes = asBytes(files[0].file_bytes);
    if (sha256(bytes) !== files[0].sha256_checksum) {
      return { ok: false as const, code: "corrupt", error: "The stored workbook does not match its checksum." };
    }
    await audit(db.query, estimateId, opened.version.versionNumber, actorId, "file_downloaded", "success");
    return { ok: true as const, fileName: files[0].file_name, mimeType: files[0].mime_type, bytes, sha256: files[0].sha256_checksum };
  }
  const bytes = await summaryWorkbook(opened);
  return { ok: true as const, fileName: `${opened.name || "estimate"}.xlsx`, mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", bytes, sha256: sha256(bytes), generated: true };
}

async function summaryWorkbook(opened: Extract<Awaited<ReturnType<typeof openEstimate>>, { ok: true }>): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Estimate");
  sheet.addRow(["Estimate name", opened.name]);
  sheet.addRow(["Currency", opened.version.currency]);
  sheet.addRow(["Monthly total", opened.version.monthlyTotal ?? ""]);
  sheet.addRow(["Annual total", opened.version.annualTotal ?? ""]);
  sheet.addRow(["Upfront total", opened.version.upfrontTotal ?? ""]);
  sheet.addRow(["CreatedUTC", opened.version.originalPricingDate ?? ""]);
  const buffer = await workbook.xlsx.writeBuffer();
  return new Uint8Array(buffer);
}

export async function compareVersions(db: EstimateDb, actorId: string, estimateId: string, left: number, right: number) {
  const openedLeft = await openEstimate(db, actorId, estimateId, left);
  const openedRight = await openEstimate(db, actorId, estimateId, right);
  if (!openedLeft.ok) return openedLeft;
  if (!openedRight.ok) return openedRight;
  if (openedLeft.pricingHidden || openedRight.pricingHidden) {
    return { ok: false as const, code: "negotiated", error: "Negotiated prices are hidden for this share." };
  }
  if (openedLeft.version.currency !== openedRight.version.currency) {
    return { ok: false as const, code: "currency", error: `These versions use ${openedLeft.version.currency} and ${openedRight.version.currency}. Compare them after they use the same currency.` };
  }
  const before = await db.query(`select version_number, monthly_total::text from saved_estimate_versions where estimate_id = $1 order by version_number`, [estimateId]);
  const changes = diffLines(openedLeft.lines, openedRight.lines);
  const after = await db.query(`select version_number, monthly_total::text from saved_estimate_versions where estimate_id = $1 order by version_number`, [estimateId]);
  if (JSON.stringify(before) !== JSON.stringify(after)) throw new Error("compare mutated a version");
  return {
    ok: true as const,
    left: { version: left, uploadedAt: openedLeft.version.uploadedAt, originalPricingDate: openedLeft.version.originalPricingDate, currency: openedLeft.version.currency, monthlyTotal: openedLeft.version.monthlyTotal, annualTotal: openedLeft.version.annualTotal, upfrontTotal: openedLeft.version.upfrontTotal },
    right: { version: right, uploadedAt: openedRight.version.uploadedAt, originalPricingDate: openedRight.version.originalPricingDate, currency: openedRight.version.currency, monthlyTotal: openedRight.version.monthlyTotal, annualTotal: openedRight.version.annualTotal, upfrontTotal: openedRight.version.upfrontTotal },
    monthlyDelta: delta(openedRight.version.monthlyTotal, openedLeft.version.monthlyTotal),
    annualDelta: delta(openedRight.version.annualTotal, openedLeft.version.annualTotal),
    upfrontDelta: delta(openedRight.version.upfrontTotal, openedLeft.version.upfrontTotal),
    changes,
  };
}

function delta(later: string | null, earlier: string | null): string | null {
  if (later == null || earlier == null) return null;
  return decimalSubtract(later, earlier);
}

function diffLines(left: { service: string; label: string; sku: string; region: string; term: string; quantity: string | null; monthlyCost: string | null; upfrontCost: string | null; lineOrder: number }[], right: typeof left) {
  const key = (line: { service: string; label: string; sku: string; lineOrder: number }) => `${line.lineOrder}|${line.service}|${line.label}|${line.sku}`;
  const leftMap = new Map(left.map((line) => [key(line), line]));
  const rightMap = new Map(right.map((line) => [key(line), line]));
  const changes: { kind: string; label: string; fields: string[] }[] = [];
  for (const [id, line] of rightMap) {
    const previous = leftMap.get(id);
    if (!previous) {
      changes.push({ kind: "added", label: line.label || line.service, fields: [] });
      continue;
    }
    const fields = (["region", "term", "quantity", "monthlyCost", "upfrontCost"] as const).filter((field) => previous[field] !== line[field]);
    if (fields.length) changes.push({ kind: "changed", label: line.label || line.service, fields: [...fields] });
  }
  for (const [id, line] of leftMap) {
    if (!rightMap.has(id)) changes.push({ kind: "removed", label: line.label || line.service, fields: [] });
  }
  return changes;
}

/** A derivative keeps the service settings. The Azure URL belongs to the source version. */
export function fromVersion(opened: Extract<Awaited<ReturnType<typeof openEstimate>>, { ok: true }>): ParsedEstimate {
  return {
    name: opened.name,
    customer: opened.customer,
    project: opened.project,
    businessUnit: opened.businessUnit,
    department: opened.department,
    tags: opened.tags,
    currency: opened.version.currency,
    currencyFlag: null,
    monthlyTotal: opened.version.monthlyTotal,
    annualTotal: opened.version.annualTotal,
    upfrontTotal: opened.version.upfrontTotal,
    createdUtc: opened.version.originalPricingDate,
    priceLevel: opened.priceLevel,
    scenario: opened.version.scenario || opened.scenarioLabel,
    costingUrl: null,
    urlError: null,
    supportPlan: opened.version.supportPlan,
    agreement: opened.version.agreement,
    assumptions: (opened.version.assumptions ?? {}) as Record<string, string>,
    lines: opened.lines.map((line) => ({
      lineOrder: line.lineOrder,
      service: line.service,
      label: line.label,
      region: line.region,
      sku: line.sku,
      quantity: line.quantity,
      usage: line.usage,
      licensing: line.licensing,
      term: line.term,
      meterIds: Array.isArray(line.meterIds) ? line.meterIds : [],
      rates: (line.rates ?? {}) as Record<string, unknown>,
      monthlyCost: line.monthlyCost,
      upfrontCost: line.upfrontCost,
      originalSettings: (line.originalSettings ?? {}) as Record<string, string>,
    })),
    summaryOnly: opened.version.summaryOnly,
  };
}

export async function copyScenario(db: EstimateDb, actorId: string, estimateId: string, version?: number) {
  const opened = await openEstimate(db, actorId, estimateId, version);
  if (!opened.ok) return opened;
  if (opened.pricingHidden || opened.version.monthlyTotal == null) {
    return { ok: false as const, code: "negotiated", error: "Negotiated prices are hidden, so this share cannot be copied." };
  }
  const estimate = { ...fromVersion(opened), name: `${opened.name} scenario` };
  return db.transaction(async (query) => {
    const created = await insertEstimate(query, actorId, estimate, {
      negotiated: opened.negotiated,
      bytes: null,
      fileName: "",
      mimeType: "",
      importId: null,
      importRow: null,
    });
    await audit(query, created.id, 1, actorId, "scenario_copied", "success");
    return { ok: true as const, id: created.id };
  });
}

/** Tags are short labels; trimmed and capped so a pasted paragraph cannot become one. */
function tagText(value: unknown): string {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, 80) : "";
}

/**
 * Sets the record (customer, business unit or department, by organization kind) and the tags
 * below it. Pricing and versions are untouched, so the import's "updated" date does not move.
 */
export async function setEstimateTags(
  db: EstimateDb,
  actorId: string,
  estimateId: string,
  tags: { customer?: unknown; businessUnit?: unknown; department?: unknown },
) {
  return db.transaction(async (query) => {
    const found = await resolve(query, actorId, estimateId);
    if (!found || found.access.role === "viewer") return { ok: false as const, code: "denied", error: "You can view this import, not change it." };
    const next = {
      customer: tags.customer === undefined ? found.row.customer : tagText(tags.customer),
      businessUnit: tags.businessUnit === undefined ? found.row.business_unit ?? "" : tagText(tags.businessUnit),
      department: tags.department === undefined ? found.row.department ?? "" : tagText(tags.department),
    };
    await query(
      `update saved_estimates set customer = $2, business_unit = $3, department = $4 where id = $1 and org_id = ${orgSql()}`,
      [estimateId, next.customer, next.businessUnit, next.department],
    );
    await audit(query, estimateId, found.row.current_version, actorId, "tagged", "success");
    return { ok: true as const, ...next };
  });
}

export async function archiveEstimate(db: EstimateDb, actorId: string, estimateId: string, manager = false) {
  return setStatus(db, actorId, estimateId, "archived", "archived", manager);
}

export async function restoreEstimate(db: EstimateDb, actorId: string, estimateId: string, manager = false) {
  return db.transaction(async (query) => {
    const rows = await query<EstimateRow>(
      manager
        ? `select * from saved_estimates where id = $1 and org_id = ${orgSql()}`
        : `select * from saved_estimates where id = $1 and org_id = ${orgSql()} and owner_id = $2`,
      manager ? [estimateId] : [estimateId, actorId],
    );
    if (!rows[0] || rows[0].status === "active") return { ok: false as const, code: "denied", error: "Only the owner can restore this estimate." };
    await query(
      `update saved_estimates set status = 'active', deleted_at = null, recovery_deadline_at = null, updated_at = now() where id = $1 and org_id = ${orgSql()}`,
      [estimateId],
    );
    await audit(query, estimateId, rows[0].current_version, actorId, "restored", "success");
    return { ok: true as const };
  });
}

export async function transferOwnership(db: EstimateDb, actorId: string, estimateId: string, nextOwnerId: string, manager = false) {
  return db.transaction(async (query) => {
    const rows = await query<{ current_version: number }>(
      manager
        ? `update saved_estimates set owner_id = $2, updated_at = now() where id = $1 and org_id = ${orgSql()} returning current_version`
        : `update saved_estimates set owner_id = $3, updated_at = now() where id = $1 and org_id = ${orgSql()} and owner_id = $2 returning current_version`,
      manager ? [estimateId, nextOwnerId] : [estimateId, actorId, nextOwnerId],
    );
    if (!rows[0]) return { ok: false as const, code: "denied", error: "Only the owner can transfer this estimate." };
    await audit(query, estimateId, rows[0].current_version, actorId, "transferred", "success");
    return { ok: true as const };
  });
}

export async function softDelete(db: EstimateDb, actorId: string, estimateId: string, manager = false) {
  return db.transaction(async (query) => {
    const rows = await query<{ current_version: number }>(
      manager
        ? `update saved_estimates
           set status = 'deleted', deleted_at = now(), recovery_deadline_at = now() + interval '30 days', updated_at = now()
           where id = $1 and org_id = ${orgSql()} and status <> 'deleted'
           returning current_version`
        : `update saved_estimates
           set status = 'deleted', deleted_at = now(), recovery_deadline_at = now() + interval '30 days', updated_at = now()
           where id = $1 and org_id = ${orgSql()} and owner_id = $2 and status <> 'deleted'
           returning current_version`,
      manager ? [estimateId] : [estimateId, actorId],
    );
    if (!rows[0]) return { ok: false as const, code: "denied", error: "Only the owner can delete this estimate." };
    await query(`update saved_estimate_grants set revoked_at = now() where estimate_id = $1 and revoked_at is null`, [estimateId]);
    await audit(query, estimateId, rows[0].current_version, actorId, "deleted", "success");
    return { ok: true as const };
  });
}

async function setStatus(db: EstimateDb, actorId: string, estimateId: string, status: string, event: string, manager = false) {
  return db.transaction(async (query) => {
    const rows = await query<{ current_version: number }>(
      manager
        ? `update saved_estimates set status = $2, updated_at = now() where id = $1 and org_id = ${orgSql()} and status = 'active' returning current_version`
        : `update saved_estimates set status = $3, updated_at = now() where id = $1 and org_id = ${orgSql()} and owner_id = $2 and status = 'active' returning current_version`,
      manager ? [estimateId, status] : [estimateId, actorId, status],
    );
    if (!rows[0]) return { ok: false as const, code: "denied", error: "Only the owner can change this estimate." };
    await audit(query, estimateId, rows[0].current_version, actorId, event, "success");
    return { ok: true as const };
  });
}

const CATEGORY_SQL = `coalesce((
  select nullif(trim(coalesce(
    nullif(li.original_settings->>'Service category', ''),
    nullif(li.original_settings->>'Category', ''),
    nullif(li.service, '')
  )), '')
  from saved_estimate_line_items li
  where li.version_id = v.id
  order by li.line_order
  limit 1
), nullif(e.scenario_label, ''), 'General')`;

export async function listEstimates(
  db: EstimateDb,
  actorId: string,
  filter: { tab?: string; q?: string; currency?: string; ownerId?: string; scenario?: string; priceLevel?: string; category?: string; missingUrl?: boolean; from?: string; to?: string; customer?: string; businessUnit?: string; department?: string },
) {
  const tab = filter.tab || "mine";
  const params: unknown[] = [actorId, orgId()];
  const includeShared = tab === "shared" || tab === "all";
  const teamEstimates = includeShared && (await relationReady(db.query, "team_estimates"));
  const rbac = includeShared && (await relationReady(db.query, "rbac_assignments"));
  const sharedAccess = [
    `exists (
        select 1 from saved_estimate_grants g
        where g.estimate_id = e.id and g.revoked_at is null and (g.expires_at is null or g.expires_at > now())
          and ((g.grantee_type = 'user' and g.grantee_id = $1) or (g.grantee_type = 'team' and g.grantee_id in (select team_id from team_members where user_id = $1)))
      )`,
    teamEstimates
      ? `exists (
          select 1 from team_estimates te
          join team_members tm on tm.team_id = te.team_id
          where te.estimate_id = e.id and tm.user_id = $1
        )`
      : "",
    rbac
      ? `exists (
          select 1 from rbac_assignments a
          join rbac_roles r on r.id = a.role_id
          where (a.expires_at is null or a.expires_at > now())
            and a.org_id = e.org_id
            and ('sheets:read' = any(r.permissions) or 'sheets:edit' = any(r.permissions) or 'sheets:export' = any(r.permissions))
            and (
              (a.subject_type = 'user' and a.subject_id = $1)
              or (a.subject_type = 'team' and a.subject_id in (select team_id from team_members where user_id = $1))
            )
            and (
              (a.resource_type = 'workspace' and a.resource_id is null)
              or (a.resource_type = 'estimate' and a.resource_id = e.id)
              ${teamEstimates ? "or (a.resource_type = 'team' and a.resource_id in (select team_id from team_estimates te2 where te2.estimate_id = e.id))" : ""}
            )
        )`
      : "",
  ].filter(Boolean).join(" or ");
  let where = tab === "shared"
    ? `e.owner_id <> $1 and e.status = 'active' and (${sharedAccess})`
    : tab === "archived"
      ? `e.owner_id = $1 and e.status = 'archived'`
      : tab === "all"
        ? `((e.owner_id = $1 and e.status = 'active') or (e.owner_id <> $1 and e.status = 'active' and (${sharedAccess})))`
        : `e.owner_id = $1 and e.status = 'active'`;
  if (filter.q) {
    params.push(`%${filter.q}%`);
    const mark = `$${params.length}`;
    where += ` and (e.name ilike ${mark} or e.customer ilike ${mark} or e.project ilike ${mark} or e.business_unit ilike ${mark} or e.department ilike ${mark} or e.id ilike ${mark} or exists (select 1 from unnest(e.tags) tag where tag ilike ${mark}))`;
  }
  // Tag filters match the whole tag, ignoring case.
  for (const [column, value] of [["customer", filter.customer], ["business_unit", filter.businessUnit], ["department", filter.department]] as const) {
    if (!value) continue;
    params.push(value);
    where += ` and lower(e.${column}) = lower($${params.length})`;
  }
  if (filter.ownerId) {
    params.push(filter.ownerId);
    where += ` and e.owner_id = $${params.length}`;
  }
  if (filter.scenario) {
    params.push(filter.scenario);
    where += ` and e.scenario_label = $${params.length}`;
  }
  if (filter.priceLevel) {
    params.push(filter.priceLevel);
    where += ` and e.price_level = $${params.length}`;
  }
  if (filter.category) {
    params.push(filter.category);
    where += ` and ${CATEGORY_SQL} = $${params.length}`;
  }
  if (filter.from) {
    params.push(filter.from);
    where += ` and e.updated_at >= $${params.length}`;
  }
  if (filter.to) {
    params.push(filter.to);
    where += ` and e.updated_at <= $${params.length}`;
  }
  if (filter.currency) {
    params.push(filter.currency);
    where += ` and exists (select 1 from saved_estimate_versions v where v.estimate_id = e.id and v.version_number = e.current_version and v.currency = $${params.length})`;
  }
  if (filter.missingUrl) {
    where += ` and not exists (
      select 1 from saved_estimate_versions v
      join saved_estimate_costing_urls u on u.version_id = v.id and u.status = 'active'
      where v.estimate_id = e.id and v.version_number = e.current_version
    )`;
  }
  const rbacMatch = rbac
    ? `or exists (
        select 1 from rbac_assignments a
        join rbac_roles r on r.id = a.role_id
        where (a.expires_at is null or a.expires_at > now())
          and a.org_id = e.org_id
          and PERMISSION = any(r.permissions)
          and (
            (a.subject_type = 'user' and a.subject_id = $1)
            or (a.subject_type = 'team' and a.subject_id in (select team_id from team_members where user_id = $1))
          )
          and (
            (a.resource_type = 'workspace' and a.resource_id is null)
            or (a.resource_type = 'estimate' and a.resource_id = e.id)
          )
      )`
    : "";
  const rows = await db.query(
    `select e.id, e.name, e.customer, e.project, e.business_unit, e.department, e.tags, e.scenario_label, e.price_level, e.status, e.updated_at, e.current_version, e.owner_id,
            e.is_negotiated_pricing, v.currency, v.summary_only,
            v.monthly_total::text as monthly_total, v.annual_total::text as annual_total, v.upfront_total::text as upfront_total,
            ${CATEGORY_SQL} as category,
            (
              select u.url
              from saved_estimate_versions cv
              join saved_estimate_costing_urls u on u.version_id = cv.id and u.status = 'active'
              where cv.estimate_id = e.id and cv.version_number = e.current_version
              order by u.created_at desc
              limit 1
            ) as costing_url,
            exists (
              select 1 from saved_estimate_versions cv
              join saved_estimate_costing_urls u on u.version_id = cv.id and u.status = 'active'
              where cv.estimate_id = e.id and cv.version_number = e.current_version
            ) as has_url,
            (
              exists (
                select 1 from saved_estimate_grants g
                where g.estimate_id = e.id and g.revoked_at is null and (g.expires_at is null or g.expires_at > now())
                  and g.can_access_url
                  and ((g.grantee_type = 'user' and g.grantee_id = $1)
                    or (g.grantee_type = 'team' and g.grantee_id in (select team_id from team_members where user_id = $1)))
              )
              ${rbacMatch.replace("PERMISSION", "'sheets:view_costing_url'")}
            ) as allow_url,
            (
              exists (
                select 1 from saved_estimate_grants g
                where g.estimate_id = e.id and g.revoked_at is null and (g.expires_at is null or g.expires_at > now())
                  and g.can_view_negotiated_pricing
                  and ((g.grantee_type = 'user' and g.grantee_id = $1)
                    or (g.grantee_type = 'team' and g.grantee_id in (select team_id from team_members where user_id = $1)))
              )
              ${rbacMatch.replace("PERMISSION", "'sheets:view_negotiated_pricing'")}
            ) as show_prices
     from saved_estimates e
     join saved_estimate_versions v on v.estimate_id = e.id and v.version_number = e.current_version
     where e.org_id = $2 and (${where})
     order by e.updated_at desc
     limit 200`,
    params,
  );
  return rows.map((row) => {
    const negotiated = row.is_negotiated_pricing === true || row.is_negotiated_pricing === "t" || row.is_negotiated_pricing === "true";
    const owned = String(row.owner_id) === actorId;
    const showPrices = owned || !negotiated || row.show_prices === true || row.show_prices === "t" || row.show_prices === "true";
    const hasUrl = row.has_url === true || row.has_url === "t" || row.has_url === "true";
    const allowUrl = showPrices && (owned || row.allow_url === true || row.allow_url === "t" || row.allow_url === "true");
    return {
      id: String(row.id),
      name: String(row.name),
      customer: String(row.customer ?? ""),
      project: String(row.project ?? ""),
      businessUnit: String(row.business_unit ?? ""),
      department: String(row.department ?? ""),
      tags: tagsOf(row.tags),
      scenario: String(row.scenario_label ?? ""),
      priceLevel: String(row.price_level ?? ""),
      status: String(row.status),
      updatedAt: iso(row.updated_at),
      currentVersion: Number(row.current_version),
      ownerId: String(row.owner_id),
      refreshable: owned && row.status === "active" && !on(row.summary_only),
      category: String(row.category ?? "General"),
      currency: showPrices ? String(row.currency) : "",
      monthlyTotal: showPrices ? textNum(row.monthly_total) : null,
      annualTotal: showPrices ? textNum(row.annual_total) : null,
      upfrontTotal: showPrices ? textNum(row.upfront_total) : null,
      costingUrl: allowUrl && hasUrl && row.costing_url ? String(row.costing_url) : null,
      missingUrl: !hasUrl,
      negotiated,
    };
  });
}
