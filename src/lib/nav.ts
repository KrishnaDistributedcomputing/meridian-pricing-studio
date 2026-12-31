import { CATALOG_ENTRY, CATALOG_PATH, CATALOG_TITLE } from "./catalog-links";

export type AppRole = "admin" | "member" | null;

/** `hint` explains the page in one line; it shows as the link's tooltip. */
export type NavItem = { href: string; entry?: string; label: string; hint?: string };
export type NavGroup = { label: string | null; items: NavItem[] };

/** The one action people come for most: a new quote. Studio is only its starting screen. */
export const NEW_ESTIMATE: NavItem = {
  href: "/studio",
  label: "New estimate",
  hint: "Start with a sample architecture, a blank estimate or a JSON file.",
};

/** One order and one set of service links across public and workspace pages. */
export function appNavGroups(_role: AppRole): NavGroup[] {
  return [
    {
      label: "Explore",
      items: [
        { href: "/#cost-models", label: "Cost models", hint: "Choose a workload and adjust its usage and region." },
        { href: "/architectures", label: "Architecture library", hint: "Trace Azure traffic flows, explore 3D examples and link costs to services." },
        { href: "/about", entry: "/about#how-it-works", label: "How Meridian works", hint: "Explore traffic flows and follow the seven costing steps." },
        { href: "/demo", label: "Product demo", hint: "Walk through a practice estimate from architecture to a shared quote." },
      ],
    },
    {
      label: "Estimates",
      items: [
        { href: "/estimates", label: "Calculator estimates", hint: "Upload new exports from Azure Pricing Calculator and compare saved versions." },
        { href: "/overview", label: "Overview", hint: "Review uploaded costs and saved sheets by customer." },
        { href: "/calculator", label: "Cost modeling", hint: "Model Azure Calculator exports, explore a 3D design and cost business outcomes." },
        { href: "/assistant", label: "Ask Meridian", hint: "Describe an Azure workload to draft costs, a design and a deployment plan." },
      ],
    },
    {
      label: "FinOps",
      items: [
        { href: "/finops", label: "Estimate to actuals", hint: "Compare saved estimate baselines with tagged Azure spend and review variance drivers." },
      ],
    },
    {
      label: "Azure prices",
      items: [
        { href: CATALOG_PATH, entry: CATALOG_ENTRY, label: CATALOG_TITLE, hint: "Compare Azure rates by region, unit and purchase option." },
        { href: "/compare", label: "Compare VM sizes", hint: "Compare two virtual machines, their specifications and regional rates." },
      ],
    },
    {
      label: "Workload calculators",
      items: [
        { href: "/ai", label: "AI costs", hint: "What an AI workload costs a month on Azure OpenAI, by model, with the ways to pay less." },
        { href: "/fabric", label: "Microsoft Fabric", hint: "Compare Fabric capacity, storage and Power BI licenses." },
        { href: "/avd", label: "AVD costing", hint: "Size session hosts and compare user access costs for Azure Virtual Desktop." },
        { href: "/engines", label: "Cost engines", hint: "How Meridian works out every figure: the calculator, list prices, growth, commitments, ROI and AI tokens." },
      ],
    },
    {
      label: "Planning",
      items: [
        { href: "/studio/changes", label: "Change requests", hint: "Review the budget, scope and timeline of changes against a saved baseline." },
        { href: "/capacity", label: "Capacity requests", hint: "Ask for capacity on a VM size and region, and track approvals against quota." },
        { href: "/agents", label: "Connect an agent", hint: "Connect an MCP client and test the public planning tools." },
      ],
    },
    {
      label: "Guides & help",
      items: [
        { href: "/guide", label: "Pricing guide", hint: "How Azure charges, reservations and savings plans, with Microsoft Learn links." },
        { href: "/docs", label: "Documentation", hint: "How Meridian is built and how it works out every figure." },
      ],
    },
  ];
}

export const HOME: NavItem = { href: "/", label: "Home", hint: "Meridian home" };

// Keep personal records and request queues out of the guest menu.
export function publicNavGroups(signedIn: boolean): NavGroup[] {
  const personal = new Set(["/estimates", "/overview", "/studio/changes", "/capacity", "/finops"]);
  return appNavGroups(null).map(group => ({
    ...group,
    items: group.items.filter(link => signedIn || !personal.has(link.href)),
  }));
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

/** Keep the review sidebar short. Every other authorized link stays in More tools. */
export function estimateNav(role: AppRole, platformAdmin = false) {
  const remaining = new Map([...appNav(role), ...accountNav(role, platformAdmin)].map(item => [item.href, item]));
  remaining.set("/settings#formats", { href: "/settings#formats", label: "Display formats" });

  function group(label: string, ...paths: string[]): NavGroup {
    const items: NavItem[] = [];
    for (const path of paths) {
      const item = remaining.get(path);
      if (item) items.push(item);
      remaining.delete(path);
    }
    return { label, items };
  }

  const primary = [
    group("Estimates", "/estimates", "/overview", "/calculator"),
    group("Azure prices", CATALOG_PATH, "/compare"),
    group("Workload calculators", "/ai", "/fabric", "/avd"),
  ];
  const more = [
    group("Explore", "/#cost-models", "/architectures", "/about", "/demo"),
    group("FinOps", "/finops"),
    group("Planning", "/assistant", "/agents", "/studio/changes", "/capacity"),
    group("Guides & help", "/engines", "/guide", "/docs", "/feedback"),
    group("Workspace", "/customers", "/organization", "/audit", "/admin", "/azure-resources"),
    group("Preferences", "/settings", "/settings#formats"),
  ];
  // New workspace tools stay accessible without expanding the costing sidebar.
  if (remaining.size) more.push({ label: "Other tools", items: [...remaining.values()] });
  return { primary, more };
}

export function isNavActive(pathname: string, href: string, hash = ""): boolean {
  if (href === "/#cost-models") return pathname === "/" && hash === "#cost-models";
  if (href === "/") return pathname === "/" && hash !== "#cost-models";
  if (href === "/calculator" && pathname === "/studio/calculator") return true;
  if (href === "/studio") return pathname === "/studio";
  if (href === "/overview" && pathname.startsWith("/s/")) return true;
  if (href === CATALOG_PATH || href === CATALOG_ENTRY) return pathname === CATALOG_PATH || pathname === CATALOG_ENTRY || pathname.startsWith("/vm/");
  return pathname === href || pathname.startsWith(`${href}/`);
}
