import "server-only";

import { randomBytes } from "node:crypto";
import { usernameError } from "./account-policy";
import {
  clientKey,
  loginAvailable,
  openSession,
  rateLimit,
  readCookie,
  sessionCookie,
} from "./auth";
import { sql } from "./db";
import {
  appOrigin,
  buildAuthorizeUrl,
  callbackUrl,
  codeChallenge,
  createPending,
  envValue,
  identityFromClaims,
  idTokenError,
  linkDecision,
  microsoftIssuerOk,
  microsoftTenant,
  openPending,
  providerConfigured,
  providerStatus,
  sealPending,
  statesMatch,
  usernameFromEmail,
  verifyRs256Jwt,
  googleIssuerOk,
  type OAuthProvider,
} from "./oauth-flow";
import { hashPassword } from "./password";

export { providerStatus };

const OAUTH_COOKIE = "meridian_oauth";
const TEN_MINUTES = 10 * 60;

type CryptoJsonWebKey = import("node:crypto").JsonWebKeyInput["key"];
type Jwk = CryptoJsonWebKey & { kid?: string };
const jwksCache = new Map<string, { keys: Jwk[]; exp: number }>();

export async function beginOAuth(provider: OAuthProvider, request: Request): Promise<Response> {
  if (!(await rateLimit(`oauth-start:${clientKey(request)}`, 30, 60))) {
    return redirect("/login?sso=failed");
  }
  if (!providerConfigured(provider) || !callbackUrl(provider)) return redirect(`/login?sso=${provider}`);
  if (!(await loginAvailable())) return redirect("/login?sso=locked");
  const next = new URL(request.url).searchParams.get("next");
  const pending = createPending(provider, next);
  const authorize = buildAuthorizeUrl({
    provider,
    clientId: envValue(provider === "google" ? "GOOGLE_CLIENT_ID" : "MICROSOFT_CLIENT_ID"),
    redirectUri: callbackUrl(provider),
    state: pending.state,
    nonce: pending.nonce,
    challenge: codeChallenge(pending.verifier),
    tenant: provider === "microsoft" ? microsoftTenant() : undefined,
  });
  return redirect(authorize, [oauthCookie(sealPending(pending), request, TEN_MINUTES)]);
}

export async function completeOAuth(provider: OAuthProvider, request: Request): Promise<Response> {
  const clear = oauthCookie("", request, 0);
  try {
    if (!(await rateLimit(`oauth-callback:${clientKey(request)}`, 30, 60))) return redirect("/login?sso=failed", [clear]);
    if (!providerConfigured(provider) || !callbackUrl(provider)) return redirect(`/login?sso=${provider}`, [clear]);
    if (!(await loginAvailable())) return redirect("/login?sso=locked", [clear]);
    const url = new URL(request.url);
    const code = url.searchParams.get("code") ?? "";
    const state = url.searchParams.get("state") ?? "";
    if (url.searchParams.get("error") || !code || code.length > 2048 || !state) return redirect("/login?sso=failed", [clear]);
    const pending = openPending(readCookie(request, OAUTH_COOKIE));
    if (!pending || pending.provider !== provider || !statesMatch(pending.state, state)) return redirect("/login?sso=failed", [clear]);
    const tokens = await exchangeCode(provider, code, pending.verifier);
    const payload = await verifiedPayload(provider, tokens.idToken, pending.nonce);
    const claims = await claimsWithUserInfo(provider, tokens.accessToken, identityFromClaims(provider, payload));
    if (!claims.subject) return redirect("/login?sso=failed", [clear]);
    const userId = await linkOrCreate({ provider, ...claims });
    const session = await openSession(userId);
    return redirect(pending.next, [sessionCookie(session.token, request, session.maxAge), clear]);
  } catch {
    return redirect("/login?sso=failed", [clear]);
  }
}

async function exchangeCode(provider: OAuthProvider, code: string, verifier: string): Promise<{ idToken: string; accessToken: string }> {
  const body = new URLSearchParams({
    code,
    client_id: envValue(provider === "google" ? "GOOGLE_CLIENT_ID" : "MICROSOFT_CLIENT_ID"),
    client_secret: envValue(provider === "google" ? "GOOGLE_CLIENT_SECRET" : "MICROSOFT_CLIENT_SECRET"),
    redirect_uri: callbackUrl(provider),
    grant_type: "authorization_code",
    code_verifier: verifier,
  });
  const endpoint = provider === "google"
    ? "https://oauth2.googleapis.com/token"
    : `https://login.microsoftonline.com/${encodeURIComponent(microsoftTenant())}/oauth2/v2.0/token`;
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body,
    signal: AbortSignal.timeout(8000),
  });
  const text = await response.text();
  if (!response.ok || text.length > 20000) throw new Error("token");
  const data = JSON.parse(text) as { id_token?: string; access_token?: string };
  if (!data.id_token || data.id_token.length > 8000) throw new Error("token");
  return { idToken: data.id_token, accessToken: data.access_token ?? "" };
}

async function verifiedPayload(provider: OAuthProvider, idToken: string, nonce: string): Promise<Record<string, unknown>> {
  const header = JSON.parse(Buffer.from(idToken.split(".")[0] ?? "", "base64url").toString("utf8")) as { kid?: string; alg?: string };
  if (header.alg !== "RS256" || !header.kid) throw new Error("token");
  const jwksUrl = provider === "google"
    ? "https://www.googleapis.com/oauth2/v3/certs"
    : `https://login.microsoftonline.com/${encodeURIComponent(microsoftTenant())}/discovery/v2.0/keys`;
  let jwk = (await loadJwks(jwksUrl)).find((key) => key.kid === header.kid);
  if (!jwk) {
    jwksCache.delete(jwksUrl);
    jwk = (await loadJwks(jwksUrl)).find((key) => key.kid === header.kid);
  }
  if (!jwk) throw new Error("jwks");
  const payload = verifyRs256Jwt(idToken, jwk);
  const audience = envValue(provider === "google" ? "GOOGLE_CLIENT_ID" : "MICROSOFT_CLIENT_ID");
  const tenant = microsoftTenant();
  const error = idTokenError(payload, {
    audience,
    nonce,
    issuer: (issuer, claims) => provider === "google"
      ? googleIssuerOk(issuer)
      : microsoftIssuerOk(issuer, String(claims.tid ?? ""), tenant),
  });
  if (error) throw new Error(error);
  return payload;
}

async function loadJwks(url: string): Promise<Jwk[]> {
  const hit = jwksCache.get(url);
  if (hit && hit.exp > Date.now()) return hit.keys;
  const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error("jwks");
  const text = await response.text();
  if (text.length > 200_000) throw new Error("jwks");
  const data = JSON.parse(text) as { keys?: Jwk[] };
  const keys = (data.keys ?? []).filter((key) => key.kty === "RSA" && key.kid);
  jwksCache.set(url, { keys, exp: Date.now() + 60 * 60 * 1000 });
  return keys;
}

async function claimsWithUserInfo(
  provider: OAuthProvider,
  accessToken: string,
  claims: ReturnType<typeof identityFromClaims>,
) {
  if (claims.email || !accessToken || accessToken.length > 4000) return claims;
  const url = provider === "google"
    ? "https://openidconnect.googleapis.com/v1/userinfo"
    : "https://graph.microsoft.com/oidc/userinfo";
  try {
    const response = await fetch(url, {
      headers: { authorization: `Bearer ${accessToken}`, accept: "application/json" },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return claims;
    const text = await response.text();
    if (text.length > 20000) return claims;
    const info = JSON.parse(text) as Record<string, unknown>;
    return identityFromClaims(provider, {
      sub: claims.subject,
      email: info.email,
      email_verified: info.email_verified,
      xms_edov: info.xms_edov,
      name: claims.displayName || info.name,
    });
  } catch {
    return claims;
  }
}

async function linkOrCreate(input: {
  provider: OAuthProvider;
  subject: string;
  email: string;
  emailVerified: boolean;
  displayName: string;
}): Promise<string> {
  const existing = await sql<{ user_id: string }>(
    "select user_id from oauth_identities where provider = $1 and provider_subject = $2",
    [input.provider, input.subject],
  );
  const matches = input.email && input.emailVerified
    ? await sql<{ id: string; role: string }>(
        "select id, role from users where email = $1 and email <> '' and email_verified = true",
        [input.email],
      )
    : [];
  const decision = linkDecision({
    existingUserId: existing[0]?.user_id ?? null,
    email: input.email,
    emailVerified: input.emailVerified,
    emailMatches: matches.map((row) => ({ id: row.id, admin: row.role === "admin" })),
  });
  const created = decision.action === "create";
  const userId = decision.userId ?? await createMember(
    usernameFromEmail(input.email || `${input.provider}.${input.subject}`),
    input.email,
    input.displayName,
    input.emailVerified,
  );
  if (decision.action === "use") return userId;
  return rememberIdentity(userId, created, input);
}

async function createMember(base: string, email: string, displayName: string, emailVerified: boolean): Promise<string> {
  const passwordHash = await hashPassword(randomBytes(32).toString("base64url"));
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const suffix = attempt === 0 ? "" : randomBytes(2).toString("hex");
    const username = `${base.slice(0, 32 - suffix.length)}${suffix}`;
    if (usernameError(username)) continue;
    const id = randomBytes(16).toString("hex");
    try {
      await sql(
        `insert into users (id, username, password_hash, display_name, email, email_verified, role)
         values ($1, $2, $3, $4, $5, $6, 'member')`,
        [id, username, passwordHash, displayName, email, Boolean(email) && emailVerified],
      );
      return id;
    } catch {
      continue;
    }
  }
  throw new Error("account");
}

async function rememberIdentity(
  userId: string,
  created: boolean,
  input: { provider: OAuthProvider; subject: string; email: string; displayName: string },
): Promise<string> {
  try {
    await sql(
      `insert into oauth_identities (id, user_id, provider, provider_subject, email, display_name)
       values ($1, $2, $3, $4, $5, $6)`,
      [randomBytes(16).toString("hex"), userId, input.provider, input.subject, input.email, input.displayName],
    );
    return userId;
  } catch {
    const rows = await sql<{ user_id: string }>(
      "select user_id from oauth_identities where provider = $1 and provider_subject = $2",
      [input.provider, input.subject],
    );
    if (created) {
      await sql("delete from users where id = $1 and not exists (select 1 from oauth_identities where user_id = $1)", [userId]);
    }
    if (rows[0]) return rows[0].user_id;
    throw new Error("identity");
  }
}

function redirect(location: string, cookies: string[] = []): Response {
  const headers = new Headers({ location, "cache-control": "no-store" });
  for (const cookie of cookies) headers.append("set-cookie", cookie);
  return new Response(null, { status: 302, headers });
}

function oauthCookie(value: string, request: Request, maxAge: number): string {
  const parts = [`${OAUTH_COOKIE}=${encodeURIComponent(value)}`, "HttpOnly", "SameSite=Lax", "Path=/", `Max-Age=${maxAge}`];
  const forwarded = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const secure = forwarded ? forwarded === "https" : request.url.startsWith("https:");
  if (secure) parts.push("Secure");
  return parts.join("; ");
}
