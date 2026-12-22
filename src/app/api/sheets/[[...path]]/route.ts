import { quoteDrafts, unitsPerUsd } from "@/lib/azure/resolve";
import { rateLimit, type SessionUser } from "@/lib/auth";
import { sheetEmail } from "@/lib/sheet-email";
import { checkSheetNumbers } from "@/lib/pricing/line-input";
import { sheetToCsv } from "@/lib/export-bom";
import {
  checkSheetPrices,
  cloneSheet,
  createShareLink,
  createSheet,
  deleteSheet,
  getSheet,
  listLinks,
  listShares,
  listSheets,
  revokeLink,
  sanitizeDocument,
  saveSheet,
  shareSheet,
  tagTemplateQuote,
  unshareSheet,
} from "@/lib/sheets";
import { templateDrafts } from "@/lib/templates";
import { checkPermission } from "@/lib/rbac";
import { getCustomer } from "@/lib/customers";
import { CURRENCIES, ENVIRONMENT_LABEL, blankDocument, type CurrencyCode } from "@/lib/pricing/types";
import { currencyOf, stringValue, readBody, json, csvResponse } from "@/app/api/_shared/http";
import { organizationRoute } from "@/app/api/_shared/request";
import { guardRetail } from "@/app/api/_shared/retail";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const dispatch = organizationRoute("sheets", sheetsRoute);
export { dispatch as GET, dispatch as POST, dispatch as PATCH, dispatch as DELETE };

async function sheetsRoute(request: Request, user: SessionUser, slug: string) {
  if (slug === "sheets" && request.method === "GET") {
    const customerId = new URL(request.url).searchParams.get("customerId");
    if (!customerId) return json({ sheets: await listSheets(user.id) });
    const customer = await getCustomer(customerId);
    if (!customer || customer.status !== "active") return json({ error: "Customer unavailable." }, 404);
    return json({ sheets: await listSheets(user.id, customer) });
  }
  if (slug === "sheets" && request.method === "POST") {
    if (!(await checkPermission(user.id, "sheets:create", { resourceType: "workspace" }))) return json({ error: "You do not have permission to create a what-if sheet." }, 403);
    return create(request, user);
  }
  if (slug === "sheets/template" && request.method === "POST") {
    if (!(await checkPermission(user.id, "sheets:create", { resourceType: "workspace" }))) return json({ error: "You do not have permission to create a what-if sheet." }, 403);
    await guardRetail(user.id, "quote");
    return fromTemplate(request, user);
  }
  if (slug === "sheets/import" && request.method === "POST") {
    if (!(await checkPermission(user.id, "sheets:create", { resourceType: "workspace" }))) return json({ error: "You do not have permission to create a what-if sheet." }, 403);
    return importSheet(request, user);
  }
  const sheetMatch = slug.match(/^sheets\/([^/]+)$/);
  if (sheetMatch && request.method === "GET") return oneSheet(sheetMatch[1], user);
  if (sheetMatch && request.method === "PATCH") return updateSheet(request, sheetMatch[1], user);
  if (sheetMatch && request.method === "DELETE") return removeSheet(sheetMatch[1], user);
  const priceCheck = slug.match(/^sheets\/([^/]+)\/price-check$/);
  if (priceCheck && request.method === "POST") {
    if (!(await checkPermission(user.id, "sheets:edit", { resourceType: "sheet", resourceId: priceCheck[1] }))) return json({ error: "Edit access is required to refresh pricing." }, 403);
    if (!(await rateLimit(`price-check:${user.id}`, 20, 60 * 60))) return json({ error: "Prices were checked many times in the last hour. Try again later." }, 429);
    const result = await checkSheetPrices(priceCheck[1], user.id);
    return result ? json(result) : json({ error: "That what-if sheet is not available to you." }, 404);
  }
  const clone = slug.match(/^sheets\/([^/]+)\/clone$/);
  if (clone && request.method === "POST") return cloneOne(request, clone[1], user);
  const shares = slug.match(/^sheets\/([^/]+)\/shares$/);
  if (shares && request.method === "GET") return json({ shares: await listShares(shares[1], user.id) });
  if (shares && request.method === "POST") return addShare(request, shares[1], user);
  const unshare = slug.match(/^sheets\/([^/]+)\/shares\/([^/]+)$/);
  if (unshare && request.method === "DELETE") {
    await unshareSheet(unshare[1], user.id, decodeURIComponent(unshare[2]));
    return json({ ok: true });
  }
  const links = slug.match(/^sheets\/([^/]+)\/links$/);
  if (links && request.method === "GET") return json({ links: await listLinks(links[1], user.id) });
  if (links && request.method === "POST") {
    const created = await createShareLink(links[1], user.id);
    if (!created) return json({ error: "Only the owner can create a link." }, 403);
    return json({ token: created.token, expiresAt: created.expiresAt, path: `/shared/${created.token}` });
  }
  const revoke = slug.match(/^sheets\/([^/]+)\/links\/([^/]+)$/);
  if (revoke && request.method === "DELETE") {
    await revokeLink(revoke[1], user.id, decodeURIComponent(revoke[2]));
    return json({ ok: true });
  }
  const mail = slug.match(/^sheets\/([^/]+)\/email(\/send)?$/);
  if (mail && request.method === "POST") return sheetEmail(request, mail[1], user.id, Boolean(mail[2]));
  const csv = slug.match(/^sheets\/([^/]+)\/csv$/);
  if (csv && request.method === "GET") return sheetCsv(csv[1], user);
  return json({ error: "Not found." }, 404);
}

async function create(request: Request, user: SessionUser) {
  const body = await readBody(request);
  checkSheetNumbers((body as { document?: unknown }).document ?? body);
  const document = sanitizeDocument((body as { document?: unknown }).document ?? blankDocument({ name: stringValue(body, "name") || "Untitled what-if sheet" }));
  return json({ sheet: await createSheet(user, document) });
}

async function fromTemplate(request: Request, user: SessionUser) {
  const body = await readBody(request);
  // Opened for a customer: the sheet links to them and prices in their currency and region.
  const clientId = stringValue(body, "clientId");
  const customer = /^cus_[a-f0-9]{24}$/.test(clientId) ? await getCustomer(clientId) : null;
  const region = stringValue(body, "region") || customer?.region || "";
  const template = templateDrafts(stringValue(body, "templateId"), region);
  if (!template) return json({ error: "Unknown template." }, 404);
  const currency = customer ? customer.currency : currencyOf(body);
  const quoted = await quoteDrafts(template.drafts, currency);
  const tagged = tagTemplateQuote(template, quoted.lines, (body as { architectureTags?: unknown }).architectureTags);
  const fx = await unitsPerUsd(currency);
  const document = sanitizeDocument({
    ...blankDocument({
      name: template.info.name,
      currency,
      defaultRegion: region || template.info.region,
      projectName: ENVIRONMENT_LABEL[tagged.items[0]?.environment ?? "production"],
    }),
    ...(customer ? { clientId: customer.id } : {}),
    ...tagged,
    unitsPerUsd: fx.unitsPerUsd,
    fxSource: fx.source,
  });
  const sheet = await createSheet(user, document);
  return json({ sheet, warnings: quoted.warnings });
}

async function importSheet(request: Request, user: SessionUser) {
  const body = await readBody(request);
  checkSheetNumbers((body as { document?: unknown }).document ?? body);
  const document = sanitizeDocument((body as { document?: unknown }).document ?? body);
  document.name = document.name || "Imported what-if sheet";
  return json({ sheet: await createSheet(user, document) });
}

async function oneSheet(id: string, user: SessionUser) {
  const sheet = await getSheet(id, user.id);
  if (!sheet) return json({ error: "That what-if sheet is not available to you." }, 404);
  return json({ sheet });
}

async function updateSheet(request: Request, id: string, user: SessionUser) {
  if (!(await checkPermission(user.id, "sheets:edit", { resourceType: "sheet", resourceId: id }))) return json({ error: "You can view this sheet, not edit it." }, 403);
  const body = await readBody(request);
  const { document, expectedRevision } = body as { document?: unknown; expectedRevision?: unknown };
  if (expectedRevision !== undefined && typeof expectedRevision !== "string") return json({ error: "Invalid sheet revision." }, 400);
  const sheet = await saveSheet(id, user.id, document ?? body, expectedRevision);
  if (!sheet) return json({ error: "You can view this sheet, not edit it." }, 403);
  return json({ sheet });
}

async function removeSheet(id: string, user: SessionUser) {
  const removed = await deleteSheet(id, user.id);
  if (!removed) return json({ error: "Only the owner can delete this sheet." }, 403);
  return json({ ok: true });
}

async function cloneOne(request: Request, id: string, user: SessionUser) {
  if (!(await checkPermission(user.id, "sheets:create", { resourceType: "workspace" }))) return json({ error: "You do not have permission to create a what-if sheet." }, 403);
  const body = await readBody(request);
  const model = stringValue(body, "model");
  const currency = stringValue(body, "currency");
  const result = await cloneSheet(id, user, {
    name: stringValue(body, "name"),
    model: model === "payg" || model === "ri-1m" || model === "ri-1" || model === "ri-3" || model === "sp-1" || model === "sp-3" || model === "spot" || model === "low" ? model : undefined,
    riBilling: stringValue(body, "riBilling") === "upfront" ? "upfront" : "monthly",
    region: stringValue(body, "region") || undefined,
    currency: CURRENCIES.includes(currency as CurrencyCode) ? (currency as CurrencyCode) : undefined,
  });
  if (!result) return json({ error: "That what-if sheet is not available to you." }, 404);
  return json(result);
}

async function addShare(request: Request, id: string, user: SessionUser) {
  const body = await readBody(request);
  const permission = stringValue(body, "permission") === "edit" ? "edit" : "view";
  const result = await shareSheet(id, user.id, stringValue(body, "username"), permission);
  if (!result.ok) return json({ error: result.error }, 400);
  return json({ ok: true, shares: await listShares(id, user.id) });
}

async function sheetCsv(id: string, user: SessionUser) {
  const sheet = await getSheet(id, user.id);
  if (!sheet) return json({ error: "That what-if sheet is not available to you." }, 404);
  if (!(await checkPermission(user.id, "sheets:export", { resourceType: "sheet", resourceId: id }))) {
    return json({ error: "You do not have permission to export this what-if sheet." }, 403);
  }
  return csvResponse(sheet.document.name, sheetToCsv(sheet.document));
}
