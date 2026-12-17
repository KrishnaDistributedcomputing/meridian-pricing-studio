import { createHash, createPublicKey, randomBytes, timingSafeEqual, verify } from "node:crypto";
import { cleanDisplayName, cleanEmail, usernameError } from "./account-policy";
import { safeNext } from "./safe-next";

type CryptoJsonWebKey = import("node:crypto").JsonWebKeyInput["key"];

export type OAuthProvider = "google" | "microsoft";

export const OAUTH_CALLBACK = {
  google: "/api/auth/callback/google",
  microsoft: "/api/auth/callback/microsoft",
} as const;

const TEN_MINUTES = 10 * 60 * 1000;

export type PendingOAuth = {
  provider: OAuthProvider;
  state: string;
  verifier: string;
  nonce: string;
  next: string;
  exp: number;
};

export function envValue(name: string): string {
  return process.env[name]?.trim() ?? "";
}

export function providerConfigured(provider: OAuthProvider): boolean {
  if (provider === "google") return Boolean(envValue("GOOGLE_CLIENT_ID") && envValue("GOOGLE_CLIENT_SECRET"));
  return Boolean(envValue("MICROSOFT_CLIENT_ID") && envValue("MICROSOFT_CLIENT_SECRET"));
}

export function providerStatus(): { google: boolean; microsoft: boolean } {
  return { google: providerConfigured("google"), microsoft: providerConfigured("microsoft") };
}

export function appOrigin(value?: string): string {
  const raw = value === undefined ? envValue("APP_ORIGIN") : value.trim();
  if (!raw) return "";
  try {
    const url = new URL(raw);
    if (url.username || url.password || url.pathname !== "/" || url.search || url.hash) return "";
    if (url.protocol === "https:") return url.origin;
    if (url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1")) return url.origin;
  } catch {
    return "";
  }
  return "";
}

export function microsoftTenant(): string {
  const raw = envValue("MICROSOFT_TENANT_ID") || "common";
  if (raw === "common" || raw === "organizations" || raw === "consumers") return raw;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw)) return raw;
  return "common";
}

export function callbackUrl(provider: OAuthProvider): string {
  const origin = appOrigin();
  return origin ? `${origin}${OAUTH_CALLBACK[provider]}` : "";
}

export function createCodeVerifier(): string {
  return randomBytes(32).toString("base64url");
}

export function codeChallenge(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

export function createPending(provider: OAuthProvider, next: string | null): PendingOAuth {
  return {
    provider,
    state: randomBytes(24).toString("base64url"),
    verifier: createCodeVerifier(),
    nonce: randomBytes(24).toString("base64url"),
    next: safeNext(next),
    exp: Date.now() + TEN_MINUTES,
  };
}

export function sealPending(pending: PendingOAuth): string {
  return Buffer.from(JSON.stringify(pending), "utf8").toString("base64url");
}

export function openPending(raw: string): PendingOAuth | null {
  if (!raw || raw.length > 2000) return null;
  try {
    const value = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as PendingOAuth;
    if (value.provider !== "google" && value.provider !== "microsoft") return null;
    if (!isToken(value.state) || !isToken(value.verifier) || !isToken(value.nonce)) return null;
    if (typeof value.exp !== "number" || value.exp < Date.now()) return null;
    if (typeof value.next !== "string") return null;
    return { ...value, next: safeNext(value.next) };
  } catch {
    return null;
  }
}

export function statesMatch(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length === 0 || a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function buildAuthorizeUrl(input: {
  provider: OAuthProvider;
  clientId: string;
  redirectUri: string;
  state: string;
  nonce: string;
  challenge: string;
  tenant?: string;
}): string {
  const params = new URLSearchParams({
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
    response_type: "code",
    scope: "openid email profile",
    state: input.state,
    nonce: input.nonce,
    code_challenge: input.challenge,
    code_challenge_method: "S256",
    prompt: "select_account",
  });
  if (input.provider === "google") {
    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  }
  const tenant = input.tenant || "common";
  return `https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/authorize?${params.toString()}`;
}

export function usernameFromEmail(email: string): string {
  const local = email.split("@")[0]?.toLowerCase().replace(/[^a-z0-9._-]/g, "") ?? "";
  let name = local.replace(/[._-]{2,}/g, "-").replace(/^[._-]+|[._-]+$/g, "");
  if (!/^[a-z]/.test(name)) name = `u${name}`;
  name = name.slice(0, 32).replace(/[._-]+$/g, "");
  if (usernameError(name)) {
    name = `user${createHash("sha256").update(email.toLowerCase()).digest("hex").slice(0, 8)}`;
  }
  return name;
}

export function googleIssuerOk(issuer: string): boolean {
  return issuer === "https://accounts.google.com" || issuer === "accounts.google.com";
}

export function verifyRs256Jwt(token: string, jwk: CryptoJsonWebKey): Record<string, unknown> {
  const parts = token.split(".");
  if (parts.length !== 3 || token.length > 8000) throw new Error("token");
  const header = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8")) as { alg?: string };
  if (header.alg !== "RS256") throw new Error("alg");
  const key = createPublicKey({ key: jwk, format: "jwk" });
  const signed = Buffer.from(`${parts[0]}.${parts[1]}`);
  const signature = Buffer.from(parts[2], "base64url");
  if (!verify("RSA-SHA256", signed, key, signature)) throw new Error("signature");
  const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as unknown;
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new Error("payload");
  return payload as Record<string, unknown>;
}

export function idTokenError(
  payload: Record<string, unknown>,
  checks: {
    audience: string;
    nonce: string;
    now?: number;
    issuer: (issuer: string, payload: Record<string, unknown>) => boolean;
  },
): string | null {
  const now = checks.now ?? Math.floor(Date.now() / 1000);
  const exp = Number(payload.exp);
  const iat = Number(payload.iat);
  if (!Number.isFinite(exp) || exp < now - 30) return "expired";
  if (!Number.isFinite(iat) || iat > now + 300) return "issued";
  const aud = payload.aud;
  const audiences = Array.isArray(aud) ? aud : [aud];
  if (!audiences.includes(checks.audience)) return "audience";
  if (!checks.issuer(String(payload.iss ?? ""), payload)) return "issuer";
  if (payload.nonce !== checks.nonce) return "nonce";
  if (typeof payload.sub !== "string" || payload.sub.length < 1 || payload.sub.length > 200) return "subject";
  return null;
}

function claimFlag(value: unknown): boolean {
  return value === true || value === "true" || value === 1 || value === "1";
}

export function identityFromClaims(provider: OAuthProvider, payload: Record<string, unknown>) {
  const subject = typeof payload.sub === "string" ? payload.sub : "";
  const emailRaw = typeof payload.email === "string" ? payload.email : "";
  const cleaned = cleanEmail(emailRaw);
  const email = cleaned.ok ? cleaned.email : "";
  const verified = claimFlag(payload.email_verified) || (provider === "microsoft" && claimFlag(payload.xms_edov));
  return {
    subject,
    email,
    emailVerified: Boolean(email) && verified,
    displayName: cleanDisplayName(typeof payload.name === "string" ? payload.name : ""),
  };
}

export type EmailMatch = { id: string; admin: boolean };

/**
 * Decides which local account a Google or Microsoft sign-in opens.
 * `emailMatches` must hold only accounts whose local email is verified. A sign-in attaches to an
 * existing account only when the provider verified the email, exactly one verified account uses it,
 * and that account is not an administrator. Anything else creates a new member account.
 */
export function linkDecision(input: {
  existingUserId: string | null;
  email: string;
  emailVerified: boolean;
  emailMatches: EmailMatch[];
}): { action: "use" | "attach" | "create"; userId?: string } {
  if (input.existingUserId) return { action: "use", userId: input.existingUserId };
  const [match] = input.emailMatches;
  if (input.email && input.emailVerified && input.emailMatches.length === 1 && match && !match.admin) {
    return { action: "attach", userId: match.id };
  }
  return { action: "create" };
}

export function microsoftIssuerOk(issuer: string, tenantId: string, configuredTenant: string): boolean {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tenantId)) return false;
  if (issuer !== `https://login.microsoftonline.com/${tenantId}/v2.0`) return false;
  if (configuredTenant === "common" || configuredTenant === "organizations" || configuredTenant === "consumers") return true;
  return configuredTenant.toLowerCase() === tenantId.toLowerCase();
}

function isToken(value: unknown): value is string {
  return typeof value === "string" && value.length >= 20 && value.length <= 200 && /^[A-Za-z0-9_-]+$/.test(value);
}
