import { appOrigin } from "./oauth-flow";

/**
 * The origin used in links that leave the app (password resets, shared quotes in email).
 * It never comes from request headers in production, because a client chooses those headers.
 * Order: APP_ORIGIN, then the Vercel production domain, then (outside production only) the request's own origin.
 */
export function publicOrigin(request?: Request, env: NodeJS.ProcessEnv = process.env): string {
  const configured = appOrigin(env.APP_ORIGIN);
  if (configured) return configured;
  const vercel = vercelOrigin(env.VERCEL_PROJECT_PRODUCTION_URL);
  if (vercel) return vercel;
  if (env.NODE_ENV === "production" || !request) return "";
  try {
    const url = new URL(request.url);
    if (url.hostname === "localhost" || url.hostname === "127.0.0.1") return url.origin;
  } catch {
    return "";
  }
  return "";
}

/**
 * Origins a state-changing request may come from: the configured public origin and the origin this request was sent to.
 */
export function allowedOrigins(request: Request, env: NodeJS.ProcessEnv = process.env): Set<string> {
  const allowed = new Set<string>();
  const configured = appOrigin(env.APP_ORIGIN);
  if (configured) allowed.add(configured);
  const vercel = vercelOrigin(env.VERCEL_PROJECT_PRODUCTION_URL);
  if (vercel) allowed.add(vercel);
  try {
    const url = new URL(request.url);
    allowed.add(url.origin);
    const host = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() || request.headers.get("host")?.trim();
    const proto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || url.protocol.replace(/:$/, "");
    if (host && (proto === "https" || proto === "http")) allowed.add(`${proto}://${host.toLowerCase()}`);
  } catch {
    // An unparsable request URL adds nothing.
  }
  return allowed;
}

export function originAllowed(origin: string | null, request: Request, env: NodeJS.ProcessEnv = process.env): boolean {
  if (!origin || origin === "null") return false;
  let normalized: string;
  try {
    normalized = new URL(origin).origin;
  } catch {
    return false;
  }
  return allowedOrigins(request, env).has(normalized);
}

function vercelOrigin(raw: string | undefined): string {
  const host = raw?.trim().toLowerCase() ?? "";
  if (!host || !/^[a-z0-9.-]+(:\d+)?$/.test(host)) return "";
  return `https://${host}`;
}
