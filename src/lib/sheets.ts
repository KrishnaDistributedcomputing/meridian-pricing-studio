import "server-only";

import { randomBytes, randomUUID } from "node:crypto";
import { logicalQuantity } from "./pricing/workload";
import { priceChanges, type PricePreview } from "./price-watch";
import { withLivePrices } from "./azure/client";
import { sql } from "./db";
import { designFor } from "./architecture/catalog";
import { quoteDrafts, type WorkDraft } from "./azure/resolve";
import { costLine, costSheet, isFabricAssumption, pickBook, sheetWithModel, wantsHybridBenefit } from "./pricing/engine";
import {
  CURRENCIES,
  blankDocument,
  type BomLine,
  type CurrencyCode,
  type EstimateDocument,
  type PricingModel,
  type RiBilling,
  type SupportPlan,
} from "./pricing/types";
import type { SessionUser } from "./auth";
import { checkPermission, sheetRbacPredicates } from "./rbac";
import { orgAdminSql, orgMemberSql } from "./orgs";
import { orgId } from "./tenant";
import { sanitizeEnvironment, sanitizePlan } from "./finops/plan";
import { describeCurrentLine } from "./describe";
import { checkSheetNumbers } from "./pricing/line-input";
import { withCustomerTerms } from "./customers";

export type SheetAccess = "owner" | "edit" | "view";

export type SheetRecord = {
  id: string;
  name: string;
  permission: SheetAccess;
  owner: string;
  createdAt: string;
  updatedAt: string;
  revision: string;
  document: EstimateDocument;
};

const MODELS = new Set<PricingModel>(["payg", "ri-1m", "ri-1", "ri-3", "sp-1", "sp-3", "spot", "low"]);
const SUPPORT = new Set<SupportPlan>(["basic", "developer", "standard", "professional-direct"]);

/** Attach only attribution to the server quote. Sample budgets never enter the sheet. */
export function tagTemplateQuote(
  template: { info: { id: string }; drafts: WorkDraft[] },
  lines: BomLine[],
  overrides?: unknown,
): Pick<EstimateDocument, "architectureId" | "items"> {
  const architectureId = template.info.id;
  const design = designFor(architectureId);
  if (!design) return { items: lines };
  const tags = overrides && typeof overrides === "object" ? overrides as Record<string, unknown> : {};
  const owner = clip(tags.owner, 120) || design.owner;
  const costCenter = clip(tags.costCenter, 80) || `AZ-${architectureId.toUpperCase()}`;
  const environment = sanitizeEnvironment(tags.environment) ?? design.environment;
  // quoteDrafts preserves the input order, including a placeholder for every unpriced draft.
  const items = lines.map((line, index) => ({
    ...line, owner, costCenter, environment,
    architectureRole: clip(template.drafts[index]?.role, 180),
  }));
  return { architectureId, items };
}

export function sanitizeDocument(input: unknown, fallback?: EstimateDocument): EstimateDocument {
  const source = input && typeof input === "object" ? (input as Partial<EstimateDocument>) : {};
  const base = fallback ?? blankDocument();
  const currency = CURRENCIES.includes(source.currency as CurrencyCode) ? (source.currency as CurrencyCode) : base.currency;
  const items = Array.isArray(source.items) ? source.items.slice(0, 8000).map((item) => sanitizeLine(item, currency)).filter((item): item is BomLine => item != null) : base.items;
  const support = SUPPORT.has(source.supportPlan as SupportPlan) ? (source.supportPlan as SupportPlan) : base.supportPlan;
  const architectureId = clip(source.architectureId ?? base.architectureId, 80);
  return {
    version: 1,
    name: clip(source.name, 140) || base.name,
    ...(architectureId && designFor(architectureId) ? { architectureId } : {}),
    ...(typeof source.clientId === "string" && /^cus_[a-f0-9]{24}$/.test(source.clientId) ? { clientId: source.clientId } : {}),
    clientName: clip(source.clientName, 140),
    projectName: clip(source.projectName, 140),
    ...(clip(source.businessUnit, 80) ? { businessUnit: clip(source.businessUnit, 80) } : {}),
    ...(clip(source.department, 80) ? { department: clip(source.department, 80) } : {}),
    notes: clip(source.notes, 4000),
    currency,
    defaultRegion: region(source.defaultRegion, base.defaultRegion),
    eaDiscountPct: clamp(source.eaDiscountPct, 0, 50),
    devTest: Boolean(source.devTest),
    hybridBenefit: Boolean(source.hybridBenefit),
    supportPlan: support,
    unitsPerUsd: Number.isFinite(source.unitsPerUsd) && (source.unitsPerUsd as number) > 0 ? (source.unitsPerUsd as number) : base.unitsPerUsd,
    fxSource: source.fxSource === "live" || source.fxSource === "unavailable" ? source.fxSource : base.fxSource,
    items,
    ...(source.finops ? { finops: sanitizePlan(source.finops) } : base.finops ? { finops: base.finops } : {}),
  };
}

export type SheetSummary = Omit<SheetRecord, "document" | "revision"> & {
  items: number;
  unpricedCount: number;
  monthly: number;
  annual: number;
  upfront: number;
  tco3y: number;
  currency: string;
  region: string;
  teamNames: string[];
  clientId: string | null;
  clientName: string;
  projectName: string;
  businessUnit: string;
  department: string;
  devTest: boolean;
  tags: string[];
};

const SHEET_PERMISSION = `
  case
    when s.owner_id = $UID then 'owner'
    when sh.permission = 'edit' or exists (
      select 1 from team_sheets ts
      join team_members tm on tm.team_id = ts.team_id
      where ts.sheet_id = s.id and tm.user_id = $UID and tm.role in ('owner', 'editor')
    ) then 'edit'
    when sh.permission = 'view' or exists (
      select 1 from team_sheets ts
      join team_members tm on tm.team_id = ts.team_id
      where ts.sheet_id = s.id and tm.user_id = $UID and tm.role = 'viewer'
    ) then 'view'
    else null
  end
`;

async function sheetAccess(userParam: string, orgParam: string): Promise<{ permission: string; extra: string }> {
  const rbac = await sheetRbacPredicates(userParam, orgParam);
  // Organization owners and admins can open every sheet in their organization.
  const admin = orgAdminSql(userParam, orgParam);
  const edit = rbac?.edit ?? "false";
  const read = rbac?.read ?? "false";
  return {
    permission: `coalesce((${SHEET_PERMISSION.replaceAll("$UID", userParam)}), case when ${admin} or ${edit} then 'edit' when ${read} then 'view' else null end)`,
    extra: `${admin} or ${read} or ${edit}`,
  };
}

export async function listSheets(userId: string, customer?: { id: string; name: string }): Promise<SheetSummary[]> {
  const access = await sheetAccess("$1", "$2");
  const rows = await sql<{ id: string; name: string; document: string; created_at: string; updated_at: string; owner: string; permission: SheetAccess }>(
    `select s.id, s.name, s.document, s.created_at, s.updated_at, u.username as owner,
            ${access.permission} as permission
     from sheets s
     join users u on u.id = s.owner_id
     left join sheet_shares sh on sh.sheet_id = s.id and sh.user_id = $1
     where s.org_id = $2 and (s.owner_id = $1 or sh.user_id = $1 or exists (
       select 1 from team_sheets ts
       join team_members tm on tm.team_id = ts.team_id
       where ts.sheet_id = s.id and tm.user_id = $1
     ) or ${access.extra})
     ${customer ? `and (
       s.document::jsonb->>'clientId' = $3 or
       (nullif(s.document::jsonb->>'clientId', '') is null and lower(trim(s.document::jsonb->>'clientName')) = lower(trim($4)))
     )` : ""}
     order by s.updated_at desc
     limit 200`,
    customer ? [userId, orgId(), customer.id, customer.name] : [userId, orgId()],
  );
  const ids = rows.map((row) => row.id);
  const teamRows = ids.length
    ? await sql<{ sheet_id: string; name: string }>(
        `select ts.sheet_id, t.name
         from team_sheets ts
         join teams t on t.id = ts.team_id
         where ts.sheet_id in (${ids.map((_, index) => `$${index + 1}`).join(", ")})
         order by t.name`,
        ids,
      )
    : [];
  const visible = rows.filter((row) => row.permission);
  const teamsBySheet = new Map<string, string[]>();
  for (const team of teamRows) {
    const names = teamsBySheet.get(team.sheet_id) ?? [];
    names.push(team.name);
    teamsBySheet.set(team.sheet_id, names);
  }
  return visible.map((row) => {
    const document = parseDocument(row.document);
    const cost = costSheet(document);
    return {
      id: row.id,
      name: row.name,
      permission: row.permission,
      owner: row.owner,
      createdAt: new Date(row.created_at).toISOString(),
      updatedAt: new Date(row.updated_at).toISOString(),
      items: document.items.length,
      unpricedCount: cost.unpricedCount,
      monthly: cost.monthly,
      annual: cost.annual,
      upfront: cost.upfront,
      tco3y: cost.tco3y,
      currency: document.currency,
      region: document.defaultRegion,
      teamNames: teamsBySheet.get(row.id) ?? [],
      clientId: document.clientId ?? null,
      clientName: document.clientName,
      projectName: document.projectName,
      businessUnit: document.businessUnit ?? "",
      department: document.department ?? "",
      devTest: document.devTest,
      tags: sheetTags(document),
    };
  });
}

export async function getSheet(id: string, userId: string): Promise<SheetRecord | null> {
  const access = await sheetAccess("$2", "$3");
  const rows = await sql<{ id: string; name: string; document: string; created_at: string; updated_at: string; revision: string; owner: string; permission: SheetAccess }>(
    `select s.id, s.name, s.document, s.created_at, s.updated_at, extract(epoch from s.updated_at)::text as revision, u.username as owner,
            ${access.permission} as permission
     from sheets s
     join users u on u.id = s.owner_id
     left join sheet_shares sh on sh.sheet_id = s.id and sh.user_id = $2
     where s.id = $1 and s.org_id = $3 and (
       s.owner_id = $2 or sh.user_id = $2 or exists (
         select 1 from team_sheets ts
         join team_members tm on tm.team_id = ts.team_id
         where ts.sheet_id = s.id and tm.user_id = $2
       ) or ${access.extra}
     )`,
    [id, userId, orgId()],
  );
  const row = rows[0];
  if (!row || !row.permission) return null;
  return {
    id: row.id,
    name: row.name,
    permission: row.permission,
    owner: row.owner,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
    revision: row.revision,
    document: parseDocument(row.document),
  };
}

export async function createSheet(user: SessionUser, document: EstimateDocument): Promise<SheetRecord> {
  checkSheetNumbers(document);
  const clean = await withCustomerTerms(sanitizeDocument(document));
  const id = randomUUID();
  await sql("insert into sheets (id, owner_id, name, document, org_id) values ($1, $2, $3, $4, $5)", [id, user.id, clean.name, JSON.stringify(clean), orgId()]);
  return (await getSheet(id, user.id)) as SheetRecord;
}

export async function saveSheet(id: string, userId: string, input: unknown, expectedRevision?: string): Promise<SheetRecord | null> {
  const current = await getSheet(id, userId);
  if (!current || current.permission === "view") return null;
  checkSheetNumbers(input);
  const document = await withCustomerTerms(sanitizeDocument(input, current.document));
  // The private register belongs to the changes API. Preserve the latest row's copy even on a delayed autosave.
  // Compare in Postgres, keeping full timestamp precision even for two writes in one millisecond.
  const [saved] = await sql<{ updated_at: string; revision: string }>(
    `update sheets set name = $1, updated_at = now(),
       document = case when document::jsonb ? 'projectChanges'
         then jsonb_set($2::text::jsonb, '{projectChanges}', document::jsonb -> 'projectChanges')::text
         else $2::text end
     where id = $3 and org_id = $4
       and ($5::text is null or extract(epoch from updated_at)::text = $5)
     returning updated_at, extract(epoch from updated_at)::text as revision`,
    [document.name, JSON.stringify(document), id, orgId(), expectedRevision ?? null],
  );
  if (!saved) throw Object.assign(new Error("The sheet changed since you opened it. Reload the sheet and review the latest costs before saving."), { status: 409 });
  return { ...current, name: document.name, document, updatedAt: new Date(saved.updated_at).toISOString(), revision: saved.revision };
}

export async function deleteSheet(id: string, userId: string): Promise<boolean> {
  const rows = await sql("delete from sheets where id = $1 and owner_id = $2 and org_id = $3 returning id", [id, userId, orgId()]);
  if (rows.length > 0) return true;
  if (!(await checkPermission(userId, "sheets:delete", { resourceType: "sheet", resourceId: id }))) return false;
  const elevated = await sql("delete from sheets where id = $1 and org_id = $2 returning id", [id, orgId()]);
  return elevated.length > 0;
}

export async function cloneSheet(
  id: string,
  user: SessionUser,
  changes: { name?: string; model?: PricingModel; riBilling?: RiBilling; region?: string; currency?: CurrencyCode },
): Promise<{ sheet: SheetRecord; warnings: string[] } | null> {
  const current = await getSheet(id, user.id);
  if (!current) return null;
  let document = sanitizeDocument(current.document);
  const warnings: string[] = [];
  if (changes.model) document = sheetWithModel(document, changes.model, changes.riBilling ?? "monthly");
  if (changes.currency) document = { ...document, currency: changes.currency };
  if (changes.region || changes.currency) {
    const repriced = await reprice(document, changes.region, true);
    document = repriced.document;
    warnings.push(...repriced.warnings);
  }
  document.name = clip(changes.name, 140) || `${document.name} copy`;
  const sheet = await createSheet(user, document);
  return { sheet, warnings };
}

// Some snapshots contain just an amount. Avoid asking a resolver to use
// its new-resource defaults (for example a D4s VM) for an unknown SKU.
function hasPricingInputs({ kind, draft }: BomLine): boolean {
  switch (kind) {
    case "vm":
    case "redis":
    case "cassandra": return Boolean(draft.sku);
    case "aks": return Boolean(draft.sku && draft.nodes != null);
    case "disk": return Boolean(draft.series && draft.size);
    case "storage": return Boolean(draft.access && draft.redundancy && draft.gb != null);
    case "bandwidth": return (draft.gb ?? draft.usage) != null;
    default: return Boolean(draft.meterId || (draft.serviceName && (draft.meterName || draft.meterIncludes || draft.skuEquals || draft.sku || draft.skuIncludes)));
  }
}

function selectedRate(line: BomLine, saved: EstimateDocument) {
  const prices = line.kind === "aks" ? line.components.find(part => part.followParent)?.prices ?? line.prices : line.prices;
  const book = pickBook(prices, wantsHybridBenefit(saved.hybridBenefit, line.hybridBenefit), saved.devTest, line.model);
  return book === prices.ahb ? "Hybrid Benefit" : book === prices.devtest ? "Dev/Test" : "standard";
}

/** A preview is read-only. For incomplete quotes, retain the entire saved line and explain why. */
export async function checkSheetPrices(id: string, userId: string): Promise<PricePreview | null> {
  const current = await getSheet(id, userId);
  if (!current || current.permission === "view") return null;
  const saved = current.document;
  const fresh = await withLivePrices(() => reprice(saved));
  const kept: Record<number, string> = {};
  const items = saved.items.map((line, index) => {
    const next = fresh.document.items[index];
    if (isFabricAssumption(line)) kept[index] = "Fixed Fabric budget assumption";
    else if (!hasPricingInputs(line)) kept[index] = "Missing Azure configuration";
    else if (!next || next.priceSource === "unpriced") kept[index] = "No matching Azure rate";
    else if (next.priceSource !== "live") kept[index] = "Live rate unavailable";
    else if (next.pricedCurrency !== saved.currency || next.model !== line.model || next.kind !== line.kind ||
      (line.sku && next.sku !== line.sku) || next.components.length < line.components.length) kept[index] = "Configuration differs";
    else {
      // Resolvers may set their own defaults. Keep the sheet's billing and licence choices.
      const candidate = {
        ...line, prices: next.prices, pricedCurrency: next.pricedCurrency,
        pricedAt: next.pricedAt, priceSource: next.priceSource, spec: next.spec,
        components: next.components, draft: next.draft, sku: next.sku,
        quantity: line.kind === "redis" || line.kind === "cassandra" ? next.quantity : line.quantity,
      };
      const previousRate = selectedRate(line, saved);
      if (previousRate !== "standard" && previousRate !== selectedRate(candidate, saved)) {
        kept[index] = `${previousRate} rate unavailable`;
      } else if (costLine(candidate, saved).unpriced) {
        kept[index] = "Incomplete price for this configuration";
      } else return candidate;
    }
    return line;
  });
  const warnings = new Set(fresh.warnings);
  const document = { ...fresh.document, items };
  if (document.fxSource === "unavailable" || Object.keys(kept).length === items.length) {
    if (document.fxSource === "unavailable" && saved.supportPlan !== "basic") warnings.add("The exchange rate is unavailable. Support keeps the saved rate.");
    document.unitsPerUsd = saved.unitsPerUsd;
    document.fxSource = saved.fxSource;
  }
  return {
    revision: current.revision, checkedAt: new Date().toISOString(), document,
    changes: priceChanges(saved, items), kept, warnings: [...warnings],
  };
}

async function reprice(document: EstimateDocument, region?: string, cloning = false): Promise<{ document: EstimateDocument; warnings: string[] }> {
  // A Fabric licence or third-party budget has no Azure meter or region.
  const drafts: WorkDraft[] = document.items.filter(line => !isFabricAssumption(line)).map((line) => ({
    ...line.draft,
    kind: typeof line.draft.kind === "string" ? line.draft.kind : line.kind,
    role: line.role,
    group: line.group,
    notes: line.notes,
    region: line.region === "global" ? "Global" : line.draft.lockRegion === true ? line.region : region || line.region,
    model: line.model,
    riBilling: line.riBilling,
    quantity: line.kind === "disk" ? line.draft.quantity ?? line.quantity : logicalQuantity(line),
    hoursPerMonth: line.hoursPerMonth,
    hybridBenefit: line.hybridBenefit,
  }));
  const quoted = await quoteDrafts(drafts, document.currency);
  let cursor = 0;
  const items = document.items.map((saved): BomLine => {
    if (isFabricAssumption(saved)) {
      if (saved.pricedCurrency === document.currency) return saved;
      // Always start with the original USD amount, including on a copy of a copy.
      const usdRate = saved.draft.usdRate;
      if (quoted.fxSource === "unavailable" || !Number.isFinite(quoted.unitsPerUsd) || quoted.unitsPerUsd <= 0 ||
          typeof usdRate !== "number" || !Number.isFinite(usdRate) || usdRate < 0) {
        throw Object.assign(new Error("Cannot convert the Fabric budget assumptions. Retry or keep the original currency."), { status: 409 });
      }
      return {
        ...saved, pricedCurrency: document.currency,
        prices: { standard: { unit: "month", payg: usdRate * quoted.unitsPerUsd } },
      };
    }
    const line = quoted.lines[cursor++];
    if (!line || (cloning && (!hasPricingInputs(saved) || line.pricedCurrency !== document.currency ||
        line.priceSource === "unpriced" || line.components.length < saved.components.length))) {
      // Keep the configuration editable without carrying rates into a different
      // currency or letting the resolver substitute a default SKU for a snapshot.
      const target = String(drafts[cursor - 1].region).toLowerCase();
      if (cloning) quoted.warnings.push(saved.role + " could not be priced in the copied sheet.");
      return {
        ...saved, region: target, draft: { ...saved.draft, region: target },
        pricedCurrency: document.currency, pricedAt: null, priceSource: "unpriced",
        prices: { standard: { unit: saved.prices.standard.unit } },
        components: saved.components.map(part => ({ ...part, prices: { standard: { unit: part.prices.standard.unit } } })),
      };
    }
    return {
      ...line, ...finopsTags(saved), id: saved.id, hybridBenefit: saved.hybridBenefit,
      // The Blob resolver prices one capacity block. A sheet can contain multiple
      // copies of that block, or zero when a user has disabled the line.
      quantity: saved.kind === "storage" ? saved.quantity : line.quantity,
      role: saved.role || line.role, group: saved.group || line.group, notes: saved.notes || line.notes,
    };
  });
  return {
    document: { ...document, defaultRegion: region || document.defaultRegion, items, unitsPerUsd: quoted.unitsPerUsd, fxSource: quoted.fxSource },
    warnings: quoted.warnings,
  };
}

async function canShareSheet(id: string, actorId: string): Promise<boolean> {
  const owned = await sql("select id from sheets where id = $1 and owner_id = $2 and org_id = $3", [id, actorId, orgId()]);
  if (owned[0]) return true;
  if (!(await checkPermission(actorId, "sheets:share", { resourceType: "sheet", resourceId: id }))) return false;
  const exists = await sql("select id from sheets where id = $1 and org_id = $2", [id, orgId()]);
  return Boolean(exists[0]);
}

export async function shareSheet(id: string, ownerId: string, username: string, permission: "view" | "edit"): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!(await canShareSheet(id, ownerId))) return { ok: false, error: "Only the owner can share this sheet." };
  // Only people in the same organization can be given a sheet.
  const users = await sql<{ id: string }>(`select u.id from users u where u.username = $1 and ${orgMemberSql("u.id", "$2")}`, [username.trim().toLowerCase(), orgId()]);
  if (!users[0]) return { ok: false, error: "No one in this organization uses that username." };
  if (users[0].id === ownerId) return { ok: false, error: "You already own this sheet." };
  await sql(
    `insert into sheet_shares (sheet_id, user_id, permission) values ($1, $2, $3)
     on conflict (sheet_id, user_id) do update set permission = excluded.permission`,
    [id, users[0].id, permission],
  );
  return { ok: true };
}

export async function unshareSheet(id: string, ownerId: string, username: string): Promise<void> {
  if (!(await canShareSheet(id, ownerId))) return;
  await sql(
    `delete from sheet_shares
     where sheet_id = $1 and user_id = (select id from users where username = $2)`,
    [id, username],
  );
}

export async function listShares(id: string, userId: string): Promise<{ username: string; permission: string }[]> {
  if (!(await canShareSheet(id, userId))) return [];
  return sql("select u.username, sh.permission from sheet_shares sh join users u on u.id = sh.user_id where sh.sheet_id = $1 order by u.username", [id]);
}

export async function createShareLink(id: string, ownerId: string): Promise<{ token: string; expiresAt: string } | null> {
  if (!(await canShareSheet(id, ownerId))) return null;
  const token = randomBytes(24).toString("base64url");
  const rows = await sql<{ expires_at: string }>(
    `insert into share_links (token, sheet_id, created_by, expires_at)
     values ($1, $2, $3, now() + interval '90 days')
     returning expires_at`,
    [token, id, ownerId],
  );
  return { token, expiresAt: new Date(rows[0].expires_at).toISOString() };
}

export async function listLinks(id: string, ownerId: string): Promise<{ token: string; revoked: boolean; expired: boolean; expiresAt: string; createdAt: string }[]> {
  if (!(await canShareSheet(id, ownerId))) return [];
  const rows = await sql<{ token: string; revoked_at: string | null; created_at: string; expires_at: string }>(
    `select token, revoked_at, created_at, expires_at from share_links
     where sheet_id = $1
     order by created_at desc`,
    [id],
  );
  return rows.map((row) => {
    const expiresAt = new Date(row.expires_at);
    return {
      token: row.token,
      revoked: Boolean(row.revoked_at),
      expired: expiresAt.getTime() <= Date.now(),
      expiresAt: expiresAt.toISOString(),
      createdAt: new Date(row.created_at).toISOString(),
    };
  });
}

export async function revokeLink(id: string, ownerId: string, token: string): Promise<void> {
  if (!(await canShareSheet(id, ownerId))) return;
  await sql(
    `update share_links set revoked_at = now()
     where token = $1 and sheet_id = $2`,
    [token, id],
  );
}

export async function sheetFromToken(token: string): Promise<{ name: string; document: EstimateDocument; expiresAt: string } | null> {
  if (!/^[A-Za-z0-9_-]{20,80}$/.test(token)) return null;
  const rows = await sql<{ name: string; document: string; expires_at: string }>(
    `select s.name, s.document, l.expires_at from share_links l
     join sheets s on s.id = l.sheet_id
     where l.token = $1 and l.revoked_at is null and l.expires_at > now()`,
    [token],
  );
  if (!rows[0]) return null;
  return { name: rows[0].name, document: parseDocument(rows[0].document), expiresAt: new Date(rows[0].expires_at).toISOString() };
}

function sheetTags(document: EstimateDocument): string[] {
  const groups = [...new Set(document.items.map((item) => item.group.trim()).filter(Boolean))];
  if (document.architectureId) {
    const centres = document.items.map((item) => item.costCenter ?? "").filter(Boolean);
    return [...new Set([document.architectureId, ...centres, ...groups])].slice(0, 8);
  }
  if (groups.length) return groups.slice(0, 8);
  return [document.clientName, document.projectName].map((value) => value.trim()).filter(Boolean);
}

function parseDocument(value: string): EstimateDocument {
  try {
    return sanitizeDocument(JSON.parse(value));
  } catch {
    return blankDocument();
  }
}

function sanitizeLine(input: unknown, sheetCurrency: CurrencyCode): BomLine | null {
  if (!input || typeof input !== "object") return null;
  const line = input as Partial<BomLine>;
  if (typeof line.serviceName !== "string") return null;
  const model = MODELS.has(line.model as PricingModel) ? (line.model as PricingModel) : "payg";
  const clean = describeCurrentLine({
    id: clip(line.id, 80) || randomUUID(),
    kind: clip(line.kind, 40) || "meter",
    serviceName: clip(line.serviceName, 160),
    serviceFamily: clip(line.serviceFamily, 80) || "Other",
    role: clip(line.role, 180) || line.serviceName,
    group: clip(line.group, 80),
    notes: clip(line.notes, 2000),
    region: region(line.region, "canadacentral"),
    quantity: clamp(line.quantity, 0, 100000),
    hoursPerMonth: clamp(line.hoursPerMonth, 0, 8760),
    model,
    riBilling: line.riBilling === "upfront" ? "upfront" : "monthly",
    hybridBenefit: line.hybridBenefit === true ? true : line.hybridBenefit === false ? false : null,
    spec: clip(line.spec, 800),
    sku: line.sku ? clip(line.sku, 80) : null,
    prices: line.prices && typeof line.prices === "object" ? line.prices : { standard: { unit: "hour" } },
    components: Array.isArray(line.components) ? line.components.slice(0, 40) : [],
    pricedCurrency: clip(line.pricedCurrency, 8) || sheetCurrency,
    priceSource: line.priceSource === "live" || line.priceSource === "cache" || line.priceSource === "stale" || line.priceSource === "reference" || line.priceSource === "snapshot" || line.priceSource === "unpriced" ? line.priceSource : "snapshot",
    pricedAt: typeof line.pricedAt === "string" ? line.pricedAt.slice(0, 40) : null,
    draft: line.draft && typeof line.draft === "object" ? (line.draft as BomLine["draft"]) : {},
    ...finopsTags(line),
  });
  if (clean.kind === "vm") {
    const { quantity, hoursPerMonth, model, riBilling } = clean;
    clean.draft = { ...clean.draft, quantity, hoursPerMonth, model, riBilling };
  }
  return clean;
}

type LineTags = Pick<BomLine, "architectureRole" | "environment" | "costCenter" | "owner" | "teamSplit">;

function finopsTags(line: Partial<BomLine>): LineTags {
  const tags: LineTags = {};
  const role = clip(line.architectureRole, 180);
  if (role) tags.architectureRole = role;
  const split = sanitizeTeamSplit(line.teamSplit);
  if (split.length) tags.teamSplit = split;
  const environment = sanitizeEnvironment(line.environment);
  if (environment) tags.environment = environment;
  const costCenter = clip(line.costCenter, 80);
  if (costCenter) tags.costCenter = costCenter;
  const owner = clip(line.owner, 120);
  if (owner) tags.owner = owner;
  return tags;
}

/** Up to 20 teams, each 0–100%, together no more than 100%. */
export function sanitizeTeamSplit(value: unknown): { team: string; pct: number }[] {
  if (!Array.isArray(value)) return [];
  const out: { team: string; pct: number }[] = [];
  let left = 100;
  for (const entry of value.slice(0, 20)) {
    const team = clip((entry as { team?: unknown })?.team, 60);
    const pct = Math.min(Math.max(Number((entry as { pct?: unknown })?.pct) || 0, 0), left);
    if (!team || pct <= 0) continue;
    out.push({ team, pct: Math.round(pct * 100) / 100 });
    left -= pct;
  }
  return out;
}

function clip(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function region(value: unknown, fallback: string): string {
  const regionName = typeof value === "string" ? value.trim().toLowerCase() : "";
  return /^[a-z0-9]+$/.test(regionName) ? regionName : fallback;
}

function clamp(value: unknown, min: number, max: number): number {
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number)) return min;
  return Math.min(max, Math.max(min, number));
}
