import { catalogProgress, crawlCatalog, listProducts, listServices } from "@/lib/azure/catalog";
import type { SessionUser } from "@/lib/auth";
import { json, param } from "@/app/api/_shared/http";
import { organizationRoute } from "@/app/api/_shared/request";
import { guardRetail, catalogRates } from "@/app/api/_shared/retail";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const dispatch = organizationRoute("catalog", catalogRoute, publicRead);
export { dispatch as GET, dispatch as POST, dispatch as PATCH, dispatch as DELETE };

async function publicRead(request: Request, slug: string) {
  if (slug === "catalog" || slug === "catalog/services") return publicCatalog(request);
  if (slug === "catalog/products") return json({ products: await listProducts(param(request, "service"), param(request, "q")) });
  if (slug === "catalog/rates") return catalogRates(request);
  return json({ error: "Not found." }, 404);
}

async function catalogRoute(request: Request, user: SessionUser, slug: string) {
  if (slug === "catalog/crawl" && request.method === "POST") {
    const current = await catalogProgress();
    if (current.complete) return json(current);
    await guardRetail(user.id, "crawl");
    // About 35 pages make a full sweep; 12 a step finishes it in three steps, inside maxDuration.
    return json(await crawlCatalog(12, 45_000));
  }
  return json({ error: "Not found." }, 404);
}

async function publicCatalog(request: Request) {
  const listed = await listServices(param(request, "q"));
  const counts = new Map<string, number>();
  for (const service of listed.services) counts.set(service.serviceFamily, (counts.get(service.serviceFamily) ?? 0) + 1);
  const families = [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return json({ ...listed, families });
}
