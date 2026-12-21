import { CATALOG_ENTRY, CATALOG_PATH, CATALOG_TITLE } from "./catalog-links";

export type AppRole = "admin" | "member" | null;

/** `hint` explains the page in one line; it shows as the link's tooltip. */
export type NavItem = { href: string; entry?: string; label: string; hint?: string };
export type NavGroup = { label: string | null; items: NavItem[] };

/** The one action people come for most: a new what-if sheet. Studio is only its starting screen. */
export const NEW_ESTIMATE: NavItem = {
  href: "/studio",
  label: "New estimate",
  hint: "Start a what-if sheet from a sample architecture, a blank sheet, or a JSON file.",
};

/**
 * Workspace pages, grouped by what the person is doing:
 * the customer's own work first, then capacity, then reference material.
 */
export function appNavGroups(_role: AppRole): NavGroup[] {
  return [
    { label: null, items: [{ href: "/overview", label: "Overview", hint: "The chosen customer's costs, estimates and next steps." }] },
    {
      label: "Estimates",
      items: [
        { href: "/architectures", label: "Architecture library", hint: "Trace Azure traffic flows, explore 3D examples and link costs to services." },
        { href: "/calculator", label: "Cost modeling", hint: "Model Azure Calculator exports, explore a 3D design and cost business outcomes." },
        { href: "/estimates", label: "Calculator estimates", hint: "Keep Azure Pricing Calculator exports, preview eligible retail price changes and compare versions." },
        { href: "/sheets", label: "What-if sheets", hint: "Compare designs at Azure retail rates and review price changes before updating a sheet." },
        { href: "/studio/changes", label: "Change requests", hint: "Review the budget, scope and timeline of changes against a saved baseline." },
      ],
    },
    {
      label: "Capacity",
      items: [{ href: "/capacity", label: "Capacity requests", hint: "Ask for capacity on a VM size and region, and track approvals against quota." }],
    },
    {
      label: "AI & cost engines",
      items: [
        { href: "/ai", label: "AI costs", hint: "What an AI workload costs a month on Azure OpenAI, by model, with the ways to pay less." },
        { href: "/fabric", label: "Microsoft Fabric", hint: "Compare Fabric capacity, storage and Power BI licenses." },
        { href: "/avd", label: "AVD costing", hint: "Size session hosts and compare user access costs for Azure Virtual Desktop." },
        { href: "/engines", label: "Cost engines", hint: "How Meridian works out every figure: the calculator, list prices, growth, commitments, ROI and AI tokens." },
      ],
    },
    {
      label: "Reference",
      items: [
        { href: "/demo", label: "Product demo", hint: "Walk through a practice estimate from architecture to a shared quote." },
        { href: CATALOG_PATH, entry: CATALOG_ENTRY, label: CATALOG_TITLE, hint: "Compare Azure rates by region, unit and purchase option." },
        { href: "/compare", label: "Compare VM sizes", hint: "Compare two virtual machines, their specifications and regional rates." },
        { href: "/guide", label: "Pricing guide", hint: "How Azure charges, reservations and savings plans, with Microsoft Learn links." },
        { href: "/docs", label: "Documentation", hint: "How Meridian is built and how it works out every figure." },
      ],
    },
  ];
}

/** Workspace pages in sidebar order. */
export function appNav(role: AppRole): NavItem[] {
  return appNavGroups(role).flatMap((group) => group.items);
}

/** Account and administration, pinned to the bottom of the sidebar. */
export function accountNav(_role: AppRole, platformAdmin = false): NavItem[] {
  return [
    { href: "/audit", label: "Audit trail" },
    { href: "/feedback", label: "Feedback" },
    { href: "/customers", label: "Customers", hint: "Each customer's agreement, discount, currency and region, set once." },
    { href: "/organization", label: "Organization" },
    { href: "/admin", label: "Admin" },
    ...(platformAdmin ? [{ href: "/azure-resources", label: "Azure resources", hint: "Deployment details and Azure Monitor usage for Meridian." }] : []),
    { href: "/settings", label: "Settings" },
  ];
}

export function isNavActive(pathname: string, href: string): boolean {
  if (href === "/calculator" && pathname === "/studio/calculator") return true;
  if (href === "/studio") return pathname === "/studio";
  // An open sheet belongs to What-if sheets; VM size pages belong to the catalog.
  if (href === "/sheets") return pathname === "/sheets" || pathname.startsWith("/sheets/") || pathname.startsWith("/s/");
  if (href === CATALOG_PATH || href === CATALOG_ENTRY) return pathname === CATALOG_PATH || pathname === CATALOG_ENTRY || pathname.startsWith("/vm/");
  return pathname === href || pathname.startsWith(`${href}/`);
}
