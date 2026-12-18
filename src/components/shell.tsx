"use client";

import Link from "next/link";
import { SiteFooter } from "./site-footer";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { accountNav, appNav, isNavActive, type AppRole } from "@/lib/nav";

const TITLES: Record<string, string> = {
  "/overview": "Overview",
  "/sheets": "Your Sheets",
  "/studio": "Studio",
  "/estimates": "Saved Estimates",
  "/catalog": "Catalog",
  "/guide": "Pricing Guide",
  "/admin": "Admin",
  "/settings": "Settings",
  "/teams": "Teams",
  "/customers": "Customers",
  "/feedback": "Feedback",
};

function pageTitle(pathname: string): string {
  if (pathname.startsWith("/s/")) return "Pricing sheet";
  if (pathname.startsWith("/estimates/")) return "Saved estimate";
  if (pathname.startsWith("/vm/")) return "VM size";
  if (pathname.startsWith("/compare")) return "Compare";
  return TITLES[pathname] ?? "Meridian";
}

function NavIcon({ href }: { href: string }) {
  const common = { fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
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
  if (href === "/sheets") {
    return (
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <path d="M5 3.5h7l3 3V16.5H5z" {...common} />
        <path d="M12 3.5V7h3M7.5 10h5M7.5 13h5" {...common} />
      </svg>
    );
  }
  if (href === "/feedback") {
    return (
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <path d="M4 4.5h12v8.5H9l-3.5 3v-3H4z" {...common} />
        <path d="M7 8h6M7 10.5h4" {...common} />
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
  if (href === "/studio") {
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
  if (href === "/catalog") {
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
  children,
}: {
  username?: string;
  role?: AppRole;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const accountRef = useRef<HTMLDivElement>(null);
  const accountBtn = useRef<HTMLButtonElement>(null);
  const [theme, setTheme] = useState("light");
  const [navOpen, setNavOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [viewer, setViewer] = useState<{ username: string; role: AppRole } | null>(
    username ? { username, role: role === "admin" ? "admin" : "member" } : null,
  );

  useEffect(() => {
    setTheme(document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light");
  }, []);

  useEffect(() => {
    setNavOpen(false);
    setAccountOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (username) return;
    void fetch("/api/auth/session")
      .then((response) => (response.ok ? response.json() : null))
      .then((body: { user?: { username?: string; role?: string } | null } | null) => {
        const data = body?.user;
        if (!data?.username) return;
        setViewer({ username: data.username, role: data.role === "admin" ? "admin" : "member" });
      })
      .catch(() => undefined);
  }, [username]);

  useEffect(() => {
    if (!accountOpen && !navOpen) return;
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      if (accountOpen) {
        setAccountOpen(false);
        accountBtn.current?.focus();
      }
      setNavOpen(false);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [accountOpen, navOpen]);

  useEffect(() => {
    if (!accountOpen) return;
    accountRef.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
  }, [accountOpen]);

  useEffect(() => {
    if (!accountOpen) return;
    function close(event: MouseEvent) {
      if (event.target instanceof Node && accountRef.current?.contains(event.target)) return;
      setAccountOpen(false);
    }
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [accountOpen]);

  function menuKeys(event: React.KeyboardEvent<HTMLDivElement>) {
    const items = [...event.currentTarget.querySelectorAll<HTMLElement>("[role=menuitem]")];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const go = (index: number) => { event.preventDefault(); items[(index + items.length) % items.length]?.focus(); };
    if (event.key === "ArrowDown") go(at + 1);
    else if (event.key === "ArrowUp") go(at - 1);
    else if (event.key === "Home") go(0);
    else if (event.key === "End") go(items.length - 1);
    else if (event.key === "Tab") setAccountOpen(false);
  }

  function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    if (next === "dark") document.documentElement.setAttribute("data-theme", "dark");
    else document.documentElement.removeAttribute("data-theme");
    localStorage.setItem("meridian-theme", next);
  }

  async function signOut() {
    await fetch("/api/auth/logout", { method: "POST" });
    setViewer(null);
    setAccountOpen(false);
    router.replace("/login");
    router.refresh();
  }

  const links = appNav(viewer?.role ?? null);
  const accountLinks = accountNav(viewer?.role ?? null);

  return (
    <div className={`app-shell${navOpen ? " nav-open" : ""}`}>
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="portal-bar">
        <button
          type="button"
          className="nav-toggle"
          aria-label={navOpen ? "Close navigation" : "Open navigation"}
          aria-expanded={navOpen}
          aria-controls="app-nav"
          onClick={() => setNavOpen((open) => !open)}
        >
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path d="M3.5 5.5h13M3.5 10h13M3.5 14.5h13" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
        </button>
        <Link href="/overview" className="portal-brand">
          <svg className="mark" viewBox="0 0 32 32" aria-hidden="true">
            <rect width="32" height="32" rx="2" fill="#ffffff" />
            <path d="M8 21.5c3.2-6.4 6.2-9.6 8-9.6s4.8 3.2 8 9.6" stroke="#0078D4" strokeWidth="1.6" strokeLinecap="round" />
            <circle cx="16" cy="11.2" r="2.1" fill="#0078D4" />
          </svg>
          <b>Meridian</b>
        </Link>
        <span className="portal-crumb">{pageTitle(pathname)}</span>
        <form className="portal-search" role="search" action="/catalog" method="get">
          <input name="q" type="search" placeholder="Search services" aria-label="Search services" />
        </form>
        <span className="portal-meta">Retail rates · USD</span>
        <div className="portal-account" ref={accountRef}>
          {viewer ? (
            <>
              <button type="button" ref={accountBtn} className="portal-account-btn" aria-expanded={accountOpen} aria-haspopup="menu" aria-label={`Account menu for ${viewer.username}`} onClick={() => setAccountOpen((open) => !open)}>
                {viewer.username}
              </button>
              {accountOpen ? (
                <div className="portal-menu" role="menu" aria-label="Account" onKeyDown={menuKeys}>
                  <Link href="/admin?tab=users" role="menuitem" onClick={() => setAccountOpen(false)}>Account</Link>
                  <Link href="/settings" role="menuitem" onClick={() => setAccountOpen(false)}>Settings</Link>
                  <button type="button" role="menuitem" onClick={toggleTheme}>{theme === "dark" ? "Light mode" : "Dark mode"}</button>
                  <button type="button" role="menuitem" onClick={() => void signOut()}>Sign out</button>
                </div>
              ) : null}
            </>
          ) : (
            <Link className="portal-account-btn" href="/login">Sign in</Link>
          )}
        </div>
      </header>
      {navOpen ? <button type="button" className="nav-scrim" aria-label="Close navigation" onClick={() => setNavOpen(false)} /> : null}
      <div className="sidebar" id="app-nav">
        <nav className="nav" aria-label="Workspace">
          {links.map((link) => (
            <Link key={link.href} href={link.href} aria-current={isNavActive(pathname, link.href) ? "page" : undefined} onClick={() => setNavOpen(false)}>
              <NavIcon href={link.href} />
              {link.label}
            </Link>
          ))}
        </nav>
        <div className="side-foot">
          <nav className="nav nav-account" aria-label="Account">
            {accountLinks.map((link) => (
              <Link key={link.href} href={link.href} aria-current={isNavActive(pathname, link.href) ? "page" : undefined} onClick={() => setNavOpen(false)}>
                <NavIcon href={link.href} />
                {link.label}
              </Link>
            ))}
            <Link href="/" className="public-home">Public home</Link>
          </nav>
          {!viewer ? (
            <button type="button" className="btn quiet" onClick={toggleTheme}>
              {theme === "dark" ? "Light mode" : "Dark mode"}
            </button>
          ) : null}
        </div>
      </div>
      <main className="main" id="main" tabIndex={0} aria-label={pageTitle(pathname)}>{children}</main>
      <SiteFooter variant="app" />
    </div>
  );
}
