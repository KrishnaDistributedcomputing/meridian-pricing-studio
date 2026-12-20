import { timingSafeEqual } from "node:crypto";
import { getReference } from "@/lib/reference";
import { cookies } from "next/headers";
import { catalogProgress, crawlCatalog, listProducts, listServices, refreshCatalog } from "@/lib/azure/catalog";
import { buildStatus, buildStep, listServiceContexts, serviceDetail } from "@/lib/pricing-context/store";
import { priceCacheStats, priceRefreshRuns, refreshPriceCache, retailFailureMessage } from "@/lib/azure/client";
import { getAzureNews } from "@/lib/azure-news";
import { REGIONS } from "@/lib/azure/regions";
import { queryPrices } from "@/lib/azure/client";
import { escapeOData } from "@/lib/azure/url";
import { aiMeterNames, perMillion } from "@/lib/ai/cost";
import { quoteDrafts, searchMeters, searchMetersWithAge, prewarmCatalogPrices, unitsPerUsd, type WorkDraft } from "@/lib/azure/resolve";
import { catalogRows } from "@/lib/azure/catalog-rows";
import { buildVmView } from "@/lib/azure/vm-view";
import { passwordsMatch } from "@/lib/account-policy";
import {
  accessSecret,
  assertSameOrigin,
  authenticate,
  changePassword,
  clearCookie,
  clientKey,
  completeReset,
  createUser,
  destroySession,
  findUserByLogin,
  findUserByUsername,
  FORGOT_MESSAGE,
  issueResetToken,
  loginAvailable,
  openSession,
  rateLimit,
  registerUser,
  searchUsers,
  sessionCookie,
  sessionTokenHash,
  updateProfile,
  userFromRequest,
  userFromToken,
  deleteAccount,
  type SessionUser,
} from "@/lib/auth";
import { executiveSummary, sendSummary, smtpConfigured } from "@/lib/email";
import { sendWeeklyReports, setWeeklyReport, weeklyReportSetting } from "@/lib/weekly-report";
import { sheetFileName, sheetToCsv } from "@/lib/export-bom";
import { searchSpecs } from "@/lib/vm/specs";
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
  sheetFromToken,
  tagTemplateQuote,
  unshareSheet,
} from "@/lib/sheets";
import { templateDrafts, templateList } from "@/lib/templates";
import { assignmentGrants, checkPermission, recordAudit } from "@/lib/rbac";
import { PERMISSIONS } from "@/lib/rbac-catalog";
import { listAllFeedback, listMyFeedback, submitFeedback, triageFeedback } from "@/lib/feedback";
import { feedbackCsv } from "@/lib/feedback-core";
import {
  capacityRates,
  capacityRegisterForOrg,
  createCapacityRequest,
  getCapacityRequest,
  listCapacityRequests,
  listQuotas,
  setQuota,
  transitionCapacityRequest,
  updateCapacityRequest,
} from "@/lib/capacity";
import { isCapacityAction, priceOptions, quotaFamily } from "@/lib/capacity-core";
import { createCustomer, deleteCustomer, getCustomer, listCustomers, setCustomerStatus, updateCustomer } from "@/lib/customers";
import { addTeamMember, attachTeamEstimate, attachTeamSheet, createTeam, deleteTeam, detachTeamEstimate, detachTeamSheet, listTeams, removeTeamMember } from "@/lib/teams";
import { CURRENCIES, ENVIRONMENT_LABEL, blankDocument, type CurrencyCode } from "@/lib/pricing/types";
import { beginOAuth, completeOAuth, providerStatus } from "@/lib/oauth";
import { RETAIL_LIMITS, type RetailAction } from "@/lib/retail-limit";
import { publicOrigin } from "@/lib/origin";
import {
  acceptInvite,
  cleanOrgName,
  createInvite,
  createOrg,
  inviteDetails,
  isOrgAdminRole,
  leaveOrg,
  listAllOrgs,
  listInvites,
  listMembers,
  listMyOrgs,
  removeMember,
  renameOrg,
  setOrgKind,
  revokeInvite,
  setMemberRole,
  setOrgStatus,
  switchOrg,
  type OrgRole,
} from "@/lib/orgs";
import { runInOrg } from "@/lib/tenant";
import { listActivity, withActivity } from "@/lib/activity";
import { scopeFromQuery } from "@/lib/activity-core";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Ctx = { params: Promise<{ slug: string[] }> };

export async function GET(request: Request, ctx: Ctx) {
  return dispatch(request, ctx);
}
export async function POST(request: Request, ctx: Ctx) {
  return dispatch(request, ctx);
}
export async function PATCH(request: Request, ctx: Ctx) {
  return dispatch(request, ctx);
}
export async function DELETE(request: Request, ctx: Ctx) {
  return dispatch(request, ctx);
}

async function dispatch(request: Request, ctx: Ctx) {
  const slug = (await ctx.params).slug.join("/");
  try {
    if (request.method !== "GET" && request.method !== "HEAD") assertSameOrigin(request);
    if (slug === "health") return json({ ok: true });
    if (slug === "reference" && request.method === "GET") {
      return Response.json(await getReference(), { headers: { "cache-control": "public, max-age=300, stale-while-revalidate=3600" } });
    }
    if (slug === "auth/providers" && request.method === "GET") return json(providerStatus());
    if (slug === "auth/google" && request.method === "GET") return beginOAuth("google", request);
    if (slug === "auth/microsoft" && request.method === "GET") return beginOAuth("microsoft", request);
    if (slug === "auth/callback/google" && request.method === "GET") return completeOAuth("google", request);
    if (slug === "auth/callback/microsoft" && request.method === "GET") return completeOAuth("microsoft", request);
    if (slug === "auth/status") return json({ loginAvailable: await loginAvailable(), usernameHint: accessSecret() ? "admin" : null });
    if (slug === "auth/login" && request.method === "POST") return login(request);
    if (slug === "auth/register" && request.method === "POST") return register(request);
    if (slug === "auth/forgot-password" && request.method === "POST") return forgotPassword(request);
    if (slug === "auth/reset-password" && request.method === "POST") return resetPassword(request);
    if (slug === "azure-news" && request.method === "GET") return azureNews(request);
    if (slug.startsWith("vm/") && request.method === "GET") return publicVm(request, decodeURIComponent(slug.slice(3)));
    if (request.method === "GET" || request.method === "HEAD") {
      if (slug === "catalog" || slug === "catalog/services") return publicCatalog(request);
      if (slug === "catalog/products") return json({ products: await listProducts(param(request, "service"), param(request, "q")) });
      if (slug === "catalog/rates" || slug === "prices" || slug === "prices/search") return catalogRates(request);
      if (slug.startsWith("catalog/")) return json({ error: "Not found." }, 404);
      if (slug === "ai/prices") return aiPrices(request);
    }
    if (slug === "pricing-context/cron" && request.method === "GET") return pricingContextCron(request);
    if (slug === "prices/refresh/cron" && request.method === "GET") return priceRefreshCron(request);
    if (request.method === "GET" || request.method === "HEAD") {
      // The Azure pricing context is public reference data, read from its own database.
      if (slug === "pricing-context") {
        const result = await listServiceContexts(param(request, "q"));
        return json(result, 200, { "cache-control": "public, max-age=300, stale-while-revalidate=3600" });
      }
      if (slug === "pricing-context/service") {
        const name = param(request, "name");
        if (!name || name.length > 140) return json({ error: "Name a service." }, 400);
        return json(await serviceDetail(name), 200, { "cache-control": "public, max-age=300, stale-while-revalidate=3600" });
      }
    }
    if (slug.startsWith("shared/")) return shared(request, slug.slice("shared/".length));
    const inviteLookup = slug.match(/^invites\/([A-Za-z0-9_-]{20,80})$/);
    if (inviteLookup && request.method === "GET") {
      if (!(await rateLimit(`invite-lookup:${clientKey(request)}`, 30, 60 * 15))) return json({ error: "Too many requests. Wait a few minutes." }, 429);
      const invite = await inviteDetails(inviteLookup[1]);
      return invite ? json({ invite: { orgName: invite.orgName, role: invite.role } }) : json({ error: "This invite is no longer valid. Ask for a new one." }, 404);
    }

    const user = await currentUser(request);
    // Signed-out visitors are normal on public pages: answer 200 so browsers do not log an error.
    if (slug === "auth/session" && request.method === "GET") return json({ user: user ? publicUser(user) : null });
    if (!user) return json({ error: "Sign in required." }, 401);

    if (slug === "activity" && request.method === "GET") {
      if (!user.orgId) return json({ items: [] });
      return await runInOrg(user.orgId, () => activityRoute(request, user));
    }
    // Every successful change below also adds a line to the page audit trail.
    return await withActivity("app", request, slug.split("/"), user, async () => {
      if (slug === "auth/me" && request.method === "GET") return json(publicUser(user));
      if (slug === "auth/logout" && request.method === "POST") return logout(request);
      if (slug === "auth/profile" && request.method === "PATCH") return saveProfile(request, user);
      if (slug === "auth/password" && request.method === "POST") return savePassword(request, user);
      const orgResponse = await orgRoute(request, slug, user);
      if (orgResponse) return orgResponse;
      if (!user.orgId) return json({ error: "Join or create an organization to continue.", code: "no_org" }, 403);
      if (slug === "auth/permissions" && request.method === "GET") {
        // Workspace-wide permissions, so pages can hide what this person can't use. The server still checks every action.
        const granted = await runInOrg(user.orgId, () => Promise.all(PERMISSIONS.map(async (permission) => (await checkPermission(user.id, permission, { resourceType: "workspace" })) ? permission : null)));
        return json({ permissions: granted.filter(Boolean) });
      }
      return await runInOrg(user.orgId, () => inOrganization(request, slug, user));
    });
  } catch (error) {
    const status = typeof error === "object" && error && "status" in error ? Number((error as { status: number }).status) : 500;
    const message = error instanceof Error ? error.message : "Something went wrong.";
    if (status >= 500) console.error(message);
    return json({ error: status >= 500 ? "Something went wrong." : message }, status >= 400 && status < 600 ? status : 500);
  }
}

/** The short audit trail at the foot of a studio page. */
async function activityRoute(request: Request, user: SessionUser): Promise<Response> {
  const scope = scopeFromQuery(param(request, "scope"), param(request, "id"));
  if (!scope) return json({ error: "Name a page." }, 400);
  // The Recent changes page asks for a longer list than a page's trail.
  const length = Math.min(Math.max(Number(param(request, "limit")) || 6, 1), 100);
  return json({ items: await listActivity(user, scope, length) });
}

/** Vercel Cron: advances a pricing-context build, or starts one when the current one is a week old. */
/** Everything that reads or writes an organization's data runs here, inside runInOrg. */
async function inOrganization(request: Request, slug: string, user: SessionUser): Promise<Response> {
    if (slug === "users" && request.method === "GET") return json({ users: await searchUsers(user.orgId as string, param(request, "q")) });
    if (slug === "users" && request.method === "POST") return createAccount(request, user);
    const resetLink = slug.match(/^users\/([^/]+)\/reset-link$/);
    if (resetLink && request.method === "POST") return adminResetLink(request, user, decodeURIComponent(resetLink[1]));
    const userAccount = slug.match(/^users\/([^/]+)$/);
    if (userAccount && request.method === "DELETE") return removeAccount(user, decodeURIComponent(userAccount[1]));
    if (slug === "customers" || slug.startsWith("customers/")) return customersRoute(request, user, slug);
    if (slug === "feedback" || slug.startsWith("feedback/")) return feedbackRoute(request, user, slug);
    if (slug === "capacity" || slug.startsWith("capacity/")) return capacityRoute(request, user, slug);
    if (slug === "teams" && request.method === "GET") return json({ teams: await listTeams(user.id) });
    if (slug === "teams" && request.method === "POST") {
      if (!(await checkPermission(user.id, "teams:manage", { resourceType: "workspace" }))) return json({ error: "You do not have permission to manage teams." }, 403);
      return createTeamRoute(request, user);
    }
    const teamMembers = slug.match(/^teams\/([^/]+)\/members$/);
    if (teamMembers && request.method === "POST") return addMemberRoute(request, user, decodeURIComponent(teamMembers[1]));
    const teamMember = slug.match(/^teams\/([^/]+)\/members\/([^/]+)$/);
    if (teamMember && request.method === "DELETE") {
      const teamId = decodeURIComponent(teamMember[1]);
      const result = await removeTeamMember(user.id, teamId, decodeURIComponent(teamMember[2]), await checkPermission(user.id, "teams:manage", { resourceType: "team", resourceId: teamId }));
      if (result.ok) await recordAudit(user.id, "team_member_removed", "success", "team", teamId);
      return result.ok ? json({ ok: true }) : json({ error: result.error }, 400);
    }
    const teamSheets = slug.match(/^teams\/([^/]+)\/sheets$/);
    if (teamSheets && request.method === "POST") return attachSheetRoute(request, user, decodeURIComponent(teamSheets[1]));
    const teamSheet = slug.match(/^teams\/([^/]+)\/sheets\/([^/]+)$/);
    if (teamSheet && request.method === "DELETE") {
      const teamId = decodeURIComponent(teamSheet[1]);
      const result = await detachTeamSheet(user.id, teamId, decodeURIComponent(teamSheet[2]), await checkPermission(user.id, "teams:manage", { resourceType: "team", resourceId: teamId }));
      if (result.ok) await recordAudit(user.id, "team_sheet_detached", "success", "team", teamId);
      return result.ok ? json({ ok: true }) : json({ error: result.error }, 400);
    }
    const teamEstimates = slug.match(/^teams\/([^/]+)\/estimates$/);
    if (teamEstimates && request.method === "POST") return attachEstimateRoute(request, user, decodeURIComponent(teamEstimates[1]));
    const teamEstimate = slug.match(/^teams\/([^/]+)\/estimates\/([^/]+)$/);
    if (teamEstimate && request.method === "DELETE") {
      const teamId = decodeURIComponent(teamEstimate[1]);
      const result = await detachTeamEstimate(user.id, teamId, decodeURIComponent(teamEstimate[2]), await checkPermission(user.id, "teams:manage", { resourceType: "team", resourceId: teamId }));
      if (result.ok) await recordAudit(user.id, "team_estimate_detached", "success", "team", teamId);
      return result.ok ? json({ ok: true }) : json({ error: result.error }, 400);
    }
    const teamOne = slug.match(/^teams\/([^/]+)$/);
    if (teamOne && request.method === "DELETE") {
      const teamId = decodeURIComponent(teamOne[1]);
      if (!(await checkPermission(user.id, "teams:manage", { resourceType: "team", resourceId: teamId }))) {
        return json({ error: "Only a team owner can delete the team." }, 403);
      }
      const result = await deleteTeam(user.id, teamId, true);
      if (result.ok) await recordAudit(user.id, "team_deleted", "success", "team", teamId);
      return result.ok ? json({ ok: true }) : json({ error: result.error }, 400);
    }
    if (slug === "prices/refresh") {
      // Saved retail prices are shared by every organization, so only platform administrators manage them.
      if (!user.platformAdmin) return json({ error: "Only platform administrators can refresh saved prices." }, 403);
      if (request.method === "GET") {
        const [stats, runs] = await Promise.all([priceCacheStats(), priceRefreshRuns(5)]);
        return json({ stats, runs });
      }
      if (request.method === "POST") {
        if (!(await rateLimit(`price-refresh:${user.id}`, 6, 60 * 60))) return json({ error: "Prices were refreshed several times just now. Wait a while." }, 429);
        return json({ run: await refreshPriceCache({ budgetMs: 40_000, trigger: "manual" }) });
      }
    }
    if (slug === "pricing-context/status" || slug === "pricing-context/build") {
      // The pricing context is shared by every organization, so only platform administrators rebuild it.
      if (!user.platformAdmin) return json({ error: "Only platform administrators can rebuild the pricing context." }, 403);
      if (request.method === "GET") return json(await buildStatus());
      if (request.method === "POST") {
        if (!(await rateLimit(`pricing-context:${user.id}`, 400, 60 * 60))) return json({ error: "Too many rebuild steps. Wait a while." }, 429);
        return json(await buildStep(6, 40_000));
      }
    }
    if (slug === "regions") return json({ regions: REGIONS });
    if (slug === "catalog/crawl" && request.method === "POST") {
      const current = await catalogProgress();
      if (current.complete) return json(current);
      await guardRetail(user.id, "crawl");
      // About 35 pages make a full sweep; 12 a step finishes it in three steps, inside maxDuration.
      return json(await crawlCatalog(12, 45_000));
    }
    if (slug === "prices/quote" && request.method === "POST") {
      await guardRetail(user.id, "quote");
      return quote(request);
    }
    if (slug === "prices/fx") {
      await guardRetail(user.id, "lookup");
      return json(await unitsPerUsd(param(request, "currency") || "USD"));
    }
    if (slug === "vm-specs") return json({ specs: searchSpecs(param(request, "q"), 50).map((spec) => ({ sku: spec.sku, vcpus: spec.vcpus, memoryGiB: spec.memoryGiB, architecture: spec.architecture, computeClass: spec.computeClass, computeNote: spec.computeNote })) });
    if (slug === "templates") return json({ templates: templateList() });
    if (slug === "sheets" && request.method === "GET") return json({ sheets: await listSheets(user.id) });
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
    const mail = slug.match(/^sheets\/([^/]+)\/email$/);
    if (mail && request.method === "POST") return emailSheet(request, mail[1], user);
    const csv = slug.match(/^sheets\/([^/]+)\/csv$/);
    if (csv && request.method === "GET") return sheetCsv(csv[1], user);
    return json({ error: "Not found." }, 404);
}

/**
 * Organization routes. These work before the user has an organization (create, accept an invite)
 * and act on the session's organization by id, so they do not need runInOrg. Returns null when
 * the slug is not one of them.
 */
async function orgRoute(request: Request, slug: string, user: SessionUser): Promise<Response | null> {
  if (slug === "orgs" && request.method === "GET") {
    return json({ current: user.orgId, orgs: (await listMyOrgs(user.id)).filter((org) => org.status === "active") });
  }
  if (slug === "orgs" && request.method === "POST") {
    if (!(await rateLimit(`org-create:${user.id}`, 5, 60 * 60))) return json({ error: "Too many organizations were created just now." }, 429);
    const name = cleanOrgName(stringValue(await readBody(request), "name"));
    if (name.length < 2) return json({ error: "Give the organization a name of at least 2 characters." }, 400);
    const org = await createOrg(user.id, name);
    const tokenHash = sessionTokenHash(request);
    if (tokenHash) await switchOrg(user.id, tokenHash, org.id);
    return json({ org }, 201);
  }
  if (slug === "orgs/switch" && request.method === "POST") {
    const tokenHash = sessionTokenHash(request);
    if (!tokenHash) return json({ error: "Sign in again to switch organization." }, 401);
    const org = await switchOrg(user.id, tokenHash, stringValue(await readBody(request), "orgId"));
    return org ? json({ org }) : json({ error: "You are not a member of that organization." }, 404);
  }
  const accept = slug.match(/^invites\/([A-Za-z0-9_-]{20,80})\/accept$/);
  if (accept && request.method === "POST") {
    if (!(await rateLimit(`invite-accept:${user.id}`, 20, 60 * 60))) return json({ error: "Too many attempts. Wait a while." }, 429);
    const result = await acceptInvite(accept[1], user);
    if (!result.ok) return json({ error: result.error }, 400);
    const tokenHash = sessionTokenHash(request);
    const org = tokenHash ? await switchOrg(user.id, tokenHash, result.orgId) : null;
    return json({ org });
  }

  if (slug === "platform/orgs" || slug.startsWith("platform/orgs/")) {
    if (!user.platformAdmin) return json({ error: "Only platform administrators can see every organization." }, 403);
    if (slug === "platform/orgs" && request.method === "GET") return json({ orgs: await listAllOrgs(param(request, "q")) });
    const target = slug.match(/^platform\/orgs\/(org-[a-z0-9-]{3,40})$/);
    if (target && request.method === "PATCH") {
      const status = stringValue(await readBody(request), "status");
      if (status !== "active" && status !== "suspended") return json({ error: "Choose active or suspended." }, 400);
      if (status === "suspended" && target[1] === user.orgId) return json({ error: "Switch to another organization before suspending this one." }, 400);
      return (await setOrgStatus(target[1], status)) ? json({ ok: true }) : json({ error: "Organization not found." }, 404);
    }
    return json({ error: "Not found." }, 404);
  }

  if (slug !== "org" && !slug.startsWith("org/")) return null;
  if (!user.orgId || !user.orgRole) return json({ error: "Join or create an organization to continue.", code: "no_org" }, 403);
  const orgId = user.orgId;
  const admin = isOrgAdminRole(user.orgRole);
  if (slug === "org" && request.method === "GET") {
    return json({
      org: { id: orgId, name: user.orgName, slug: user.orgSlug, role: user.orgRole, kind: user.orgKind },
      me: user.id,
      members: await listMembers(orgId),
      invites: admin ? await listInvites(orgId) : [],
      canManage: admin,
    });
  }
  if (slug === "org/weekly-report" && request.method === "GET") return json({ on: await weeklyReportSetting(orgId, user.id), emailReady: smtpConfigured() });
  if (slug === "org/weekly-report" && request.method === "PATCH") {
    const body = await readBody(request);
    await setWeeklyReport(orgId, user.id, Boolean(body && typeof body === "object" && (body as Record<string, unknown>).on === true));
    return json({ on: await weeklyReportSetting(orgId, user.id) });
  }
  if (slug === "org/leave" && request.method === "POST") {
    const result = await leaveOrg(orgId, user.id);
    return result.ok ? json({ ok: true }) : json({ error: result.error }, 400);
  }
  if (!admin) return json({ error: "Only organization owners and admins can do that." }, 403);
  if (slug === "org" && request.method === "PATCH") {
    const body = await readBody(request);
    if (body && typeof body === "object" && "kind" in body) {
      const result = await setOrgKind(orgId, (body as { kind?: unknown }).kind);
      if (!result.ok) return json({ error: result.error }, 400);
      await recordAudit(user.id, "org_kind_changed", "success", "organization", orgId);
      if (!("name" in body)) return json({ ok: true });
    }
    const result = await renameOrg(orgId, stringValue(body, "name"));
    return result.ok ? json({ ok: true }) : json({ error: result.error }, 400);
  }
  if (slug === "org/invites" && request.method === "POST") {
    if (!(await rateLimit(`org-invite:${user.id}`, 50, 60 * 60))) return json({ error: "Too many invites just now. Wait a while." }, 429);
    const body = await readBody(request);
    const result = await createInvite(orgId, user.id, stringValue(body, "role"), stringValue(body, "email"));
    if (!result.ok) return json({ error: result.error }, 400);
    const path = `/join/${result.token}`;
    const email = stringValue(body, "email").toLowerCase();
    let emailed = false;
    const origin = publicOrigin(request);
    if (email && origin && smtpConfigured()) {
      const sent = await sendSummary({
        to: [email],
        subject: `Join ${user.orgName} on Meridian`,
        text: [
          `${user.displayName || user.username} invited you to join ${user.orgName} on Meridian, the Azure pricing studio.`,
          "Accept the invite with this link. It works once and expires in 14 days:",
          `${origin}${path}`,
        ].join("\n"),
      });
      emailed = sent.sent;
    }
    return json({ path, expiresAt: result.expiresAt, emailed }, 201);
  }
  const invite = slug.match(/^org\/invites\/([a-f0-9]{16})$/);
  if (invite && request.method === "DELETE") {
    return (await revokeInvite(orgId, invite[1])) ? json({ ok: true }) : json({ error: "Invite not found." }, 404);
  }
  const member = slug.match(/^org\/members\/([^/]+)$/);
  if (member && request.method === "PATCH") {
    const role = stringValue(await readBody(request), "role") as OrgRole;
    const result = await setMemberRole(orgId, user.orgRole, decodeURIComponent(member[1]), role);
    return result.ok ? json({ ok: true }) : json({ error: result.error }, 400);
  }
  if (member && request.method === "DELETE") {
    const result = await removeMember(orgId, { id: user.id, orgRole: user.orgRole }, decodeURIComponent(member[1]));
    return result.ok ? json({ ok: true }) : json({ error: result.error }, 400);
  }
  return json({ error: "Not found." }, 404);
}

async function pricingContextCron(request: Request) {
  const secret = process.env.CRON_SECRET?.trim() ?? "";
  const given = request.headers.get("authorization") ?? "";
  if (!secret || !safeEqual(given, `Bearer ${secret}`)) return json({ error: "Not allowed." }, 401);
  // The daily job keeps both reference lists fresh: the catalog of services and products,
  // then the pricing context. Each gets part of the 60-second budget and resumes tomorrow.
  const catalog = await refreshCatalog(15, 20_000);
  const status = await buildStatus();
  const stale = !status.current || Date.now() - Date.parse(status.current.finishedAt) > 7 * 24 * 60 * 60 * 1000;
  const pricing = status.building || stale ? await buildStep(8, 28_000) : { skipped: "current" };
  return json({ ok: true, catalog, pricing });
}

/** Vercel Cron: re-fetches saved retail prices that are expiring, so people rarely wait on Microsoft. */
async function priceRefreshCron(request: Request) {
  const secret = process.env.CRON_SECRET?.trim() ?? "";
  const given = request.headers.get("authorization") ?? "";
  if (!secret || !safeEqual(given, `Bearer ${secret}`)) return json({ error: "Not allowed." }, 401);
  const run = await refreshPriceCache({ budgetMs: 25_000, trigger: "cron" });
  // Then load the catalog's prices ahead of time, so opening a service doesn't wait on Microsoft.
  const services = (await listServices("")).services.map((service) => service.serviceName);
  const prewarm = await prewarmCatalogPrices(services, 25_000);
  // Mondays (UTC): the weekly summary for members who asked for it.
  const weekly = new Date().getUTCDay() === 1 ? await sendWeeklyReports().catch(() => null) : null;
  return json({ ok: true, run, prewarm, weekly });
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

async function capacityRoute(request: Request, user: SessionUser, slug: string) {
  const canApprove = await checkPermission(user.id, "capacity:approve", { resourceType: "workspace" });
  if (slug === "capacity" && request.method === "GET") {
    const [requests, register, quotas] = await Promise.all([listCapacityRequests(), capacityRegisterForOrg(), listQuotas()]);
    return json({ requests, register, quotas, canApprove, userId: user.id });
  }
  if (slug === "capacity/estimate" && request.method === "GET") {
    const sku = param(request, "sku");
    const region = param(request, "region");
    if (!/^Standard_[A-Za-z0-9_-]{2,60}$/.test(sku) || !/^[a-z0-9]{3,40}$/.test(region)) return json({ error: "Choose a VM size and a region." }, 400);
    const quantity = Math.min(Math.max(Math.floor(Number(param(request, "quantity")) || 1), 1), 10000);
    const termMonths = Math.min(Math.max(Math.floor(Number(param(request, "termMonths")) || 12), 1), 60);
    if (!(await rateLimit(`capacity-estimate:${user.id}`, 240, 60 * 60))) return json({ error: "Too many estimates in the last hour. Try again later." }, 429);
    const rates = await capacityRates(sku, region);
    if (!rates) return json({ error: `No Linux price was found for ${sku} in ${region}. The size may not be offered there.` }, 404);
    return json({ rates, family: quotaFamily(sku), options: priceOptions(rates, quantity, termMonths) });
  }
  if (slug === "capacity/requests" && request.method === "POST") {
    if (!(await rateLimit(`capacity-create:${user.id}`, 60, 60 * 60))) return json({ error: "Too many requests in the last hour. Try again later." }, 429);
    const body = await readBody(request);
    const submit = Boolean(body && typeof body === "object" && (body as Record<string, unknown>).submit === true);
    const result = await createCapacityRequest(user.id, body, submit);
    if (result.ok) await recordAudit(user.id, submit ? "capacity_request_submitted" : "capacity_request_created", "success", "capacity_request", result.request.id);
    return result.ok ? json({ request: result.request }, 201) : json({ error: result.error }, 400);
  }
  const one = slug.match(/^capacity\/requests\/(cap_[a-f0-9]{24})$/);
  if (one && request.method === "GET") {
    const found = await getCapacityRequest(one[1]);
    return found ? json({ ...found, canApprove }) : json({ error: "Capacity request not found." }, 404);
  }
  if (one && request.method === "PATCH") {
    const result = await updateCapacityRequest(one[1], user.id, canApprove, await readBody(request));
    if (result.ok) await recordAudit(user.id, "capacity_request_edited", "success", "capacity_request", one[1]);
    return result.ok ? json({ request: result.request }) : json({ error: result.error }, result.status ?? 400);
  }
  const step = slug.match(/^capacity\/requests\/(cap_[a-f0-9]{24})\/transition$/);
  if (step && request.method === "POST") {
    const body = await readBody(request);
    const action = body && typeof body === "object" ? (body as Record<string, unknown>).action : undefined;
    if (!isCapacityAction(action)) return json({ error: "Unknown action." }, 400);
    const result = await transitionCapacityRequest(step[1], user.id, canApprove, action, stringValue(body, "note"), stringValue(body, "reference"));
    if (result.ok) await recordAudit(user.id, `capacity_request_${action}`, "success", "capacity_request", step[1]);
    return result.ok ? json({ request: result.request, warning: result.warning }) : json({ error: result.error }, result.status ?? 400);
  }
  if (slug === "capacity/quotas" && request.method === "POST") {
    if (!canApprove) return json({ error: "Only capacity approvers can record quotas." }, 403);
    const result = await setQuota(user.id, await readBody(request));
    if (result.ok) await recordAudit(user.id, "capacity_quota_set", "success", "capacity_quota", "");
    return result.ok ? json({ ok: true, register: await capacityRegisterForOrg() }) : json({ error: result.error }, 400);
  }
  return json({ error: "Not found." }, 404);
}

async function feedbackRoute(request: Request, user: SessionUser, slug: string) {
  const canManage = user.platformAdmin;
  if (slug === "feedback" && request.method === "GET") return json({ items: await listMyFeedback(user.id), canManage });
  if (slug === "feedback" && request.method === "POST") {
    if (!(await rateLimit(`feedback:${user.id}`, 30, 60 * 60))) return json({ error: "Too much feedback in the last hour. Try again later." }, 429);
    const result = await submitFeedback(user.id, await readBody(request));
    return result.ok ? json({ item: result.item }, 201) : json({ error: result.error }, 400);
  }
  if (!user.platformAdmin) return json({ error: "Feedback is reviewed by the people who run Meridian." }, 403);
  if (slug === "feedback/inbox" && request.method === "GET") return json({ items: await listAllFeedback() });
  if (slug === "feedback/inbox.csv" && request.method === "GET") {
    return new Response(feedbackCsv(await listAllFeedback()), {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": 'attachment; filename="meridian-feedback.csv"',
        "cache-control": "no-store",
      },
    });
  }
  const one = slug.match(/^feedback\/(fb_[a-f0-9]{24})$/);
  if (one && request.method === "PATCH") {
    const result = await triageFeedback(one[1], await readBody(request));
    if (result.ok) await recordAudit(user.id, "feedback_triaged", "success", "feedback", one[1]);
    return result.ok ? json({ item: result.item }) : json({ error: result.error }, result.status ?? 400);
  }
  return json({ error: "Not found." }, 404);
}

async function customersRoute(request: Request, user: SessionUser, slug: string) {
  const canManage = await checkPermission(user.id, "customers:manage", { resourceType: "workspace" });
  if (slug === "customers" && request.method === "GET") return json({ customers: await listCustomers(), canManage });
  if (request.method !== "GET" && !canManage) return json({ error: "Only workspace administrators can change customers." }, 403);
  if (slug === "customers" && request.method === "POST") {
    if (!(await rateLimit(`customers:${user.id}`, 60, 60 * 60))) return json({ error: "Too many customers were created just now." }, 429);
    const result = await createCustomer(user.id, await readBody(request));
    if (result.ok) await recordAudit(user.id, "customer_created", "success", "customer", result.customer.id);
    return result.ok ? json({ customer: result.customer }, 201) : json({ error: result.error }, 400);
  }
  const one = slug.match(/^customers\/([^/]+)$/);
  if (!one) return json({ error: "Not found." }, 404);
  const id = decodeURIComponent(one[1]);
  if (request.method === "GET") {
    const customer = await getCustomer(id);
    return customer ? json({ customer, canManage }) : json({ error: "Customer not found." }, 404);
  }
  if (request.method === "PATCH") {
    const body = await readBody(request);
    const status = body && typeof body === "object" ? (body as { status?: unknown }).status : undefined;
    const statusOnly = body && typeof body === "object" && Object.keys(body).length === 1;
    if (statusOnly && (status === "active" || status === "archived")) {
      if (!(await setCustomerStatus(id, status))) return json({ error: "Customer not found." }, 404);
      await recordAudit(user.id, status === "archived" ? "customer_archived" : "customer_restored", "success", "customer", id);
      return json({ customer: await getCustomer(id) });
    }
    const result = await updateCustomer(id, body);
    if (result.ok) await recordAudit(user.id, "customer_updated", "success", "customer", id);
    return result.ok ? json({ customer: result.customer, sheetsUpdated: result.sheetsUpdated }) : json({ error: result.error }, result.status ?? 400);
  }
  if (request.method === "DELETE") {
    const result = await deleteCustomer(id);
    if (result.ok) await recordAudit(user.id, "customer_deleted", "success", "customer", id);
    return result.ok ? json({ ok: true }) : json({ error: result.error }, result.status ?? 400);
  }
  return json({ error: "Method not allowed." }, 405);
}

async function createTeamRoute(request: Request, user: SessionUser) {
  if (!(await rateLimit(`teams:${user.id}`, 20, 60 * 60))) return json({ error: "Too many teams were created just now." }, 429);
  const body = await readBody(request);
  const result = await createTeam(user, stringValue(body, "name"), stringValue(body, "description"));
  if (result.ok) await recordAudit(user.id, "team_created", "success", "team", result.team.id);
  return result.ok ? json({ team: result.team }, 201) : json({ error: result.error }, 400);
}

async function addMemberRoute(request: Request, user: SessionUser, teamId: string) {
  if (!(await rateLimit(`team-members:${user.id}`, 40, 60 * 60))) return json({ error: "Too many member changes. Wait a while." }, 429);
  const body = await readBody(request);
  const result = await addTeamMember(user.id, teamId, stringValue(body, "username"), stringValue(body, "role"), await checkPermission(user.id, "teams:manage", { resourceType: "team", resourceId: teamId }));
  if (result.ok) await recordAudit(user.id, "team_member_added", "success", "team", teamId);
  return result.ok ? json({ ok: true }) : json({ error: result.error }, 400);
}

async function attachSheetRoute(request: Request, user: SessionUser, teamId: string) {
  const body = await readBody(request);
  const sheetId = stringValue(body, "sheetId");
  const elevated = await assignmentGrants(user.id, "teams:manage", { resourceType: "team", resourceId: teamId });
  const result = await attachTeamSheet(user.id, teamId, sheetId, elevated);
  if (result.ok) await recordAudit(user.id, "team_sheet_attached", "success", "team", teamId);
  return result.ok ? json({ ok: true }) : json({ error: result.error }, 400);
}

async function attachEstimateRoute(request: Request, user: SessionUser, teamId: string) {
  const body = await readBody(request);
  const estimateId = stringValue(body, "estimateId");
  const elevated = await assignmentGrants(user.id, "teams:manage", { resourceType: "team", resourceId: teamId });
  const result = await attachTeamEstimate(user.id, teamId, estimateId, elevated);
  if (result.ok) await recordAudit(user.id, "team_estimate_attached", "success", "team", teamId);
  return result.ok ? json({ ok: true }) : json({ error: result.error }, 400);
}

async function guardRetail(userId: string, kind: RetailAction) {
  const spec = RETAIL_LIMITS[kind];
  if (!(await rateLimit(`retail:${kind}:${userId}`, spec.limit, spec.windowSec))) {
    const error = new Error(spec.message);
    (error as Error & { status: number }).status = 429;
    throw error;
  }
}

async function login(request: Request) {
  if (!(await rateLimit(`login:${clientKey(request)}`))) return json({ error: "Too many sign-in attempts. Wait a few minutes." }, 429);
  if (!(await loginAvailable())) {
    return json({ error: "Sign-in is locked until the initial access secret is configured." }, 403);
  }
  const body = await readBody(request);
  const username = stringValue(body, "username");
  const password = rawString(body, "password");
  const user = await authenticate(username, password);
  if (!user) return json({ error: "Those credentials don’t match." }, 401);
  const session = await openSession(user.id);
  return json({ username: user.username }, 200, { "set-cookie": sessionCookie(session.token, request, session.maxAge) });
}

async function logout(request: Request) {
  const jar = await cookies();
  await destroySession(jar.get("meridian_session")?.value);
  return json({ ok: true }, 200, { "set-cookie": clearCookie(request) });
}

async function register(request: Request) {
  if (!(await rateLimit(`register:${clientKey(request)}`, 8))) return json({ error: "Too many accounts were created just now." }, 429);
  if (!(await loginAvailable())) {
    return json({ error: "Accounts stay locked until the initial access secret is configured." }, 403);
  }
  const body = await readBody(request);
  const password = rawString(body, "password");
  if (!passwordsMatch(password, rawString(body, "confirm"))) return json({ error: "Passwords don't match." }, 400);
  // A new account either joins the organization that invited it or creates its own.
  const inviteToken = rawString(body, "invite").trim();
  const orgName = cleanOrgName(stringValue(body, "organization"));
  if (inviteToken) {
    if (!(await inviteDetails(inviteToken))) return json({ error: "This invite is no longer valid. Ask for a new one." }, 400);
  } else if (orgName.length < 2) {
    return json({ error: "Name your organization (at least 2 characters). You can rename it later." }, 400);
  }
  const result = await registerUser({
    username: stringValue(body, "username"),
    password,
    displayName: stringValue(body, "displayName"),
    email: stringValue(body, "email"),
  });
  if (!result.ok) return json({ error: result.error }, 400);
  let orgId: string | null = null;
  if (inviteToken) {
    const joined = await acceptInvite(inviteToken, result.user);
    orgId = joined.ok ? joined.orgId : null;
  } else {
    orgId = (await createOrg(result.user.id, orgName)).id;
  }
  const session = await openSession(result.user.id, orgId);
  return json(publicUser(result.user), 200, { "set-cookie": sessionCookie(session.token, request, session.maxAge) });
}

async function forgotPassword(request: Request) {
  if (!(await rateLimit(`forgot:${clientKey(request)}`, 5))) {
    return json({ error: "Too many reset requests. Wait a few minutes." }, 429);
  }
  const body = await readBody(request);
  const account = await findUserByLogin(stringValue(body, "username"));
  const origin = publicOrigin(request);
  if (account?.email && !origin) console.error("Reset email skipped: set APP_ORIGIN so reset links use a trusted address.");
  if (account?.email && origin && smtpConfigured()) {
    try {
      const token = await issueResetToken(account.id);
      const link = `${origin}/reset-password?token=${encodeURIComponent(token)}`;
      await sendSummary({
        to: [account.email],
        subject: "Reset your Meridian password",
        text: [
          `A password reset was requested for ${account.username}.`,
          "This link works once and expires in 30 minutes:",
          link,
          "",
          "If you did not ask for this, you can ignore the email.",
        ].join("\n"),
      });
    } catch (error) {
      console.error(error instanceof Error ? error.message : "Reset email failed");
    }
  }
  return json({ message: FORGOT_MESSAGE });
}

async function resetPassword(request: Request) {
  if (!(await rateLimit(`reset:${clientKey(request)}`, 8))) return json({ error: "Too many reset attempts. Wait a few minutes." }, 429);
  const body = await readBody(request);
  const password = rawString(body, "password");
  if (!passwordsMatch(password, rawString(body, "confirm"))) return json({ error: "Passwords don't match." }, 400);
  const user = await completeReset(rawString(body, "token"), password);
  if (!user) return json({ error: "This reset link is no longer valid." }, 400);
  const session = await openSession(user.id);
  return json(publicUser(user), 200, { "set-cookie": sessionCookie(session.token, request, session.maxAge) });
}

async function saveProfile(request: Request, user: SessionUser) {
  const body = await readBody(request);
  const result = await updateProfile(user.id, stringValue(body, "displayName"), stringValue(body, "email"));
  if (!result.ok) return json({ error: result.error }, 400);
  return json({ user: publicUser(result.user) });
}

async function savePassword(request: Request, user: SessionUser) {
  if (!(await rateLimit(`password:${user.id}`, 8))) return json({ error: "Too many password changes. Wait a few minutes." }, 429);
  const body = await readBody(request);
  const password = rawString(body, "password");
  if (!passwordsMatch(password, rawString(body, "confirm"))) return json({ error: "Passwords don't match." }, 400);
  const jar = await cookies();
  const result = await changePassword(user.id, rawString(body, "current"), password, jar.get("meridian_session")?.value);
  if (!result.ok) return json({ error: result.error }, 400);
  return json({ ok: true });
}

async function removeAccount(actor: SessionUser, username: string) {
  if (actor.role !== "admin") return json({ error: "Only an administrator can delete an account." }, 403);
  const result = await deleteAccount(actor, username);
  return result.ok ? json({ ok: true }) : json({ error: result.error }, 400);
}

async function createAccount(request: Request, actor: SessionUser) {
  if (actor.role !== "admin") return json({ error: "Only an administrator can create accounts." }, 403);
  if (!(await rateLimit(`users:${actor.id}`, 20))) return json({ error: "Too many accounts were created just now." }, 429);
  const body = await readBody(request);
  const password = rawString(body, "password");
  if (!passwordsMatch(password, rawString(body, "confirm"))) return json({ error: "Passwords don't match." }, 400);
  const result = await createUser(actor.orgId as string, stringValue(body, "username"), password, stringValue(body, "displayName"), stringValue(body, "email"));
  if (!result.ok) return json({ error: result.error }, 400);
  return json({ ok: true });
}

async function adminResetLink(request: Request, actor: SessionUser, username: string) {
  if (actor.role !== "admin") return json({ error: "Only an administrator can issue a reset link." }, 403);
  if (!(await rateLimit(`reset-link:${actor.id}`, 20))) return json({ error: "Too many reset links. Wait a few minutes." }, 429);
  const target = await findUserByUsername(username);
  if (!target) return json({ error: "No account uses that username." }, 404);
  // An organization admin may only reset people who belong to their organization and no other,
  // so an admin of one organization cannot take over an account that also works in another.
  if (!actor.platformAdmin) {
    const orgs = await listMyOrgs(target.id);
    if (!orgs.some((org) => org.id === actor.orgId)) return json({ error: "No account in this organization uses that username." }, 404);
    if (orgs.length > 1) return json({ error: "This person also belongs to another organization. Ask them to use Forgot password, or ask a platform administrator." }, 403);
  }
  const token = await issueResetToken(target.id);
  const path = `/reset-password?token=${encodeURIComponent(token)}`;
  let emailed = false;
  const origin = publicOrigin(request);
  if (target.email && origin && smtpConfigured()) {
    const sent = await sendSummary({
      to: [target.email],
      subject: "Reset your Meridian password",
      text: `An administrator issued a one-time reset link for ${target.username}. It expires in 30 minutes:\n${origin}${path}`,
    });
    emailed = sent.sent;
  }
  return json({ path, emailed });
}

async function azureNews(request: Request) {
  if (!(await rateLimit(`news:${clientKey(request)}`, 60, 60))) return json({ error: "Too many news requests. Wait a minute." }, 429);
  return json(await getAzureNews());
}

async function publicVm(request: Request, sku: string) {
  if (!(await rateLimit(`vm:${clientKey(request)}`, 30, 60))) return json({ error: "Too many price lookups. Wait a minute." }, 429);
  if (!(await rateLimit("vm:global", 180, 60))) return json({ error: "Price lookups are paused for a moment." }, 429);
  return json(await buildVmView(sku, param(request, "currency") || "USD", param(request, "region") || "canadacentral"));
}

function publicUser(user: SessionUser) {
  return {
    username: user.username,
    role: user.role,
    displayName: user.displayName,
    email: user.email,
    platformAdmin: user.platformAdmin,
    org: user.orgId ? { id: user.orgId, name: user.orgName, slug: user.orgSlug, role: user.orgRole, kind: user.orgKind } : null,
  };
}

async function quote(request: Request) {
  const body = await readBody(request);
  const currency = currencyOf(body);
  const drafts = Array.isArray((body as { drafts?: unknown }).drafts) ? ((body as { drafts: WorkDraft[] }).drafts.slice(0, 80) as WorkDraft[]) : [];
  try {
    return json(await quoteDrafts(drafts, currency));
  } catch (error) {
    return json({ error: retailFailureMessage(error), lines: [], warnings: [retailFailureMessage(error)] }, 200);
  }
}

async function create(request: Request, user: SessionUser) {
  const body = await readBody(request);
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
  const sheet = await saveSheet(id, user.id, (body as { document?: unknown }).document ?? body);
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

async function emailSheet(request: Request, id: string, user: SessionUser) {
  if (!(await rateLimit(`email:${user.id}`, 8, 60 * 60))) {
    return json({ error: "Too many emails were sent just now. Wait a while." }, 429);
  }
  const sheet = await getSheet(id, user.id);
  if (!sheet || sheet.permission === "view") return json({ error: "You need edit access to email this sheet." }, 403);
  const body = await readBody(request);
  const recipients = stringValue(body, "to")
    .split(/[,\s;]+/)
    .map((value) => value.trim())
    .filter((value) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value))
    .slice(0, 10);
  if (!recipients.length) return json({ error: "Add at least one email address." }, 400);
  let token = (await listLinks(id, user.id)).find((link) => !link.revoked && !link.expired)?.token;
  if (!token && sheet.permission === "owner") token = (await createShareLink(id, user.id))?.token;
  const origin = publicOrigin(request);
  const shareUrl = token && origin ? `${origin}/shared/${token}` : token ? `/shared/${token}` : "";
  const summary = executiveSummary(sheet.document, shareUrl);
  const subject = stringValue(body, "subject") || summary.subject;
  const note = stringValue(body, "note");
  const text = [note, note ? "" : "", summary.text].filter((line) => line !== undefined).join("\n").slice(0, 8000);
  const sent = await sendSummary({ to: recipients, subject: subject.slice(0, 200), text });
  return json({ ...sent, smtpConfigured: smtpConfigured(), subject, text, shareUrl });
}

async function sheetCsv(id: string, user: SessionUser) {
  const sheet = await getSheet(id, user.id);
  if (!sheet) return json({ error: "That what-if sheet is not available to you." }, 404);
  if (!(await checkPermission(user.id, "sheets:export", { resourceType: "sheet", resourceId: id }))) {
    return json({ error: "You do not have permission to export this what-if sheet." }, 403);
  }
  return csvResponse(sheet.document.name, sheetToCsv(sheet.document));
}

async function shared(request: Request, rest: string) {
  const [token, extra] = rest.split("/");
  const sheet = await sheetFromToken(token);
  if (!sheet) return json({ error: "This link is no longer active." }, 404);
  if (extra === "csv") return csvResponse(sheet.name, sheetToCsv(sheet.document));
  if (request.method !== "GET") return json({ error: "Not found." }, 404);
  return json({ name: sheet.name, document: sheet.document });
}

async function currentUser(request: Request): Promise<SessionUser | null> {
  const direct = await userFromRequest(request);
  if (direct) return direct;
  const jar = await cookies();
  return userFromToken(jar.get("meridian_session")?.value);
}

function currencyOf(body: unknown): CurrencyCode {
  const value = stringValue(body, "currency");
  return CURRENCIES.includes(value as CurrencyCode) ? (value as CurrencyCode) : "USD";
}

function stringValue(body: unknown, key: string): string {
  if (!body || typeof body !== "object") return "";
  const value = (body as Record<string, unknown>)[key];
  return typeof value === "string" ? value.trim().slice(0, 500) : "";
}

function rawString(body: unknown, key: string): string {
  if (!body || typeof body !== "object") return "";
  const value = (body as Record<string, unknown>)[key];
  return typeof value === "string" ? value.slice(0, 200) : "";
}

async function readBody(request: Request): Promise<unknown> {
  const text = await request.text();
  if (text.length > 6_000_000) {
    const error = new Error("That what-if sheet is larger than the 6 MB save limit.");
    (error as Error & { status: number }).status = 413;
    throw error;
  }
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    const error = new Error("The request was not valid JSON.");
    (error as Error & { status: number }).status = 400;
    throw error;
  }
}

async function publicCatalog(request: Request) {
  const listed = await listServices(param(request, "q"));
  const counts = new Map<string, number>();
  for (const service of listed.services) counts.set(service.serviceFamily, (counts.get(service.serviceFamily) ?? 0) + 1);
  const families = [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return json({ ...listed, families });
}

/** Token prices per million for the AI cost engine's models, in one lookup. */
async function aiPrices(request: Request) {
  if (!(await rateLimit(`ai-prices:${clientKey(request)}`, 30, 60))) return json({ error: "Too many price lookups. Wait a minute." }, 429);
  const region = param(request, "region") || "eastus";
  const currency = param(request, "currency") || "USD";
  if (!REGIONS.some((item) => item.id === region)) return json({ error: "Choose a listed region." }, 400);
  if (!CURRENCIES.includes(currency as CurrencyCode)) return json({ error: "Choose a listed currency." }, 400);
  try {
    const names = aiMeterNames();
    // The price service refuses long filters, so ask for a few meters at a time.
    const chunks: string[][] = [];
    for (let index = 0; index < names.length; index += 6) chunks.push(names.slice(index, index + 6));
    const results = await Promise.all(
      chunks.map((chunk) =>
        queryPrices({
          filter: `serviceName eq 'Foundry Models' and armRegionName eq '${escapeOData(region)}' and (${chunk.map((name) => `meterName eq '${escapeOData(name)}'`).join(" or ")})`,
          currency,
          maxPages: 1,
          ttlMs: 24 * 60 * 60 * 1000,
        }),
      ),
    );
    const rates: Record<string, number> = {};
    for (const item of results.flatMap((result) => result.items)) {
      if (item.tierMinimumUnits > 0 || item.type && item.type !== "Consumption") continue;
      rates[item.meterName] = perMillion(item.retailPrice, item.unitOfMeasure);
    }
    const result = { fetchedAt: results.map((entry) => entry.fetchedAt).sort()[0], source: results.some((entry) => entry.source === "stale") ? "stale" : results[0]?.source };
    return json({ rates, region, currency, fetchedAt: result.fetchedAt, source: result.source }, 200, { "cache-control": "public, s-maxage=3600, stale-while-revalidate=86400" });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Microsoft's price list did not answer." }, 502);
  }
}

async function catalogRates(request: Request) {
  if (!(await rateLimit(`catalog-rates:${clientKey(request)}`, 30, 60))) {
    return json({ error: "Too many price lookups. Wait a minute." }, 429);
  }
  const service = param(request, "service");
  const query = param(request, "q");
  const product = param(request, "product");
  const region = param(request, "region");
  const currency = param(request, "currency") || "USD";
  if (service.length < 2 && query.length < 2) return json({ items: [] });
  if (region && !REGIONS.some((item) => item.id === region)) return json({ error: "Choose a listed region." }, 400);
  if (!CURRENCIES.includes(currency as CurrencyCode)) return json({ error: "Choose a listed currency." }, 400);
  try {
    const lookup = await searchMetersWithAge({
      serviceName: service,
      query: product || query,
      region,
      currency,
    });
    const rows = catalogRows(lookup.items);
    // Public list prices: let the CDN keep an answer for an hour and serve it stale while it refreshes.
    const cached = { "cache-control": "public, s-maxage=3600, stale-while-revalidate=86400" };
    const age = { fetchedAt: lookup.fetchedAt, source: lookup.source };
    if (rows.length || !region || !service) return json({ items: rows, ...age }, 200, cached);
    // Nothing in this region: say where the service is sold, so the page can offer those regions.
    const anywhere = await searchMeters({ serviceName: service, query: product || query, region: "", currency }).catch(() => []);
    const listed = new Set(REGIONS.map((item) => item.id));
    const found = new Set(anywhere.map((item) => item.armRegionName));
    const regions = REGIONS.map((item) => item.id).filter((id) => found.has(id)).slice(0, 12);
    return json({ items: rows, regions, global: anywhere.some((item) => !listed.has(item.armRegionName)), ...age }, 200, cached);
  } catch (error) {
    return json({ error: retailFailureMessage(error) }, 502);
  }
}

function param(request: Request, key: string): string {
  return new URL(request.url).searchParams.get(key)?.trim().slice(0, 160) ?? "";
}

function json(data: unknown, status = 200, extra?: Record<string, string>) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extra },
  });
}

function csvResponse(name: string, body: string) {
  return new Response(body, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${sheetFileName(name, "csv")}"`,
      "cache-control": "no-store",
    },
  });
}
