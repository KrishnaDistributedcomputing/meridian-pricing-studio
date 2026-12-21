import { timingSafeEqual } from "node:crypto";
import { listServices, refreshCatalog } from "@/lib/azure/catalog";
import { buildStatus, buildStep } from "@/lib/pricing-context/store";
import { refreshPriceCache } from "@/lib/azure/client";
import { prewarmCatalogPrices } from "@/lib/azure/resolve";
import { sendWeeklyReports } from "@/lib/weekly-report";
import { json } from "./http";

/** Vercel Cron: advances a pricing-context build, or starts one when the current one is a week old. */
export async function pricingContextCron(request: Request) {
  const secret = process.env.CRON_SECRET?.trim() ?? "";
  const given = request.headers.get("authorization") ?? "";
  if (!secret || !safeEqual(given, `Bearer ${secret}`)) return json({ error: "Not allowed." }, 401);
  // The daily job keeps both reference lists fresh: the catalog of services and products,
  // then the pricing context. Each gets part of the 60-second budget and resumes tomorrow.
  const catalog = await refreshCatalog(15, 20_000);
  const status = await buildStatus();
  const stale = !status.current || Date.now() - Date.parse(status.current.finishedAt) > 7 * 24 * 60 * 60 * 1000;
  const pricing = status.building || stale ? await buildStep(8, 28_000) : { skipped: "current" };
  return json({ ok: true, catalog, pricing });
}

/** Vercel Cron: re-fetches saved retail prices that are expiring, so people rarely wait on Microsoft. */
export async function priceRefreshCron(request: Request) {
  const secret = process.env.CRON_SECRET?.trim() ?? "";
  const given = request.headers.get("authorization") ?? "";
  if (!secret || !safeEqual(given, `Bearer ${secret}`)) return json({ error: "Not allowed." }, 401);
  const run = await refreshPriceCache({ budgetMs: 25_000, trigger: "cron" });
  // Then load the catalog's prices ahead of time, so opening a service doesn't wait on Microsoft.
  const services = (await listServices("")).services.map((service) => service.serviceName);
  const prewarm = await prewarmCatalogPrices(services, 25_000);
  // Mondays (UTC): the weekly summary for members who asked for it.
  const weekly = new Date().getUTCDay() === 1 ? await sendWeeklyReports().catch(() => null) : null;
  return json({ ok: true, run, prewarm, weekly });
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
