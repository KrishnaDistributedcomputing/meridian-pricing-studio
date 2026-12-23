import { createHash, generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import { describe, expect, it } from "vitest";
import { RETAIL_LIMITS } from "./retail-limit";
import {
  appOrigin,
  buildAuthorizeUrl,
  codeChallenge,
  createPending,
  googleIssuerOk,
  identityFromClaims,
  idTokenError,
  linkDecision,
  microsoftIssuerOk,
  microsoftTenant,
  openPending,
  providerStatus,
  sealPending,
  statesMatch,
  usernameFromEmail,
  verifyRs256Jwt,
} from "./oauth-flow";

type CryptoJsonWebKey = import("node:crypto").JsonWebKeyInput["key"];

describe("oauth flow", () => {
  it("preserves the selected public page or explicit workspace destination after provider sign-in", () => {
    for (const provider of ["google", "microsoft"] as const) {
      for (const next of [null, "/", "/?model=expressroute#cost-models", "/estimates", "/assistant?example=avd"]) {
        const pending = createPending(provider, next);
        expect(openPending(sealPending(pending))?.next).toBe(next ?? "/");
      }
    }
  });

  it("builds a PKCE authorize URL and a sealed state cookie", () => {
    const pending = createPending("google", "https://evil.example");
    expect(pending.next).toBe("/");
    expect(codeChallenge(pending.verifier)).toBe(createHash("sha256").update(pending.verifier).digest("base64url"));
    const opened = openPending(sealPending(pending));
    expect(opened?.state).toBe(pending.state);
    expect(statesMatch(pending.state, pending.state)).toBe(true);
    expect(statesMatch(pending.state, `${pending.state}x`)).toBe(false);
    const url = new URL(buildAuthorizeUrl({
      provider: "google",
      clientId: "google-client",
      redirectUri: "https://pricing.azuretools.wiki/api/auth/callback/google",
      state: pending.state,
      nonce: pending.nonce,
      challenge: codeChallenge(pending.verifier),
    }));
    expect(url.origin).toBe("https://accounts.google.com");
    expect(url.searchParams.get("scope")).toBe("openid email profile");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("redirect_uri")).toBe("https://pricing.azuretools.wiki/api/auth/callback/google");
    expect(url.search).not.toContain("client_secret");
    const microsoft = new URL(buildAuthorizeUrl({
      provider: "microsoft",
      clientId: "ms-client",
      redirectUri: "https://pricing.azuretools.wiki/api/auth/callback/microsoft",
      state: pending.state,
      nonce: pending.nonce,
      challenge: "challenge",
      tenant: "common",
    }));
    expect(microsoft.pathname).toBe("/common/oauth2/v2.0/authorize");
  });

  it("verifies an RS256 id token and links a verified email", () => {
    const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const jwk = publicKey.export({ format: "jwk" }) as CryptoJsonWebKey;
    const now = 1_700_000_000;
    const payload = {
      iss: "https://accounts.google.com",
      aud: "google-client",
      exp: now + 600,
      iat: now,
      nonce: "nonce-value-0123456789",
      sub: "google-subject",
      email: "Alex@Example.com",
      email_verified: true,
      name: "Alex Chen",
    };
    const token = signedJwt(payload, privateKey);
    const claims = verifyRs256Jwt(token, jwk);
    expect(idTokenError(claims, { audience: "google-client", nonce: payload.nonce, now, issuer: (issuer) => googleIssuerOk(issuer) })).toBeNull();
    expect(idTokenError(claims, { audience: "other", nonce: payload.nonce, now, issuer: (issuer) => googleIssuerOk(issuer) })).toBe("audience");
    const none = `${Buffer.from(JSON.stringify({ alg: "none", kid: "test" })).toString("base64url")}.${token.split(".")[1]}.`;
    expect(() => verifyRs256Jwt(none, jwk)).toThrow();
    const identity = identityFromClaims("google", claims);
    expect(identity.email).toBe("alex@example.com");
    expect(identity.emailVerified).toBe(true);
    const member = { id: "user-1", admin: false };
    expect(linkDecision({ existingUserId: null, email: identity.email, emailVerified: true, emailMatches: [member] })).toEqual({ action: "attach", userId: "user-1" });
    expect(linkDecision({ existingUserId: null, email: identity.email, emailVerified: false, emailMatches: [member] }).action).toBe("create");
    expect(identityFromClaims("microsoft", { sub: "ms", preferred_username: "a@b.co", name: "A" }).email).toBe("");
    expect(identityFromClaims("microsoft", { sub: "ms", email: "a@b.co" }).emailVerified).toBe(false);
    expect(identityFromClaims("microsoft", { sub: "ms", email: "a@b.co", email_verified: true }).emailVerified).toBe(true);
    expect(identityFromClaims("microsoft", { sub: "ms", email: "a@b.co", xms_edov: true }).emailVerified).toBe(true);
    expect(identityFromClaims("microsoft", { sub: "ms", email: "a@b.co", xms_edov: "1" }).emailVerified).toBe(true);
    expect(linkDecision({ existingUserId: "user-9", email: "a@b.co", emailVerified: false, emailMatches: [{ id: "user-1", admin: false }] })).toEqual({ action: "use", userId: "user-9" });
    const tenant = "11111111-1111-1111-1111-111111111111";
    expect(microsoftIssuerOk(`https://login.microsoftonline.com/${tenant}/v2.0`, tenant, "common")).toBe(true);
    expect(microsoftIssuerOk("https://login.microsoftonline.com/common/v2.0", tenant, "common")).toBe(false);
    expect(usernameFromEmail("admin@example.com")).toMatch(/^user[0-9a-f]{8}$/);
    expect(usernameFromEmail("alex.chen@example.com")).toBe("alex.chen");
  });

  it("never attaches a sign-in to an administrator or an ambiguous email", () => {
    const base = { existingUserId: null, email: "alex@example.com", emailVerified: true };
    expect(linkDecision({ ...base, emailMatches: [] }).action).toBe("create");
    expect(linkDecision({ ...base, emailMatches: [{ id: "admin-1", admin: true }] }).action).toBe("create");
    expect(linkDecision({ ...base, emailMatches: [{ id: "a", admin: false }, { id: "b", admin: false }] }).action).toBe("create");
    expect(linkDecision({ ...base, email: "", emailMatches: [{ id: "a", admin: false }] }).action).toBe("create");
  });

  it("reports providers from client id and secret only", () => {
    const previous = {
      googleId: process.env.GOOGLE_CLIENT_ID,
      googleSecret: process.env.GOOGLE_CLIENT_SECRET,
      microsoftId: process.env.MICROSOFT_CLIENT_ID,
      microsoftSecret: process.env.MICROSOFT_CLIENT_SECRET,
      tenant: process.env.MICROSOFT_TENANT_ID,
      origin: process.env.APP_ORIGIN,
    };
    process.env.GOOGLE_CLIENT_ID = "id";
    process.env.GOOGLE_CLIENT_SECRET = "secret";
    delete process.env.MICROSOFT_CLIENT_ID;
    delete process.env.MICROSOFT_CLIENT_SECRET;
    delete process.env.MICROSOFT_TENANT_ID;
    process.env.APP_ORIGIN = "https://price-studio.apps.grok.bot";
    expect(providerStatus()).toEqual({ google: true, microsoft: false });
    expect(microsoftTenant()).toBe("common");
    expect(appOrigin()).toBe("https://price-studio.apps.grok.bot");
    process.env.APP_ORIGIN = "https://pricing.azuretools.wiki/login";
    expect(appOrigin()).toBe("");
    process.env.MICROSOFT_TENANT_ID = "not a tenant";
    expect(microsoftTenant()).toBe("common");
    restore("GOOGLE_CLIENT_ID", previous.googleId);
    restore("GOOGLE_CLIENT_SECRET", previous.googleSecret);
    restore("MICROSOFT_CLIENT_ID", previous.microsoftId);
    restore("MICROSOFT_CLIENT_SECRET", previous.microsoftSecret);
    restore("MICROSOFT_TENANT_ID", previous.tenant);
    restore("APP_ORIGIN", previous.origin);
  });
});

describe("retail limits", () => {
  it("caps crawl more tightly than a price lookup", () => {
    expect(RETAIL_LIMITS.crawl.limit).toBeLessThan(RETAIL_LIMITS.lookup.limit);
    expect(RETAIL_LIMITS.crawl.windowSec).toBeGreaterThanOrEqual(60 * 60);
    expect(RETAIL_LIMITS.quote.limit).toBeLessThanOrEqual(20);
  });
});

function signedJwt(payload: Record<string, unknown>, privateKey: KeyObject): string {
  const header = Buffer.from(JSON.stringify({ alg: "RS256", kid: "test" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = sign("RSA-SHA256", Buffer.from(`${header}.${body}`), privateKey).toString("base64url");
  return `${header}.${body}.${signature}`;
}

function restore(name: string, value: string | undefined) {
  if (value == null) delete process.env[name];
  else process.env[name] = value;
}
