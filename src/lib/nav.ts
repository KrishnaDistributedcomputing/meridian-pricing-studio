export type AppRole = "admin" | "member" | null;

export type NavItem = { href: string; label: string };

/** Workspace pages, listed at the top of the sidebar. */
export function appNav(_role: AppRole): NavItem[] {
  return [
    { href: "/overview", label: "Overview" },
    { href: "/sheets", label: "Your Sheets" },
    { href: "/estimates", label: "Saved Estimates" },
    { href: "/customers", label: "Customers" },
    { href: "/capacity", label: "Capacity" },
    { href: "/studio", label: "Studio" },
    { href: "/catalog", label: "Catalog" },
    { href: "/guide", label: "Pricing Guide" },
  ];
}

/** Account and administration, pinned to the bottom of the sidebar. */
export function accountNav(_role: AppRole): NavItem[] {
  return [
    { href: "/feedback", label: "Feedback" },
    { href: "/organization", label: "Organization" },
    { href: "/admin", label: "Admin" },
    { href: "/settings", label: "Settings" },
  ];
}

export function isNavActive(pathname: string, href: string): boolean {
  if (href === "/studio") return pathname === "/studio" || (pathname.startsWith("/s/") && !pathname.startsWith("/sheets"));
  return pathname === href || pathname.startsWith(`${href}/`);
}
