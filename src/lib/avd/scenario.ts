import { REGIONS } from "../azure/regions";
import { MONTH, type Configuration, type Plan, type Pool } from "./model";

// V1 is positional. Keep these orders stable. Only user-editable settings may
// enter a link or the per-tab draft, never an Azure rate card or user metadata.
const poolFields = ["users", "peak", "density", "spare", "business", "baseline", "profile"] as const;
const counts = ["licensed", "active", "desktops"] as const;
const amounts = [
  "licence", "network", "logs", "security", "backup", "identity", "support", "setup",
  "extraNetwork", "extraSecurity", "audit", "governance", "recovery",
] as const;
const options: Plan[] = ["payg", "baseline", "fleet", "savings"];

export const avdSettingsPrefix = "#avd=";
export const isAvdRegion = (id: string) => REGIONS.some(region => region.id === id && id !== "global");

export function encodeAvdSettings(c: Configuration): string {
  return avdSettingsPrefix + [
    "1", c.plan, c.v2 ? 1 : 0,
    ...poolFields.map(key => c.internal[key]), ...poolFields.map(key => c.external[key]),
    ...counts.map(key => c[key]), ...amounts.map(key => c[key]), c.reserve,
  ].join(",");
}

export function decodeAvdSettings(hash: string): Configuration | null {
  if (hash.length > 300 || !hash.startsWith(avdSettingsPrefix)) return null;
  const [version, planName, storage, ...values] = hash.slice(avdSettingsPrefix.length).split(",");
  const plan = options.find(option => option === planName);
  if (version !== "1" || !plan || (storage !== "0" && storage !== "1")) return null;
  if (values.length !== poolFields.length * 2 + counts.length + amounts.length + 1) return null;
  let index = 0;
  let valid = true;
  function read(max: number, min = 0, decimal = false) {
    const raw = values[index++];
    const n = Number(raw);
    if (raw !== String(n) || !Number.isFinite(n) || n < min || n > max
      || (decimal ? Number(n.toFixed(2)) !== n : !Number.isInteger(n))) valid = false;
    return n;
  }
  // Preserve requested counts when a pool shrinks. priceAvd applies the same
  // dynamic caps as the editor, including when a pool is temporarily off.
  const pool = (): Pool => ({
    users: read(1000), peak: read(1000), density: read(100, 1), spare: read(500),
    business: read(MONTH), baseline: read(1500), profile: read(100, 1),
  });
  const internal = pool(), external = pool();
  const licensed = read(1000), active = read(1000), desktops = read(1000);
  const costs = {} as Record<typeof amounts[number], number>;
  for (const key of amounts) costs[key] = read(1000000, 0, true);
  const reserve = read(100, 0, true);
  return valid ? { internal, external, licensed, active, desktops, ...costs, reserve, plan, v2: storage === "1" } : null;
}

export function avdSettingsUrl(origin: string, region: string, hash: string) {
  if (!isAvdRegion(region) || !decodeAvdSettings(hash)) return null;
  const url = new URL("/avd", origin);
  url.searchParams.set("region", region);
  url.hash = hash;
  return url.href;
}
