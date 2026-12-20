/** Keep old service bookmarks and their canonical URL stable. */
export const CATALOG_PATH = "/catalog";
export const CATALOG_ENTRY = "/pricing-by-service";
export const CATALOG_TITLE = "Azure Pricing by Service";
export const CATALOG_DESCRIPTION = "Choose a service, region and currency to compare Azure list prices, reservations and savings plans.";

export function catalogSelection(pathname: string, query: string, service: string, region: string, currency: string) {
  const params = new URLSearchParams();
  if (query.trim()) params.set("q", query.trim());
  if (service) params.set("service", service);
  params.set("region", region);
  params.set("currency", currency);
  const path = pathname === CATALOG_ENTRY ? CATALOG_ENTRY : CATALOG_PATH;
  return path + "?" + params.toString();
}
