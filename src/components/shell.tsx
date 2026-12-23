"use client";

import Link from "next/link";
import { CATALOG_ENTRY, CATALOG_PATH, CATALOG_TITLE } from "@/lib/catalog-links";
import { isCalculator } from "@/lib/calculator-links";
import { SiteFooter } from "./site-footer";
import { BrandName } from "./brand-name";
import { PageExtras } from "./page-extras";
import { Dialog } from "./ui";
import "./estimate-review.css";
import "./architecture-shell.css";
import { WORKSPACE_HOME } from "@/lib/safe-next";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { forgetSession, loadSession, useOrgTerms } from "@/lib/session-client";
import { OrgSwitcher, type ShellOrg } from "./org-switcher";
import { NEW_ESTIMATE, accountNav, appNavGroups, estimateNav, isNavActive, type AppRole, type NavGroup } from "@/lib/nav";
import { currentCustomer, onRecentChange, recentSheets, setActiveOrg, type RecentRef } from "@/lib/recent";

const TITLES: Record<string, string> = {
  "/assistant": "Ask Meridian",
  "/agents": "Connect an agent",
  "/overview": "Overview",
  "/ai": "AI costs",
  "/engines": "Cost engines",
  "/activity": "Audit trail",
  "/studio": "New estimate",
  "/studio/calculator": "Cost modeling",
  "/studio/changes": "Change requests",
  "/estimates": "Calculator estimates",
  [CATALOG_PATH]: CATALOG_TITLE,
  [CATALOG_ENTRY]: CATALOG_TITLE,
  "/capacity": "Capacity requests",
  "/guide": "Pricing Guide",
  "/admin": "Admin",
  "/azure-resources": "Azure resources",
  "/settings": "Settings",
  "/teams": "Teams",
  "/customers": "Customers",
  "/feedback": "Feedback",
  "/audit": "Audit trail",
  "/organization": "Organization",
};

function pageTitle(pathname: string): string {
  if (isNavActive(pathname, "/architectures")) return "Architecture library";
  if (isCalculator(pathname)) return "Cost modeling";
  if (pathname.startsWith("/s/")) return "Saved quote";
  if (pathname.startsWith("/estimates/")) return "Azure calculator estimate";
  if (pathname.startsWith("/vm/")) return "VM size";
  if (pathname.startsWith("/compare")) return "Compare VM sizes";
  if (pathname === "/docs" || pathname.startsWith("/docs/")) return "Documentation";
  return TITLES[pathname] ?? "Meridian";
}

function NavIcon({ href }: { href: string }) {
  const common = { fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  if (href === "/assistant") return <svg viewBox="0 0 20 20" aria-hidden="true">
    <path d="M4 3h12q2 0 2 2v8q0 2-2 2H9l-5 3v-3q-2 0-2-2V5q0-2 2-2ZM6 7h8M6 11h5" {...common} />
  </svg>;
  if (href === "/agents") return <svg viewBox="0 0 20 20" aria-hidden="true">
    <path d="M6 4v4m8-4v4M4 8h12v2a6 6 0 0 1-12 0Zm6 8v2" {...common} />
  </svg>;
  if (href === "/demo") return <svg viewBox="0 0 20 20" aria-hidden="true">
    <circle cx="10" cy="10" r="7.5" {...common} /><path d="M8 6.5v7l5.5-3.5z" {...common} />
  </svg>;
  if (href === "/compare") return <svg viewBox="0 0 20 20" aria-hidden="true">
    <path d="M2 4h6v12H2zM12 4h6v12h-6zM4 13h2m8 0h2" {...common} />
  </svg>;
  if (href === "/overview") {
    return (
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <rect x="3" y="3" width="6" height="6" rx="1" {...common} />
        <rect x="11" y="3" width="6" height="6" rx="1" {...common} />
        <rect x="3" y="11" width="6" height="6" rx="1" {...common} />
        <rect x="11" y="11" width="6" height="6" rx="1" {...common} />
      </svg>
    );
  }
  if (href === "/studio/changes") {
    return (
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <path d="M5 3.5h7l3 3V16.5H5z" {...common} />
        <path d="M12 3.5V7h3M7.5 10h5M7.5 13h5" {...common} />
      </svg>
    );
  }
  if (href === "/architectures") return <svg viewBox="0 0 20 20" aria-hidden="true">
    <path d="M7 2h6v5H7zM2 13h6v5H2zM12 13h6v5h-6zM10 7v3m-5 3v-3h10v3" {...common} />
  </svg>;
  if (href === "/fabric" || href === "/avd") return <svg viewBox="0 0 20 20" aria-hidden="true">
    <path d={href === "/fabric" ? "m2 6 8-4 8 4-8 4zM2 10l8 4 8-4M2 14l8 4 8-4" : "M2 3h16v11H2zM7 17h6m-3-3v3"} {...common} />
  </svg>;
  if (href === "/feedback") {
    return (
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <path d="M4 4.5h12v8.5H9l-3.5 3v-3H4z" {...common} />
        <path d="M7 8h6M7 10.5h4" {...common} />
      </svg>
    );
  }
  if (href === "/audit") {
    return (
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <circle cx="10" cy="10" r="6.5" {...common} />
        <path d="M10 6.5V10l2.5 1.5" {...common} />
      </svg>
    );
  }
  if (href === "/organization") {
    return (
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <circle cx="7.5" cy="7.5" r="2.5" {...common} />
        <circle cx="13.5" cy="8.5" r="2" {...common} />
        <path d="M3 16c.5-2.6 2.3-4 4.5-4s4 1.4 4.5 4M12.5 12.2c1.9-.2 3.6.9 4.2 3.3" {...common} />
      </svg>
    );
  }
  if (href === "/customers") {
    return (
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <path d="M3.5 16.5V5.5h7v11M10.5 8.5h6v8" {...common} />
        <path d="M6 8h2M6 11h2M6 14h2M13 11h1.5M13 14h1.5M2.5 16.5h15" {...common} />
      </svg>
    );
  }
  if (href === "/studio" || isCalculator(href)) {
    return (
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <path d="M4 14.5l4.2-4.2 2.1 2.1L15 7.7" {...common} />
        <path d="M12.2 7.5H15V10" {...common} />
      </svg>
    );
  }
  if (href === "/estimates") {
    return (
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <path d="M4 5.5h12M4 10h12M4 14.5h8" {...common} />
      </svg>
    );
  }
  if (href === CATALOG_PATH) {
    return (
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <circle cx="9" cy="9" r="4.5" {...common} />
        <path d="M12.5 12.5L16 16" {...common} />
      </svg>
    );
  }
  if (href === "/guide") {
    return (
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <path d="M5 4.5h6.5a2.5 2.5 0 0 1 2.5 2.5V16H7.2A2.2 2.2 0 0 0 5 18.2z" {...common} />
        <path d="M5 4.5A2.2 2.2 0 0 1 7.2 6.7H14" {...common} />
      </svg>
    );
  }
  if (href === "/capacity") {
    return (
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <rect x="3.5" y="4" width="13" height="4" rx="1" {...common} />
        <rect x="3.5" y="12" width="13" height="4" rx="1" {...common} />
        <path d="M6 6h.01M6 14h.01" {...common} />
      </svg>
    );
  }
  if (href === "/azure-resources") {
    return (
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <path d="M5 15a3.5 3.5 0 0 1-.4-7 5.5 5.5 0 0 1 10.8.6A3.2 3.2 0 0 1 15 15Z" {...common} />
      </svg>
    );
  }
  if (href === "/settings") {
    return (
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <path d="M4 6.5h12M4 10h12M4 13.5h8" {...common} />
        <circle cx="13" cy="6.5" r="1.4" {...common} />
        <circle cx="8" cy="13.5" r="1.4" {...common} />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <circle cx="10" cy="10" r="2" {...common} />
      <path d="M10 3.5v2M10 14.5v2M3.5 10h2M14.5 10h2M5.2 5.2l1.4 1.4M13.4 13.4l1.4 1.4M14.8 5.2l-1.4 1.4M6.6 13.4l-1.4 1.4" {...common} />
    </svg>
  );
}

export function Shell({
  username,
  role,
  org,
  platformAdmin,
  children,
}: {
  username?: string;
  role?: AppRole;
  org?: ShellOrg | null;
  platformAdmin?: boolean;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const accountRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const navToggle = useRef<HTMLButtonElement>(null);
  const [theme, setTheme] = useState("light");
  const [navOpen, setNavOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [viewer, setViewer] = useState<{ username: string; role: AppRole; org: ShellOrg | null; platformAdmin: boolean } | null>(
    username ? { username, role: role === "admin" ? "admin" : "member", org: org ?? null, platformAdmin: Boolean(platformAdmin) } : null,
  );

  useEffect(() => {
    setTheme(document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light");
  }, []);

  // The layout re-renders with new props after switching organization; keep the sidebar in step.
  const orgId = org?.id;
  const orgName = org?.name;
  const orgRole = org?.role;
  useEffect(() => {
    if (!username) return;
    setViewer({
      username,
      role: role === "admin" ? "admin" : "member",
      org: orgId && orgName ? { id: orgId, name: orgName, role: orgRole ?? "member" } : null,
      platformAdmin: Boolean(platformAdmin),
    });
  }, [username, role, orgId, orgName, orgRole, platformAdmin]);

  useEffect(() => {
    setNavOpen(false);
    setAccountOpen(false);
    setToolsOpen(false);
  }, [pathname]);

  // One-click return to the customer and sheets this person was last working on.
  const viewerOrg = viewer?.org?.id ?? null;
  const [recent, setRecent] = useState<{ customer: RecentRef | null; sheets: RecentRef[] }>({ customer: null, sheets: [] });
  useEffect(() => {
    if (!viewer) return;
    setActiveOrg(viewerOrg);
    const refresh = () => setRecent({ customer: currentCustomer(), sheets: recentSheets() });
    refresh();
    return onRecentChange(refresh);
  }, [viewer, viewerOrg]);

  useEffect(() => {
    if (username) return;
    void loadSession()
      .then((data) => {
        if (!data?.username) return;
        setViewer({
          username: data.username,
          role: data.role === "admin" ? "admin" : "member",
          org: data.org ? { id: data.org.id, name: data.org.name, role: data.org.role ?? "member" } : null,
          platformAdmin: Boolean(data.platformAdmin),
        });
      })
      .catch(() => undefined);
  }, [username]);

  // "/" jumps to search from anywhere that isn't already a text field; Escape closes open menus.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      // Native dialogs handle their own Escape and restore the opening button.
      if (event.target instanceof Element && event.target.closest("dialog")) return;
      if (event.key === "Escape") {
        setAccountOpen(false);
        if (navToggle.current?.getAttribute("aria-expanded") === "true") navToggle.current.focus();
        setNavOpen(false);
        return;
      }
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
      event.preventDefault();
      searchRef.current?.focus();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!accountOpen) return;
    function close(event: MouseEvent) {
      if (event.target instanceof Node && accountRef.current?.contains(event.target)) return;
      setAccountOpen(false);
    }
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [accountOpen]);

  function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    if (next === "dark") document.documentElement.setAttribute("data-theme", "dark");
    else document.documentElement.removeAttribute("data-theme");
    localStorage.setItem("meridian-theme", next);
  }

  async function signOut() {
    await fetch("/api/auth/logout", { method: "POST" });
    forgetSession();
    setViewer(null);
    setAccountOpen(false);
    router.replace("/login");
    router.refresh();
  }

  const terms = useOrgTerms();
  const architecture = isNavActive(pathname, "/architectures");
  const designId = pathname.match(/^\/architectures\/([a-z0-9-]{1,64})$/)?.[1];
  const ask = designId ? "/assistant?prompt=" + encodeURIComponent("Design " + designId) : "/assistant";
  const costing = pathname === "/overview" || isNavActive(pathname, "/estimates") ? estimateNav(viewer?.role ?? null, viewer?.platformAdmin) : null;
  const groups = costing?.primary ?? appNavGroups(viewer?.role ?? null);
  const accountLinks = accountNav(viewer?.role ?? null, viewer?.platformAdmin);

  function closeNavigation() {
    setNavOpen(false);
    setToolsOpen(false);
  }

  function renderGroups(sections: NavGroup[]) {
    return sections.map((group, index) => (
      <div key={group.label ?? index} className="nav-group" role="group" aria-label={group.label ?? undefined}>
        {group.label ? <div className="nav-heading" aria-hidden="true">{group.label}</div> : null}
        {group.items.map((link) => (
          <Link key={link.href} href={link.href === "/assistant" ? ask : (link.entry ?? link.href)} title={link.hint} aria-current={isNavActive(pathname, link.href) ? "page" : undefined} onClick={closeNavigation}>
            <NavIcon href={link.href} />
            {link.href === "/customers" ? terms.records : link.label}
          </Link>
        ))}
      </div>
    ));
  }

  const recentLinks = viewer && (recent.customer || recent.sheets.length) ? (
    <nav className="nav nav-recent" aria-label="Jump back in">
      <div className="nav-heading" aria-hidden="true">Jump back in</div>
      {recent.customer ? (
        <Link href={`/overview?customer=${encodeURIComponent(recent.customer.id)}`} title="This customer's costs and estimates" onClick={closeNavigation}>
          <NavIcon href="/customers" />
          <span className="nav-recent-name">{recent.customer.name}</span>
        </Link>
      ) : null}
      {recent.sheets.map((sheet) => (
        <Link key={sheet.id} href={`/s/${sheet.id}`} title={`Open ${sheet.name}`} aria-current={pathname === `/s/${sheet.id}` ? "page" : undefined} onClick={closeNavigation}>
          <NavIcon href="/estimates" />
          <span className="nav-recent-name">{sheet.name}</span>
        </Link>
      ))}
    </nav>
  ) : null;

  return (
    <div className={`app-shell${architecture ? " architecture-shell" : ""}${navOpen ? " nav-open" : ""}`}>
      <header className="portal-bar">
        <button
          type="button"
          ref={navToggle}
          className="nav-toggle"
          aria-label={navOpen ? "Close navigation" : "Open navigation"}
          aria-expanded={navOpen}
          onClick={() => setNavOpen((open) => !open)}
        >
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path d="M3.5 5.5h13M3.5 10h13M3.5 14.5h13" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
        </button>
        <Link href="/" className="portal-brand" title="Meridian home" onClick={closeNavigation}>
          <svg className="mark" viewBox="0 0 32 32" aria-hidden="true">
            <rect width="32" height="32" rx="8" fill="var(--accent)" />
            <path d="M8 21.5c3.2-6.4 6.2-9.6 8-9.6s4.8 3.2 8 9.6" stroke="var(--accent-ink)" strokeWidth="2" fill="none" strokeLinecap="round" />
            <circle cx="16" cy="11.2" r="2.3" fill="var(--accent-ink)" />
          </svg>
          <BrandName />
        </Link>
        <span className="portal-crumb">{pageTitle(pathname)}</span>
        <form className="portal-search" role="search" action={CATALOG_ENTRY} method="get">
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <circle cx="9" cy="9" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
            <path d="M13 13l4 4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
          <input ref={searchRef} name="q" type="search" placeholder="Search Azure services" aria-label="Search services" aria-keyshortcuts="/" />
          <kbd aria-hidden="true">/</kbd>
        </form>
        <span className="portal-meta">{isCalculator(pathname) ? "Modeling" : pathname === "/studio/changes" ? "Review" : pathname === "/overview" ? "Customer costs" : costing ? "Saved estimates" : "Retail rates"}</span>
        <div className="portal-account" ref={accountRef}>
          {viewer ? (
            <>
              <button type="button" className="portal-account-btn" aria-expanded={accountOpen} aria-haspopup="menu" onClick={() => setAccountOpen((open) => !open)}>
                <span className="avatar" aria-hidden="true">{viewer.username.slice(0, 2)}</span>
                <span className="portal-username">{viewer.username}</span>
              </button>
              {accountOpen ? (
                <div className="portal-menu" role="menu">
                  <Link href="/admin?tab=users" role="menuitem" onClick={() => setAccountOpen(false)}>Account</Link>
                  <Link href="/settings" role="menuitem" onClick={() => setAccountOpen(false)}>Settings</Link>
                  <button type="button" role="menuitem" onClick={toggleTheme}>{theme === "dark" ? "Light mode" : "Dark mode"}</button>
                  <hr />
                  <button type="button" role="menuitem" onClick={() => void signOut()}>Sign out</button>
                </div>
              ) : null}
            </>
          ) : (
            <Link className="portal-account-btn" href={architecture ? "/login?next=" + encodeURIComponent(pathname) : pathname === "/feedback" ? "/login?next=%2Ffeedback" : isCalculator(pathname) ? (pathname === "/studio/calculator" ? "/calculator" : "#calculator-sign-in") : "/login"}>Sign in</Link>
          )}
        </div>
      </header>
      {navOpen ? <button type="button" className="nav-scrim" aria-label="Close navigation" onClick={() => setNavOpen(false)} /> : null}
      <aside className={costing ? "sidebar estimate-sidebar" : "sidebar"}>
        {viewer?.org ? <OrgSwitcher org={viewer.org} onNavigate={() => setNavOpen(false)} /> : null}
        {viewer ? (
          <Link
            href={recent.customer ? `${NEW_ESTIMATE.href}?customer=${encodeURIComponent(recent.customer.id)}` : NEW_ESTIMATE.href}
            className="btn primary nav-new"
            title={NEW_ESTIMATE.hint}
            aria-current={isNavActive(pathname, NEW_ESTIMATE.href) ? "page" : undefined}
            onClick={() => setNavOpen(false)}
          >
            <span aria-hidden="true">+</span> {NEW_ESTIMATE.label}
            {recent.customer ? <small>for {recent.customer.name}</small> : null}
          </Link>
        ) : null}
        <nav className="nav" aria-label="Workspace">
          {renderGroups(groups)}
        </nav>
        {costing ? (
          <div className="estimate-shortcuts">
            <Link href="/" className="estimate-home" onClick={closeNavigation}>
              <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden="true">
                <path d="m2 9 8-7 8 7M4 7.5V18h4v-6h4v6h4V7.5" />
              </svg>
              Home
            </Link>
            <button className="estimate-more" type="button" aria-haspopup="dialog" onClick={() => setToolsOpen(true)}>
              <svg viewBox="0 0 20 20" width="18" height="18" fill="currentColor" aria-hidden="true">
                <circle cx="4" cy="10" r="1.6" /><circle cx="10" cy="10" r="1.6" /><circle cx="16" cy="10" r="1.6" />
              </svg>
              More tools
            </button>
          </div>
        ) : (
          <>
            {recentLinks}
            <div className="side-foot">
              <nav className="nav nav-account" aria-label="Account">
                {accountLinks.map((link) => (
                  <Link key={link.href} href={link.href} title={link.hint} aria-current={isNavActive(pathname, link.href) ? "page" : undefined} onClick={() => setNavOpen(false)}>
                    <NavIcon href={link.href} />
                    {link.href === "/customers" ? terms.records : link.label}
                  </Link>
                ))}
              </nav>
              <Link href="/" className="public-home" onClick={closeNavigation}>Meridian home</Link>
              {!viewer ? (
                <button type="button" className="btn quiet" onClick={toggleTheme}>
                  {theme === "dark" ? "Light mode" : "Dark mode"}
                </button>
              ) : null}
            </div>
          </>
        )}
      </aside>
      {costing && (
        <Dialog title="More tools" open={toolsOpen} onClose={() => setToolsOpen(false)}>
          <nav className="nav estimate-tool-grid" aria-label="More tools">
            {renderGroups(costing.more)}
          </nav>
          {recentLinks}
          {viewer && <PageExtras pathname={pathname} compact />}
        </Dialog>
      )}
      <div className="main">
        {architecture && (
          <nav className="architecture-shortcuts" aria-label="Architecture shortcuts">
            <Link href="/architectures" aria-current={pathname === "/architectures" ? "page" : undefined}>Library</Link>
            <Link href={WORKSPACE_HOME}>Estimates</Link>
            <Link href="/overview">Overview</Link>
            <Link href="/calculator">Cost modeling</Link>
          </nav>
        )}
        {children}
        {viewer && !costing ? <PageExtras pathname={pathname} /> : null}
      </div>
      <SiteFooter variant="app" />
    </div>
  );
}
