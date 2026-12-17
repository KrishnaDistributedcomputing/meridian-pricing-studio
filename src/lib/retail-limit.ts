export const RETAIL_LIMITS = {
  crawl: { limit: 3, windowSec: 60 * 60, message: "Catalog refresh is limited. Wait before starting another." },
  quote: { limit: 20, windowSec: 60, message: "Too many price quotes. Wait a minute." },
  lookup: { limit: 40, windowSec: 60, message: "Too many retail price lookups. Wait a minute." },
} as const;

export type RetailAction = keyof typeof RETAIL_LIMITS;
