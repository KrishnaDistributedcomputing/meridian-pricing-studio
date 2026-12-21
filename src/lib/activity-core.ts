/**
 * The page audit trail: which API changes are worth a line, and which lines each page shows.
 * Pure functions, so the routes and the trail component share them and tests can cover them.
 */

export type ActivityArea =
  | "sheets"
  | "estimates"
  | "customers"
  | "teams"
  | "capacity"
  | "feedback"
  | "organization"
  | "admin"
  | "account";

export type ActivityResource = "sheet" | "estimate" | "customer" | "team" | "capacity" | "feedback" | "member" | "invite" | "role" | "account" | "";

export type ChangeInfo = {
  area: ActivityArea;
  /** Lower-case past tense, read after the person's name: "edited sheet". */
  action: string;
  resourceType: ActivityResource;
  resourceId: string;
};

/** The three API route families that change data. */
export type ApiFamily = "app" | "estimates" | "admin";

/** What a page asks the trail for: one area, one record, or everything (the overview). */
export type ActivityScope =
  | { kind: "all" }
  | { kind: "area"; area: ActivityArea }
  | { kind: "resource"; resourceType: "sheet" | "estimate"; resourceId: string };

const WRITE = new Set(["POST", "PATCH", "PUT", "DELETE"]);

function change(area: ActivityArea, action: string, resourceType: ActivityResource = "", resourceId = ""): ChangeInfo {
  return { area, action, resourceType, resourceId };
}

function decoded(part: string | undefined): string {
  if (!part) return "";
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

/**
 * Describes a successful write to the API, or returns null when it is not a change people
 * need in a trail: signing in, price lookups, catalog crawls and other read-like posts.
 */
export function describeChange(family: ApiFamily, method: string, path: string[]): ChangeInfo | null {
  const verb = method.toUpperCase();
  if (!WRITE.has(verb)) return null;
  const [head, id, sub, subId] = path.map((part) => part ?? "");
  if (family === "estimates") return estimateChange(verb, path);
  if (family === "admin") {
    if (head === "roles" && path.length === 1 && verb === "POST") return change("admin", "created a role", "role");
    if (head === "roles" && id && verb === "PATCH") return change("admin", "updated a role", "role", decoded(id));
    if (head === "roles" && id && verb === "DELETE") return change("admin", "deleted a role", "role", decoded(id));
    if (head === "assignments" && path.length === 1 && verb === "POST") return change("admin", "assigned a role", "role");
    if (head === "assignments" && id && verb === "DELETE") return change("admin", "removed a role assignment", "role", decoded(id));
    return null;
  }

  // The main API: /api/<slug>.
  if (head === "auth") {
    if (id === "profile" && verb === "PATCH") return change("account", "updated your profile", "account");
    if (id === "password" && verb === "POST") return change("account", "changed your password", "account");
    return null;
  }
  if (head === "sheets") {
    if (path.length === 1 && verb === "POST") return change("sheets", "created sheet", "sheet");
    if (id === "template" && path.length === 2 && verb === "POST") return change("sheets", "created sheet from a template", "sheet");
    if (id === "import" && path.length === 2 && verb === "POST") return change("sheets", "imported sheet", "sheet");
    const sheetId = decoded(id);
    if (path.length === 2 && verb === "PATCH") return change("sheets", "edited sheet", "sheet", sheetId);
    if (path.length === 2 && verb === "DELETE") return change("sheets", "deleted sheet", "sheet", sheetId);
    if (sub === "clone" && verb === "POST") return change("sheets", "copied sheet", "sheet", sheetId);
    if (sub === "shares" && !subId && verb === "POST") return change("sheets", "shared sheet", "sheet", sheetId);
    if (sub === "shares" && subId && verb === "DELETE") return change("sheets", "stopped sharing sheet", "sheet", sheetId);
    if (sub === "links" && !subId && verb === "POST") return change("sheets", "created a read-only link for", "sheet", sheetId);
    if (sub === "links" && subId && verb === "DELETE") return change("sheets", "revoked a read-only link for", "sheet", sheetId);
    if (sub === "email" && subId === "send" && verb === "POST") return change("sheets", "emailed sheet", "sheet", sheetId);
    return null;
  }
  if (head === "customers") {
    if (path.length === 1 && verb === "POST") return change("customers", "added customer", "customer");
    if (path.length === 2 && verb === "PATCH") return change("customers", "updated customer", "customer", decoded(id));
    if (path.length === 2 && verb === "DELETE") return change("customers", "deleted customer", "customer", decoded(id));
    return null;
  }
  if (head === "teams") {
    if (path.length === 1 && verb === "POST") return change("teams", "created team", "team");
    const teamId = decoded(id);
    if (path.length === 2 && verb === "DELETE") return change("teams", "deleted team", "team", teamId);
    if (sub === "members") return change("teams", verb === "DELETE" ? "removed a member from team" : "added a member to team", "team", teamId);
    if (sub === "sheets") return change("teams", verb === "DELETE" ? "removed a sheet from team" : "added a sheet to team", "team", teamId);
    if (sub === "estimates") return change("teams", verb === "DELETE" ? "removed an estimate from team" : "added an estimate to team", "team", teamId);
    return null;
  }
  if (head === "capacity") {
    if (id === "requests" && path.length === 2 && verb === "POST") return change("capacity", "requested capacity", "capacity");
    if (id === "requests" && path.length === 3 && verb === "PATCH") return change("capacity", "updated capacity request", "capacity", decoded(sub));
    if (id === "requests" && path[3] === "transition" && verb === "POST") return change("capacity", "moved capacity request", "capacity", decoded(sub));
    if (id === "quotas" && verb === "POST") return change("capacity", "set a quota", "capacity");
    return null;
  }
  if (head === "feedback") {
    if (path.length === 1 && verb === "POST") return change("feedback", "sent feedback", "feedback");
    if (path.length === 2 && verb === "PATCH") return change("feedback", "triaged feedback", "feedback", decoded(id));
    return null;
  }
  if (head === "org") {
    if (path.length === 1 && verb === "PATCH") return change("organization", "renamed the organization");
    if (id === "leave" && verb === "POST") return change("organization", "left the organization", "member");
    if (id === "invites" && path.length === 2 && verb === "POST") return change("organization", "invited a new member", "invite");
    if (id === "invites" && path.length === 3 && verb === "DELETE") return change("organization", "revoked an invite", "invite", decoded(sub));
    if (id === "members" && path.length === 3 && verb === "PATCH") return change("organization", "changed the role of", "member", decoded(sub));
    if (id === "members" && path.length === 3 && verb === "DELETE") return change("organization", "removed member", "member", decoded(sub));
    return null;
  }
  if (head === "users") {
    if (path.length === 1 && verb === "POST") return change("organization", "created an account for", "member");
    if (path.length === 2 && verb === "DELETE") return change("organization", "deleted the account of", "member", decoded(id));
    if (sub === "reset-link" && verb === "POST") return change("organization", "issued a password reset link for", "member", decoded(id));
    return null;
  }
  return null;
}

function estimateChange(verb: string, path: string[]): ChangeInfo | null {
  const [head = "", action = "", grant = ""] = path;
  if (path.length === 0 && verb === "POST") return change("estimates", "added estimate", "estimate");
  if (head === "bulk" && path.length === 1 && verb === "POST") return change("estimates", "imported estimates", "estimate");
  if (head === "preview" || head === "template" || !head) return null;
  const id = decoded(head);
  if (action === "comments" && verb === "POST") return change("estimates", "commented on", "estimate", id);
  if (action === "comments" && verb === "DELETE") return change("estimates", "removed a comment on", "estimate", id);
  if (action === "refresh" && path[2] === "save" && verb === "POST") return change("estimates", "refreshed Azure pricing for", "estimate", id);
  if (action === "versions" && verb === "POST") return change("estimates", "uploaded a new version of", "estimate", id);
  if (action === "copy" && verb === "POST") return change("estimates", "copied estimate", "estimate", id);
  if (action === "archive" && verb === "POST") return change("estimates", "archived estimate", "estimate", id);
  if (action === "restore" && verb === "POST") return change("estimates", "restored estimate", "estimate", id);
  if (action === "delete" && verb === "POST") return change("estimates", "deleted estimate", "estimate", id);
  if (action === "transfer" && verb === "POST") return change("estimates", "transferred estimate", "estimate", id);
  if (action === "url") return change("estimates", verb === "DELETE" ? "cleared the costing URL of" : "set the costing URL of", "estimate", id);
  if (action === "grants" && !grant && verb === "POST") return change("estimates", "shared estimate", "estimate", id);
  if (action === "grants" && grant && verb === "PATCH") return change("estimates", "changed access to estimate", "estimate", id);
  if (action === "grants" && grant && verb === "DELETE") return change("estimates", "revoked access to estimate", "estimate", id);
  return null;
}

const SUBJECT_KEYS = ["sheet", "estimate", "customer", "team", "role", "request", "org", "organization", "user", "member"];
const NAME_KEYS = ["name", "title", "displayName", "username", "summary"];

/** A short, readable name for what changed, taken from the API's JSON answer. */
export function subjectFrom(body: unknown): { subject: string; id: string } {
  if (!body || typeof body !== "object") return { subject: "", id: "" };
  const record = body as Record<string, unknown>;
  for (const key of SUBJECT_KEYS) {
    const value = record[key];
    if (!value || typeof value !== "object" || Array.isArray(value)) continue;
    const inner = value as Record<string, unknown>;
    const id = typeof inner.id === "string" ? inner.id : "";
    for (const nameKey of NAME_KEYS) {
      const name = inner[nameKey];
      if (typeof name === "string" && name.trim()) return { subject: cleanSubject(name), id };
    }
    if (id) return { subject: "", id };
  }
  if (typeof record.id === "string") return { subject: "", id: record.id };
  return { subject: "", id: "" };
}

export function cleanSubject(raw: string): string {
  const flat = raw.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  return flat.length > 60 ? `${flat.slice(0, 59).trimEnd()}…` : flat;
}

/** Which slice of the trail a studio page shows. */
export function scopeForPath(pathname: string): ActivityScope | null {
  const parts = pathname.split("?")[0].split("/").filter(Boolean);
  const [first = "", second = ""] = parts;
  if (first === "s" && second) return { kind: "resource", resourceType: "sheet", resourceId: decoded(second) };
  if (first === "estimates" && second) return { kind: "resource", resourceType: "estimate", resourceId: decoded(second) };
  switch (first) {
    case "":
    case "overview":
    case "studio":
      return { kind: "all" };
    case "sheets":
      return { kind: "area", area: "sheets" };
    case "estimates":
      return { kind: "area", area: "estimates" };
    case "customers":
      return { kind: "area", area: "customers" };
    case "teams":
      return { kind: "area", area: "teams" };
    case "capacity":
      return { kind: "area", area: "capacity" };
    case "feedback":
      return { kind: "area", area: "feedback" };
    case "organization":
      return { kind: "area", area: "organization" };
    case "admin":
      return { kind: "area", area: "admin" };
    case "settings":
      return { kind: "area", area: "account" };
    default:
      return null;
  }
}

export function scopeToQuery(scope: ActivityScope): string {
  if (scope.kind === "all") return "scope=all";
  if (scope.kind === "area") return `scope=${scope.area}`;
  return `scope=${scope.resourceType}&id=${encodeURIComponent(scope.resourceId)}`;
}

const AREAS = new Set<ActivityArea>(["sheets", "estimates", "customers", "teams", "capacity", "feedback", "organization", "admin", "account"]);

export function scopeFromQuery(scope: string, id: string): ActivityScope | null {
  if (scope === "all") return { kind: "all" };
  if ((scope === "sheet" || scope === "estimate") && id && id.length <= 120) return { kind: "resource", resourceType: scope, resourceId: id };
  if (AREAS.has(scope as ActivityArea)) return { kind: "area", area: scope as ActivityArea };
  return null;
}

/** "just now", "5 min ago", "3 h ago", "2 days ago", or a date. */
export function timeAgo(iso: string, now = Date.now()): string {
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return "";
  const seconds = Math.max(0, Math.round((now - then) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days} ${days === 1 ? "day" : "days"} ago`;
  return new Date(then).toLocaleDateString(undefined, { day: "numeric", month: "short", year: new Date(then).getFullYear() === new Date(now).getFullYear() ? undefined : "numeric" });
}

const TRAILING_NOUNS: Record<string, string> = {
  sheet: "a sheet",
  estimate: "an estimate",
  customer: "a customer",
  team: "a team",
  "capacity request": "a capacity request",
  member: "a member",
};

/** The action and what it touched, ready to follow the person's name. */
export function activitySentence(action: string, subject: string, resourceType = ""): { action: string; subject: string } {
  if (subject) return { action, subject };
  for (const [noun, phrase] of Object.entries(TRAILING_NOUNS)) {
    if (action.endsWith(` ${noun}`)) return { action: `${action.slice(0, -noun.length)}${phrase}`, subject: "" };
  }
  if (/ (of|for)$/.test(action)) {
    const noun = resourceType === "sheet" ? "a sheet" : resourceType === "estimate" ? "an estimate" : "a member";
    return { action: `${action} ${noun}`, subject: "" };
  }
  return { action, subject: "" };
}
