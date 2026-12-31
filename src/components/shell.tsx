"use client";

import Link from "next/link";
import { CATALOG_ENTRY, CATALOG_PATH, CATALOG_TITLE } from "@/lib/catalog-links";
import { isCalculator } from "@/lib/calculator-links";
import { SiteFooter } from "./site-footer";
import { BrandName } from "./brand-name";
import { NavIcon, NavLinks } from "./nav-links";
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
  "/finops": "FinOps workspace",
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
  const side = useRef<HTMLElement>(null);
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

  useEffect(() => {
    const wide = window.matchMedia("(min-width: 992px)");
    const reset = () => { if (wide.matches) setNavOpen(false); };
    wide.addEventListener("change", reset);
    return () => wide.removeEventListener("change", reset);
  }, []);

  useEffect(() => {
    if (!navOpen && window.matchMedia("(max-width: 991px)").matches) return;
    const active = side.current?.querySelector<HTMLElement>('[aria-current="page"]');
    if (navOpen) (active ?? side.current)?.focus({ preventScroll: true });
    if (active && side.current) {
      const item = active.getBoundingClientRect();
      const box = side.current.getBoundingClientRect();
      if (item.bottom > box.bottom || item.top < box.top) side.current.scrollTop += item.top - box.top - 36;
    }
  }, [pathname, navOpen, viewer]);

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
    return <NavLinks groups={sections} pathname={pathname} home={!costing} ask={ask}
      customers={terms.records} onNavigate={closeNavigation} />;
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
          aria-controls="workspace-menu"
          className="nav-toggle"
          aria-label={navOpen ? "Close navigation" : "Open navigation"}
          aria-expanded={navOpen}
          onClick={() => setNavOpen((open) => !open)}
        >
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path d="M3.5 5.5h13M3.5 10h13M3.5 14.5h13" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
        </button>
        <Link href="/" className="portal-brand" title="Meridian home" inert={navOpen} onClick={closeNavigation}>
          <svg className="mark" viewBox="0 0 32 32" aria-hidden="true">
            <rect width="32" height="32" rx="8" fill="var(--accent)" />
            <path d="M8 21.5c3.2-6.4 6.2-9.6 8-9.6s4.8 3.2 8 9.6" stroke="var(--accent-ink)" strokeWidth="2" fill="none" strokeLinecap="round" />
            <circle cx="16" cy="11.2" r="2.3" fill="var(--accent-ink)" />
          </svg>
          <BrandName />
        </Link>
        <span className="portal-crumb">{pageTitle(pathname)}</span>
        <form className="portal-search" inert={navOpen} role="search" action={CATALOG_ENTRY} method="get">
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <circle cx="9" cy="9" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
            <path d="M13 13l4 4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
          <input ref={searchRef} name="q" type="search" placeholder="Search Azure services" aria-label="Search services" aria-keyshortcuts="/" />
          <kbd aria-hidden="true">/</kbd>
        </form>
        <span className="portal-meta">{isCalculator(pathname) ? "Modeling" : pathname === "/studio/changes" ? "Review" : pathname === "/overview" ? "Customer costs" : costing ? "Saved estimates" : "Retail rates"}</span>
        <div className="portal-account" ref={accountRef} inert={navOpen}>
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
      {navOpen ? <button type="button" className="nav-scrim" aria-label="Dismiss navigation" onClick={() => { closeNavigation(); navToggle.current?.focus(); }} /> : null}
      <aside ref={side} id="workspace-menu" tabIndex={-1} className={costing ? "sidebar estimate-sidebar" : "sidebar"}>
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
      <div className="main" inert={navOpen}>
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
