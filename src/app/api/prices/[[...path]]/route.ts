import { priceCacheStats, priceRefreshRuns, refreshPriceCache, retailFailureMessage } from "@/lib/azure/client";
import { quoteDrafts, unitsPerUsd, type WorkDraft } from "@/lib/azure/resolve";
import { clientKey, rateLimit, type SessionUser } from "@/lib/auth";
import { CURRENCIES } from "@/lib/pricing/types";
import { currencyOf, readBody, json, param } from "@/app/api/_shared/http";
import { organizationRoute } from "@/app/api/_shared/request";
import { guardRetail, catalogRates } from "@/app/api/_shared/retail";
import { priceRefreshCron } from "@/app/api/_shared/cron";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const dispatch = organizationRoute("prices", pricesRoute, publicRead);
export { dispatch as GET, dispatch as POST, dispatch as PATCH, dispatch as DELETE };

async function publicRead(request: Request, slug: string) {
  if (slug === "prices/display-fx" && request.method === "GET") {
    const from = CURRENCIES.find(c => c === param(request, "from"));
    const to = CURRENCIES.find(c => c === param(request, "to"));
    if (!from || !to || from === to) return json({ error: "Choose two different supported currencies." }, 400);
    if (!await rateLimit(`display-fx:${clientKey(request)}`, 30, 60)) return json({error:"Wait a minute before comparing rates again."}, 429);
    const pair = await Promise.all([unitsPerUsd(from), unitsPerUsd(to)]);
    const rate = pair[1].unitsPerUsd / pair[0].unitsPerUsd;
    const fetchedAt = pair.flatMap(item => item.fetchedAt ? [item.fetchedAt] : []).sort()[0];
    if (pair.some(item => item.source === "unavailable" || (item.source === "live" && !item.fetchedAt)) ||
        !Number.isFinite(Date.parse(fetchedAt)) || !Number.isFinite(rate) || rate <= 0) {
      return json({error:"Retail conversion unavailable."}, 503);
    }
    return json({from, to, rate, fetchedAt});
  }
  if (slug === "prices" || slug === "prices/search") return catalogRates(request);
  if (slug === "prices/refresh/cron" && request.method === "GET") return priceRefreshCron(request);
  return null;
}

async function pricesRoute(request: Request, user: SessionUser, slug: string) {
  if (slug === "prices/refresh") {
    // Saved retail prices are shared by every organization, so only platform administrators manage them.
    if (!user.platformAdmin) return json({ error: "Only platform administrators can refresh saved prices." }, 403);
    if (request.method === "GET") {
      const [stats, runs] = await Promise.all([priceCacheStats(), priceRefreshRuns(5)]);
      return json({ stats, runs });
    }
    if (request.method === "POST") {
      if (!(await rateLimit(`price-refresh:${user.id}`, 6, 60 * 60))) return json({ error: "Prices were refreshed several times just now. Wait a while." }, 429);
      return json({ run: await refreshPriceCache({ budgetMs: 40_000, trigger: "manual" }) });
    }
  }
  if (slug === "prices/quote" && request.method === "POST") {
    await guardRetail(user.id, "quote");
    return quote(request);
  }
  if (slug === "prices/fx") {
    await guardRetail(user.id, "lookup");
    return json(await unitsPerUsd(param(request, "currency") || "USD"));
  }
  return json({ error: "Not found." }, 404);
}

async function quote(request: Request) {
  const body = await readBody(request);
  const currency = currencyOf(body);
  const drafts = Array.isArray((body as { drafts?: unknown }).drafts) ? ((body as { drafts: WorkDraft[] }).drafts.slice(0, 80) as WorkDraft[]) : [];
  try {
    return json(await quoteDrafts(drafts, currency));
  } catch (error) {
    return json({ error: retailFailureMessage(error), lines: [], warnings: [retailFailureMessage(error)] }, 200);
  }
}
