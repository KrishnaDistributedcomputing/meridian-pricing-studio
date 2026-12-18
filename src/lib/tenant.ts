import "server-only";

import { AsyncLocalStorage } from "node:async_hooks";

/**
 * The organization a request works in. Data functions read it with orgId() instead of
 * taking it as an argument, so a query cannot forget its tenant: orgId() throws when a
 * request did not enter an organization first.
 */
const scope = new AsyncLocalStorage<{ orgId: string }>();

export function runInOrg<T>(orgId: string, fn: () => T): T {
  if (!orgId) throw tenantError();
  return scope.run({ orgId }, fn);
}

export function orgId(): string {
  const current = scope.getStore();
  if (!current?.orgId) throw tenantError();
  return current.orgId;
}

export function hasOrg(): boolean {
  return Boolean(scope.getStore()?.orgId);
}

function tenantError(): Error {
  const error = new Error("Choose an organization first.");
  (error as Error & { status: number }).status = 403;
  return error;
}
