import { randomUUID } from "node:crypto";
import { assertSameOrigin, rateLimit, userFromRequest } from "@/lib/auth";
import { BodyError, readBoundedBody, readBoundedJson } from "@/lib/bounded-body";
import { getCustomer } from "@/lib/customers";
import { memberByUsername } from "@/lib/orgs";
import { orgId, runInOrg } from "@/lib/tenant";
import { withActivity } from "@/lib/activity";
import { refreshEstimate } from "@/lib/estimates/refresh";
import { appDb } from "@/lib/estimates/app-db";
import { bulkCounts, classifyRow, parseColumnMap, parsePaste, parseUpload, templateWorkbook, XLSX_MIME, type ParsedEstimate } from "@/lib/estimates/parser";
import {
  addVersion,
  archiveEstimate,
  compareVersions,
  copyScenario,
  downloadVersion,
  grantAccess,
  listEstimateAudit,
  listEstimates,
  listGrants,
  openEstimate,
  restoreEstimate,
  revokeGrant,
  saveBulk,
  saveSingle,
  setCostingUrl,
  setEstimateTags,
  softDelete,
  transferOwnership,
  updateGrant,
  addComment,
  deleteComment,
  listComments,
} from "@/lib/estimates/store";
import { validateCostingUrl } from "@/lib/estimates/url-validator";
import { assignmentGrants, checkPermission } from "@/lib/rbac";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ path?: string[] }> };

export async function GET(request: Request, ctx: Ctx) {
  return handle(request, ctx);
}
export async function POST(request: Request, ctx: Ctx) {
  return handle(request, ctx);
}
export async function PATCH(request: Request, ctx: Ctx) {
  return handle(request, ctx);
}
export async function DELETE(request: Request, ctx: Ctx) {
  return handle(request, ctx);
}

async function handle(request: Request, ctx: Ctx) {
  try {
    if (request.method !== "GET" && request.method !== "HEAD") assertSameOrigin(request);
  } catch {
    return json({ error: "Start this action in Meridian." }, 403);
  }
  try {
    const user = await userFromRequest(request);
    if (!user) return json({ error: "Sign in required." }, 401);
    if (!user.orgId) return json({ error: "Join or create an organization to continue.", code: "no_org" }, 403);
    // Every query below reads the organization from this scope, so none can cross tenants.
    const path = (await ctx.params).path ?? [];
    // Every successful change also adds a line to the page audit trail.
    return await runInOrg(user.orgId, () => withActivity("estimates", request, path, user, async () => {
      const db = appDb();
      if (path.length === 0 && request.method === "GET") {
        const url = new URL(request.url);
        const customerId = url.searchParams.get("customerId");
        const customer = customerId ? await getCustomer(customerId) : null;
        if (customerId && customer?.status !== "active") return json({ error: "Customer unavailable." }, 404);
        return json({
          estimates: await listEstimates(db, user.id, {
            tab: url.searchParams.get("tab") || "mine",
            q: url.searchParams.get("q") || undefined,
            currency: url.searchParams.get("currency") || undefined,
            ownerId: url.searchParams.get("owner") || undefined,
            scenario: url.searchParams.get("scenario") || undefined,
            priceLevel: url.searchParams.get("priceLevel") || undefined,
            category: url.searchParams.get("category") || undefined,
            missingUrl: url.searchParams.get("missingUrl") === "1",
            from: url.searchParams.get("from") || undefined,
            to: url.searchParams.get("to") || undefined,
            customer: customer?.name || url.searchParams.get("customer") || undefined,
            businessUnit: url.searchParams.get("businessUnit") || undefined,
            department: url.searchParams.get("department") || undefined,
          }),
        });
      }
      if (path.length === 1 && path[0] === "template" && request.method === "GET") {
        const bytes = await templateWorkbook();
        return new Response(Buffer.from(bytes), {
          headers: {
            "content-type": XLSX_MIME,
            "content-disposition": "attachment; filename=\"meridian-estimates-template.xlsx\"",
          },
        });
      }
      if (path.length === 1 && path[0] === "preview" && request.method === "POST") return preview(request, user.id);
      if (path.length === 1 && path[0] === "bulk" && request.method === "POST") return bulk(request, user.id);
      if (path.length === 0 && request.method === "POST") return createSingle(request, user.id);
      if (path.length >= 1 && path[0] !== "template" && path[0] !== "preview" && path[0] !== "bulk") {
        return estimateRoutes(request, user.id, path);
      }
      return json({ error: "That estimates action does not exist." }, 404);
    }));
  } catch (error) {
    if (error instanceof BodyError) return json({ error: error.message }, error.status);
    return json({ error: "The estimate request could not be completed." }, 500);
  }
}

// The parser caps each file at 15 MiB. Bound the whole request before materializing form data.
const MAX_FILE = 15 * 1024 * 1024;
const MAX_FORM = MAX_FILE + 64 * 1024;

async function uploadForm(request: Request) {
  const type = request.headers.get("content-type") ?? "";
  if (type.split(";")[0].trim().toLowerCase() !== "multipart/form-data") {
    throw new BodyError("Send the workbook as a multipart upload.", 415);
  }
  const bytes = await readBoundedBody(request, MAX_FORM);
  try {
    return await new Response(bytes, { headers: { "content-type": type } }).formData();
  } catch {
    throw new BodyError("Could not read the upload. Choose the file again.");
  }
}

async function preview(request: Request, userId: string) {
  if (!(await rateLimit(`estimate-upload:${userId}`, 20, 60))) return json({ error: "Too many uploads. Wait a minute." }, 429);
  const content = request.headers.get("content-type") ?? "";
  if (content.split(";")[0].trim().toLowerCase() === "application/json") {
    const body = (await readBoundedJson(request, MAX_FILE)) as { paste?: string; mappedRows?: Record<string, string>[] } | null;
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new BodyError("Send saved rows as a table.");
    if (Array.isArray(body.mappedRows)) {
      if (!body.mappedRows.every((row) => row && typeof row === "object" && !Array.isArray(row)
        && Object.values(row).every((field) => typeof field === "string"))) throw new BodyError("Check the mapped rows.");
      const rows = body.mappedRows.map((fields, index) => classifyRow(index + 2, fields));
      return json({ ok: true, kind: "bulk", rows, counts: bulkCounts(rows), importId: randomUUID() });
    }
    if (typeof body.paste !== "string") throw new BodyError("Paste saved rows as a table.");
    const parsed = parsePaste(body.paste);
    if (!parsed.ok) return json(parsed, parsed.code === "mapping" ? 200 : 400);
    if (parsed.kind !== "bulk") return json({ error: "Paste saved rows as a table." }, 400);
    return json({ ok: true, kind: "bulk", rows: parsed.rows, counts: bulkCounts(parsed.rows), importId: randomUUID() });
  }
  const form = await uploadForm(request);
  const file = form.get("file");
  if (!(file instanceof File)) return json({ error: "Choose an .xlsx workbook or a UTF-8 CSV file." }, 400);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const parsed = await parseUpload(file.name, bytes, parseColumnMap(String(form.get("columnMap") ?? "")));
  if (!parsed.ok) return json(parsed, parsed.code === "mapping" ? 200 : 400);
  if (parsed.kind === "bulk") return json({ ok: true, kind: "bulk", rows: parsed.rows, counts: bulkCounts(parsed.rows), importId: randomUUID() });
  const merged = applyUrl(parsed.estimate, form.has("costingUrl") ? String(form.get("costingUrl") ?? "") : null);
  if (merged.error) return json({ ok: false, code: "url", error: merged.error, estimate: parsed.estimate }, 200);
  return json({ ok: true, kind: "single", estimate: merged.estimate });
}

async function createSingle(request: Request, userId: string) {
  if (!(await checkPermission(userId, "sheets:create", { resourceType: "workspace" }))) return json({ error: "You do not have permission to create a saved estimate." }, 403);
  if (!(await rateLimit(`estimate-upload:${userId}`, 20, 60))) return json({ error: "Too many uploads. Wait a minute." }, 429);
  const form = await uploadForm(request);
  const file = form.get("file");
  if (!(file instanceof File)) return json({ error: "Choose an .xlsx workbook or a UTF-8 CSV file." }, 400);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const parsed = await parseUpload(file.name, bytes, parseColumnMap(String(form.get("columnMap") ?? "")));
  if (!parsed.ok) return json({ error: parsed.error, code: parsed.code, columns: parsed.columns, sample: parsed.sample, sheets: parsed.sheets, sheet: parsed.sheet, headerRow: parsed.headerRow, mode: parsed.mode, suggested: parsed.suggested }, parsed.code === "mapping" ? 200 : 400);
  if (parsed.kind !== "single") return json({ error: "This file is a bulk template. Preview it and save the selected rows." }, 400);
  const merged = applyUrl(parsed.estimate, form.has("costingUrl") ? String(form.get("costingUrl") ?? "") : null);
  if (merged.error) return json({ error: merged.error, code: "url" }, 400);
  const saved = await saveSingle(appDb(), userId, {
    fileName: file.name,
    mimeType: file.type || XLSX_MIME,
    bytes,
    estimate: withSheetFields(merged.estimate, form),
    negotiated: form.get("negotiated") === "true",
  });
  return stored(saved, 201);
}

async function readObject(request: Request, limit: number) {
  const body = await readBoundedJson(request, limit);
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new BodyError("Send a JSON object.");
  return body;
}

async function bulk(request: Request, userId: string) {
  if (!(await checkPermission(userId, "sheets:create", { resourceType: "workspace" }))) return json({ error: "You do not have permission to create a saved estimate." }, 403);
  if (!(await rateLimit(`estimate-upload:${userId}`, 20, 60))) return json({ error: "Too many uploads. Wait a minute." }, 429);
  const body = (await readObject(request, MAX_FILE)) as {
    importId?: string;
    negotiated?: boolean;
    rows?: { rowNumber: number; selected: boolean; fields: Record<string, string> }[];
  };
  if (typeof body.negotiated !== "boolean") return json({ error: "Specify whether the selected rows contain negotiated prices." }, 400);
  if (typeof body.importId !== "string" || !body.importId || !Array.isArray(body.rows)
    || !body.rows.every(row => row && Number.isInteger(row.rowNumber) && typeof row.selected === "boolean"
      && row.fields && typeof row.fields === "object" && !Array.isArray(row.fields)
      && Object.values(row.fields).every(value => typeof value === "string"))) return json({ error: "Choose the rows to save." }, 400);
  const saved = await saveBulk(appDb(), userId, body.importId, body.rows, body.negotiated);
  return json(saved);
}

async function estimateRoutes(request: Request, userId: string, path: string[]) {
  const id = decodeURIComponent(path[0] ?? "");
  const action = path[1] ?? "";
  const db = appDb();
  const url = new URL(request.url);
  if (!action && request.method === "GET") {
    if (!(await checkPermission(userId, "sheets:read", { resourceType: "estimate", resourceId: id }))) return json({ error: "That saved estimate is not available to you." }, 403);
    const version = numberOrUndefined(url.searchParams.get("v"));
    return stored(await openEstimate(db, userId, id, version));
  }
  if (!action && request.method === "PATCH") {
    if (!(await checkPermission(userId, "sheets:edit", { resourceType: "estimate", resourceId: id }))) return json({ error: "You can view this import, not change it." }, 403);
    const body = (await readObject(request, 64 * 1024)) as { customer?: unknown; businessUnit?: unknown; department?: unknown };
    return stored(await setEstimateTags(db, userId, id, body));
  }
  if (action === "download" && request.method === "GET") {
    if (!(await checkPermission(userId, "sheets:export", { resourceType: "estimate", resourceId: id }))) return json({ error: "You do not have permission to export this saved estimate." }, 403);
    const file = await downloadVersion(db, userId, id, numberOrUndefined(url.searchParams.get("v")));
    if (!file.ok) return stored(file);
    return new Response(Buffer.from(file.bytes), {
      headers: {
        "content-type": file.mimeType,
        "content-disposition": `attachment; filename="${file.fileName.replace(/["\r\n]/g, "")}"`,
        "x-content-sha256": file.sha256,
      },
    });
  }
  if (action === "audit" && request.method === "GET") {
    if (!(await checkPermission(userId, "sheets:read", { resourceType: "estimate", resourceId: id }))) return json({ error: "That saved estimate is not available to you." }, 403);
    return stored(await listEstimateAudit(db, userId, id));
  }
  if (action === "comments") {
    if (!(await checkPermission(userId, "sheets:read", { resourceType: "estimate", resourceId: id }))) return json({ error: "That saved estimate is not available to you." }, 403);
    if (request.method === "GET" && path.length === 2) return stored(await listComments(db, userId, id));
    if (request.method === "POST" && path.length === 2) return stored(await addComment(db, userId, id, (await readObject(request, 64 * 1024)) as { body?: unknown; version?: unknown }), 201);
    if (request.method === "DELETE" && path[2]) return stored(await deleteComment(db, userId, id, decodeURIComponent(path[2])));
  }
  if (action === "refresh" && request.method === "POST" && path.length === 3 && ["preview", "save"].includes(path[2])) {
    const target = { resourceType: "estimate" as const, resourceId: id };
    if (!(await checkPermission(userId, "sheets:read", target)) || !(await checkPermission(userId, "sheets:edit", target))) {
      return json({ error: "You do not have permission to refresh this estimate." }, 403);
    }
    const body = await readObject(request, 2048) as Record<string, unknown>;
    const version = body.expectedVersion;
    if (typeof version !== "number" || !Number.isSafeInteger(version) || version < 1) return json({ error: "Choose an estimate version." }, 400);
    const save = path[2] === "save";
    const { checkedAt, fingerprint } = body;
    if (save && (typeof checkedAt !== "string" || typeof fingerprint !== "string" || !/^[a-f0-9]{64}$/.test(fingerprint))) {
      return json({ error: "Review the price comparison before saving." }, 400);
    }
    if (!(await rateLimit(`estimate-refresh:${userId}:${path[2]}`, 20, 60 * 60))) return json({ error: "Too many pricing requests. Try again later." }, 429);
    return stored(await refreshEstimate(db, userId, id, version, save ? { checkedAt: String(checkedAt), fingerprint: String(fingerprint) } : undefined), save ? 201 : 200);
  }
  if (action === "compare" && request.method === "GET") {
    if (!(await checkPermission(userId, "sheets:read", { resourceType: "estimate", resourceId: id }))) return json({ error: "That saved estimate is not available to you." }, 403);
    return stored(await compareVersions(db, userId, id, Number(url.searchParams.get("a")), Number(url.searchParams.get("b"))));
  }
  if (action === "versions" && request.method === "POST") return postVersion(request, userId, id);
  if (action === "copy" && request.method === "POST") {
    if (!(await checkPermission(userId, "sheets:read", { resourceType: "estimate", resourceId: id }))) return json({ error: "That saved estimate is not available to you." }, 403);
    if (!(await checkPermission(userId, "sheets:create", { resourceType: "workspace" }))) return json({ error: "You do not have permission to create a saved estimate." }, 403);
    return stored(await copyScenario(db, userId, id, numberOrUndefined(url.searchParams.get("v"))), 201);
  }
  if (action === "archive" && request.method === "POST") {
    if (!(await checkPermission(userId, "sheets:edit", { resourceType: "estimate", resourceId: id }))) return json({ error: "Only the owner can change this estimate." }, 403);
    const elevated = await assignmentGrants(userId, "sheets:edit", { resourceType: "estimate", resourceId: id });
    return stored(await archiveEstimate(db, userId, id, elevated));
  }
  if (action === "restore" && request.method === "POST") {
    if (!(await checkPermission(userId, "sheets:delete", { resourceType: "estimate", resourceId: id }))) return json({ error: "Only the owner can restore this estimate." }, 403);
    return stored(await restoreEstimate(db, userId, id, true));
  }
  if (action === "delete" && request.method === "POST") {
    if (!(await checkPermission(userId, "sheets:delete", { resourceType: "estimate", resourceId: id }))) return json({ error: "Only the owner can delete this estimate." }, 403);
    return stored(await softDelete(db, userId, id, true));
  }
  if (action === "transfer" && request.method === "POST") {
    if (!(await checkPermission(userId, "sheets:delete", { resourceType: "estimate", resourceId: id }))) return json({ error: "Only the owner can transfer this estimate." }, 403);
    const body = (await readObject(request, 64 * 1024)) as { username?: string };
    // Only people in this organization can own its estimates.
    const next = await memberByUsername(orgId(), body.username ?? "");
    if (!next) return json({ error: "No one in this organization uses that username." }, 404);
    return stored(await transferOwnership(db, userId, id, next.id, true));
  }
  if (action === "url" && (request.method === "POST" || request.method === "DELETE")) {
    if (!(await checkPermission(userId, "sheets:edit", { resourceType: "estimate", resourceId: id }))) return json({ error: "You can view this estimate, not edit it." }, 403);
    const body = request.method === "DELETE" ? { version: Number(url.searchParams.get("v")), url: "" } : ((await readObject(request, 64 * 1024)) as { version?: number; url?: string });
    return stored(await setCostingUrl(db, userId, id, Number(body.version), body.url ?? ""));
  }
  if (action === "grants" && request.method === "GET") {
    const manager = await checkPermission(userId, "sheets:share", { resourceType: "estimate", resourceId: id });
    if (!manager) return json({ error: "Only the owner can review access." }, 403);
    return stored(await listGrants(db, userId, id, true));
  }
  if (action === "grants" && request.method === "POST" && path.length === 2) return postGrant(request, userId, id);
  if (action === "grants" && path[2] && request.method === "PATCH") return patchGrant(request, userId, id, decodeURIComponent(path[2]));
  if (action === "grants" && path[2] && request.method === "DELETE") {
    const manager = await checkPermission(userId, "sheets:share", { resourceType: "estimate", resourceId: id });
    if (!manager) return json({ error: "Only the owner can revoke access." }, 403);
    return stored(await revokeGrant(db, userId, id, decodeURIComponent(path[2]), true));
  }
  return json({ error: "That estimates action does not exist." }, 404);
}

async function postVersion(request: Request, userId: string, id: string) {
  if (!(await checkPermission(userId, "sheets:edit", { resourceType: "estimate", resourceId: id }))) return json({ error: "You can view this estimate, not edit it." }, 403);
  if (!(await rateLimit(`estimate-upload:${userId}`, 20, 60))) return json({ error: "Too many uploads. Wait a minute." }, 429);
  const form = await uploadForm(request);
  const file = form.get("file");
  if (!(file instanceof File)) return json({ error: "Choose the revised .xlsx workbook." }, 400);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const parsed = await parseUpload(file.name, bytes, parseColumnMap(String(form.get("columnMap") ?? "")));
  if (!parsed.ok) return json({ error: parsed.error, code: parsed.code, columns: parsed.columns, sample: parsed.sample, sheets: parsed.sheets, sheet: parsed.sheet, headerRow: parsed.headerRow, mode: parsed.mode, suggested: parsed.suggested }, parsed.code === "mapping" ? 200 : 400);
  if (parsed.kind !== "single") return json({ error: "A new version has to be one Azure export." }, 400);
  const merged = applyUrl(parsed.estimate, form.has("costingUrl") ? String(form.get("costingUrl") ?? "") : null);
  if (merged.error) return json({ error: merged.error, code: "url" }, 400);
  return stored(
    await addVersion(appDb(), userId, id, {
      expectedVersion: Number(form.get("expectedVersion")),
      estimate: merged.estimate,
      bytes,
      fileName: file.name,
      mimeType: file.type || XLSX_MIME,
      changeNote: String(form.get("changeNote") ?? ""),
      saveAsCopy: form.get("saveAsCopy") === "true",
      negotiated: form.get("negotiated") === "true",
    }),
  );
}

function validateGrantFlags(grant: { canAccessUrl?: unknown; canDownloadFile?: unknown; canViewNegotiated?: unknown }) {
  if ([grant.canAccessUrl, grant.canDownloadFile, grant.canViewNegotiated].some(value => value !== undefined && typeof value !== "boolean")) {
    throw new BodyError("Choose whether to grant access to links, files and negotiated prices.");
  }
}

async function postGrant(request: Request, userId: string, id: string) {
  const body = (await readObject(request, 64 * 1024)) as {
    granteeType?: "user" | "team";
    username?: string;
    granteeId?: string;
    role?: "viewer" | "editor";
    scope?: "version" | "entire";
    pinnedVersion?: number | null;
    canAccessUrl?: boolean;
    canDownloadFile?: boolean;
    canViewNegotiated?: boolean;
    expiresAt?: string | null;
  };
  validateGrantFlags(body);
  let granteeId = body.granteeId ?? "";
  if (body.granteeType !== "team") {
    const person = await memberByUsername(orgId(), body.username ?? "");
    if (!person) return json({ error: "No one in this organization uses that username." }, 404);
    granteeId = person.id;
  }
  if (!granteeId) return json({ error: "Choose a person or a team." }, 400);
  if (!(await checkPermission(userId, "sheets:share", { resourceType: "estimate", resourceId: id }))) return json({ error: "Only the owner can share this estimate." }, 403);
  return stored(
    await grantAccess(appDb(), userId, id, {
      granteeType: body.granteeType === "team" ? "team" : "user",
      granteeId,
      role: body.role === "editor" ? "editor" : "viewer",
      scope: body.scope,
      pinnedVersion: body.pinnedVersion,
      canAccessUrl: Boolean(body.canAccessUrl),
      canDownloadFile: Boolean(body.canDownloadFile),
      canViewNegotiated: Boolean(body.canViewNegotiated),
      expiresAt: body.expiresAt,
    }, true),
    201,
  );
}

async function patchGrant(request: Request, userId: string, id: string, grantId: string) {
  if (!(await checkPermission(userId, "sheets:share", { resourceType: "estimate", resourceId: id }))) return json({ error: "Only the owner can change access." }, 403);
  const body = (await readObject(request, 64 * 1024)) as { canAccessUrl?: boolean; canDownloadFile?: boolean; canViewNegotiated?: boolean; expiresAt?: string | null };
  validateGrantFlags(body);
  return stored(await updateGrant(appDb(), userId, id, grantId, body, true));
}

function withSheetFields(estimate: ParsedEstimate, form: FormData): ParsedEstimate {
  const name = String(form.get("name") ?? "").trim().slice(0, 180);
  const environment = String(form.get("environment") ?? "").trim().slice(0, 120);
  const notes = String(form.get("notes") ?? "").trim().slice(0, 500);
  const tag = (key: string) => String(form.get(key) ?? "").trim().slice(0, key === "customer" ? 140 : 80);
  return {
    ...estimate,
    name: name || estimate.name,
    customer: tag("customer") || estimate.customer,
    businessUnit: tag("businessUnit"),
    department: tag("department"),
    project: estimate.project || environment,
    assumptions: {
      ...estimate.assumptions,
      ...(environment ? { environment } : {}),
      ...(notes ? { notes } : {}),
    },
  };
}

function applyUrl(estimate: ParsedEstimate, raw: string | null): { estimate: ParsedEstimate; error?: string } {
  if (raw == null) return { estimate };
  const check = validateCostingUrl(raw);
  if (!check.ok) return { estimate, error: check.error };
  return { estimate: { ...estimate, costingUrl: check.blank ? null : check.url, urlError: null } };
}

function numberOrUndefined(value: string | null): number | undefined {
  if (!value) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function stored(result: { ok: boolean; code?: string; error?: string }, status = 200) {
  if (result.ok) return json(result, status);
  const code = result.code === "denied" ? 403 : result.code === "missing" ? 404 : result.code === "conflict" ? 409 : 400;
  return json(result, code);
}

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "cache-control": "private, no-store" } });
}
