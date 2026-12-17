import { describe, expect, it } from "vitest";
import { allowedOrigins, originAllowed, publicOrigin } from "./origin";

const prod = { NODE_ENV: "production" } as NodeJS.ProcessEnv;
const dev = { NODE_ENV: "development" } as NodeJS.ProcessEnv;

function post(url: string, headers: Record<string, string> = {}) {
  return new Request(url, { method: "POST", headers });
}

describe("public origin for emailed links", () => {
  it("uses APP_ORIGIN and ignores the request's Origin header", () => {
    const request = post("https://pricing.azuretools.wiki/api/auth/forgot-password", { origin: "https://evil.example" });
    expect(publicOrigin(request, { ...prod, APP_ORIGIN: "https://pricing.azuretools.wiki" })).toBe("https://pricing.azuretools.wiki");
  });

  it("falls back to the Vercel production domain, then to nothing in production", () => {
    const request = post("https://evil.example/api/auth/forgot-password", { origin: "https://evil.example", host: "evil.example" });
    expect(publicOrigin(request, { ...prod, VERCEL_PROJECT_PRODUCTION_URL: "pricing.azuretools.wiki" })).toBe("https://pricing.azuretools.wiki");
    expect(publicOrigin(request, prod)).toBe("");
    expect(publicOrigin(request, { ...prod, APP_ORIGIN: "https://evil.example/path" })).toBe("");
  });

  it("allows localhost only outside production", () => {
    const request = post("http://localhost:3000/api/auth/forgot-password");
    expect(publicOrigin(request, dev)).toBe("http://localhost:3000");
    expect(publicOrigin(request, prod)).toBe("");
    expect(publicOrigin(post("https://evil.example/x"), dev)).toBe("");
  });
});

describe("same-origin check for state-changing requests", () => {
  it("accepts the app's own origin and rejects any other", () => {
    const env = { ...prod, APP_ORIGIN: "https://pricing.azuretools.wiki" };
    const request = post("https://pricing.azuretools.wiki/api/auth/login", { host: "pricing.azuretools.wiki" });
    expect(originAllowed("https://pricing.azuretools.wiki", request, env)).toBe(true);
    expect(originAllowed("https://evil.example", request, env)).toBe(false);
    expect(originAllowed("https://pricing.azuretools.wiki.evil.example", request, env)).toBe(false);
    expect(originAllowed("null", request, env)).toBe(false);
    expect(originAllowed(null, request, env)).toBe(false);
  });

  it("accepts the forwarded host a proxy reports", () => {
    const request = post("http://internal:3000/api/sheets", { "x-forwarded-host": "preview.example.app", "x-forwarded-proto": "https" });
    expect(allowedOrigins(request, prod).has("https://preview.example.app")).toBe(true);
    expect(originAllowed("https://preview.example.app", request, prod)).toBe(true);
  });
});
