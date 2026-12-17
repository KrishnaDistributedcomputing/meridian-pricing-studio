export type AppRole = "admin" | "member" | null;

export type NavItem = { href: string; label: string };

export function appNav(_role: AppRole): NavItem[] {
  return [
    { href: "/overview", label: "Overview" },
    { href: "/sheets", label: "Your Sheets" },
    { href: "/estimates", label: "Saved Estimates" },
    { href: "/studio", label: "Studio" },
    { href: "/catalog", label: "Catalog" },
    { href: "/guide", label: "Pricing Guide" },
    { href: "/admin", label: "Admin" },
    { href: "/settings", label: "Settings" },
  ];
}

export function isNavActive(pathname: string, href: string): boolean {
  if (href === "/studio") return pathname === "/studio" || (pathname.startsWith("/s/") && !pathname.startsWith("/sheets"));
  return pathname === href || pathname.startsWith(`${href}/`);
}
