import "server-only";

import { AsyncLocalStorage } from "node:async_hooks";

/**
 * The organization a request works in. Data functions read it with orgId() instead of
 * taking it as an argument, so a query cannot forget its tenant: orgId() throws when a
 * request did not enter an organization first.
 */
const scope = new AsyncLocalStorage<{ orgId: string; memo: Map<string, Promise<unknown>> }>();

export function runInOrg<T>(orgId: string, fn: () => T): T {
  if (!orgId) throw tenantError();
  return scope.run({ orgId, memo: new Map() }, fn);
}

/**
 * Runs `load` once per request and key, so repeated permission checks in one request share
 * a single database read. Outside a request it simply runs `load`.
 */
export function requestMemo<T>(key: string, load: () => Promise<T>): Promise<T> {
  const memo = scope.getStore()?.memo;
  if (!memo) return load();
  const found = memo.get(key) as Promise<T> | undefined;
  if (found) return found;
  const pending = load().catch((error: unknown) => {
    memo.delete(key);
    throw error;
  });
  memo.set(key, pending);
  return pending;
}

/** Forgets what this request has read, after it changes roles, assignments or memberships. */
export function clearRequestMemo(): void {
  scope.getStore()?.memo.clear();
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
