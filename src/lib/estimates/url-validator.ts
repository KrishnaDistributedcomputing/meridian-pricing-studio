export type UrlCheck =
  | { ok: true; blank: true }
  | { ok: true; blank: false; url: string }
  | { ok: false; error: string };

const HOSTS = new Set(["azure.microsoft.com", "www.azure.microsoft.com", "azure.com", "www.azure.com"]);

export function validateCostingUrl(input: string): UrlCheck {
  const url = input.trim();
  if (!url) return { ok: true, blank: true };
  if (/^http:\/\//i.test(url)) return { ok: false, error: "Azure costing links have to start with https." };
  if (url.includes("@") && /^[a-z][a-z0-9+.-]*:\/\//i.test(url) && url.split("://")[1]?.includes("@")) {
    return { ok: false, error: "Remove the username and password from the costing link." };
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { ok: false, error: "That costing link is not a valid URL." };
  }
  if (parsed.protocol !== "https:") return { ok: false, error: "Azure costing links have to start with https." };
  if (parsed.username || parsed.password) return { ok: false, error: "Remove the username and password from the costing link." };
  if (!HOSTS.has(parsed.hostname.toLowerCase())) {
    return { ok: false, error: "Paste a link from the Azure Pricing Calculator." };
  }
  const path = parsed.pathname.toLowerCase();
  if (/^\/e\/[^/]+/.test(path)) return { ok: true, blank: false, url };
  if (!path.includes("/pricing/calculator")) {
    return { ok: false, error: "Paste a Pricing Calculator share link, not a general Azure page." };
  }
  const bareQuery = parsed.search === "" || parsed.search === "?";
  const bareHash = parsed.hash === "" || parsed.hash === "#";
  const extraPath = /\/pricing\/calculator\/.+/.test(path);
  if (bareQuery && bareHash && !extraPath) {
    return { ok: false, error: "That is the calculator home page. In Azure, choose Share and copy the link." };
  }
  return { ok: true, blank: false, url };
}
