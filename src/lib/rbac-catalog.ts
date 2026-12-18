export const PERMISSIONS = [
  "sheets:read",
  "sheets:create",
  "sheets:edit",
  "sheets:delete",
  "sheets:share",
  "sheets:export",
  "sheets:view_costing_url",
  "sheets:view_negotiated_pricing",
  "teams:manage",
  "customers:manage",
  "feedback:manage",
  "capacity:approve",
  "admin:manage_rbac",
  "admin:view_audit",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export const PERMISSION_LABELS: Record<Permission, string> = {
  "sheets:read": "Read costing sheets and saved estimates",
  "sheets:create": "Create costing sheets and saved estimates",
  "sheets:edit": "Edit costing sheets and saved estimates",
  "sheets:delete": "Delete costing sheets and saved estimates",
  "sheets:share": "Share costing sheets and saved estimates",
  "sheets:export": "Export costing sheets and saved estimates",
  "sheets:view_costing_url": "View Azure costing URLs",
  "sheets:view_negotiated_pricing": "View negotiated pricing",
  "teams:manage": "Manage teams",
  "customers:manage": "Manage customers and their commercial terms",
  "feedback:manage": "Review and triage user feedback",
  "capacity:approve": "Review, approve and fulfil capacity requests",
  "admin:manage_rbac": "Manage roles and assignments",
  "admin:view_audit": "View the audit log",
};

export const COSTING_OWNER_PERMISSIONS: Permission[] = [
  "sheets:read",
  "sheets:create",
  "sheets:edit",
  "sheets:delete",
  "sheets:share",
  "sheets:export",
  "sheets:view_costing_url",
  "sheets:view_negotiated_pricing",
];

export const RESOURCE_TYPES = ["workspace", "team", "sheet", "estimate"] as const;
export type ResourceType = (typeof RESOURCE_TYPES)[number];
export const SUBJECT_TYPES = ["user", "team"] as const;
export type SubjectType = (typeof SUBJECT_TYPES)[number];

export function isPermission(value: string): value is Permission {
  return (PERMISSIONS as readonly string[]).includes(value);
}

export function permissionList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String);
  if (typeof value !== "string" || value.length === 0) return [];
  const body = value.startsWith("{") && value.endsWith("}") ? value.slice(1, -1) : value;
  if (!body) return [];
  return body.split(",").map((item) => item.replace(/^"|"$/g, "").trim()).filter(Boolean);
}

export function cleanPermissions(values: unknown): Permission[] | null {
  if (!Array.isArray(values)) return null;
  const unique = [...new Set(values.map(String))];
  if (unique.some((item) => !isPermission(item))) return null;
  return unique as Permission[];
}

export function roleSlug(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

export function scrubAuditText(value: string): string {
  const text = value.trim();
  if (/https?:\/\//i.test(text) || /[$€£]\s?\d/.test(text) || /\b\d+\.\d{2,}\b/.test(text)) return "redacted";
  return text.slice(0, 120);
}

export type PermissionDecision = {
  isAdmin: boolean;
  resourcePermissions: readonly string[];
  matchedAssignmentPermissions: readonly string[];
  hasAnyAssignment: boolean;
  permission: string;
  resourceType?: string | null;
};

export function legacyWorkspacePermission(permission: string, resourceType?: string | null): boolean {
  const workspace = !resourceType || resourceType === "workspace";
  return workspace && (permission === "sheets:create" || permission === "teams:manage");
}

export function decidePermission(input: PermissionDecision): boolean {
  if (!isPermission(input.permission)) return false;
  if (input.isAdmin) return true;
  if (input.resourcePermissions.includes(input.permission)) return true;
  if (input.matchedAssignmentPermissions.includes(input.permission)) return true;
  if (!input.hasAnyAssignment && legacyWorkspacePermission(input.permission, input.resourceType)) return true;
  return false;
}
