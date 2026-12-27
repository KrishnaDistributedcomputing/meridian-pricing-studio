"use client";

import { CATALOG_ENTRY } from "@/lib/catalog-links";
import { forgetSession, loadSession, sessionEvent } from "@/lib/session-client";

import Link from "next/link";
import { WORKSPACE_HOME } from "@/lib/safe-next";
import { usePathname, useRouter } from "next/navigation";
import { publicNavGroups } from "@/lib/nav";
import { NavIcon, NavLinks } from "./nav-links";
import { useEffect, useRef, useState } from "react";
import type { AuthMode } from "./auth-panel";
import { SiteFooter } from "./site-footer";
import { BrandName } from "./brand-name";
import styles from "./public-chrome.module.css";

type Viewer = { username: string; displayName: string } | null;

export function PublicChrome({
  onAuth,
  children,
}: {
  onAuth: (mode: AuthMode) => void;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [viewer, setViewer] = useState<Viewer>(null);
  const [theme, setTheme] = useState("light");
  const [menu, setMenu] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [hash, setHash] = useState("");
  const drawer = useRef<HTMLDialogElement>(null);
  const account = useRef<HTMLDivElement>(null);
  const rail = useRef<HTMLElement>(null);

  function closeMenus() {
    drawer.current?.close();
    setMenu(false);
  }

  function navigate(href: string) {
    // Next can clear a fragment on the same path without firing hashchange.
    if (href === "/") setHash("");
    closeMenus();
  }

  useEffect(() => {
    closeMenus();
    const update = () => setHash(window.location.hash);
    update();
    window.addEventListener("hashchange", update);
    window.addEventListener("popstate", update);
    const wide = window.matchMedia("(min-width: 992px)");
    wide.addEventListener("change", closeMenus);
    return () => {
      window.removeEventListener("hashchange", update);
      window.removeEventListener("popstate", update);
      wide.removeEventListener("change", closeMenus);
    };
  }, [pathname]);

  useEffect(() => {
    if (!menu) return;
    function outside(event: PointerEvent) {
      if (!account.current?.contains(event.target as Node)) setMenu(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMenu(false);
        account.current?.querySelector("button")?.focus();
      }
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [menu]);

  useEffect(() => {
    const active = rail.current?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!active || !rail.current) return;
    const box = rail.current.getBoundingClientRect();
    const rect = active.getBoundingClientRect();
    if (rect.top < box.top || rect.bottom > box.bottom) rail.current.scrollTop += rect.top - box.top - 36;
  }, [pathname, hash, viewer, collapsed]);

  useEffect(() => {
    setTheme(document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light");
    // Reading a session only changes the available navigation. A late response must never
    // navigate away from a page or overwrite a more recent sign-in.
    let revision = 0;
    function refreshViewer() {
      const current = ++revision;
      void loadSession().then((data) => {
        if (current !== revision) return;
        setViewer(data?.username ? { username: data.username, displayName: data.displayName || "" } : null);
      });
    }
    refreshViewer();
    window.addEventListener(sessionEvent, refreshViewer);
    return () => {
      revision++;
      window.removeEventListener(sessionEvent, refreshViewer);
    };
  }, [pathname]);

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
    setMenu(false);
    router.replace("/");
    router.refresh();
  }

  const groups = publicNavGroups(Boolean(viewer));
  const nav = (mobile: boolean) => (
    <nav className={`nav ${styles.services}`} aria-label="Services">
      {mobile && (
        <Link className={styles.start} href="/studio" onClick={closeMenus}>
          Start an estimate <span aria-hidden="true">→</span>
        </Link>
      )}
      {mobile && viewer && (
        <Link href={WORKSPACE_HOME} onClick={closeMenus}>
          <NavIcon href={WORKSPACE_HOME} />Saved estimates
        </Link>
      )}
      <NavLinks groups={mobile && viewer ? groups.map(group => ({
        ...group, items: group.items.filter(item => item.href !== WORKSPACE_HOME),
      })) : groups} pathname={pathname} hash={hash} home onNavigate={navigate} />
    </nav>
  );
  const icon = <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
    <path d="M3.5 5.5h13M3.5 10h13M3.5 14.5h13" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
  </svg>;
  return (
    <div className={`public-site ${styles.site}`} data-collapsed={collapsed}>
      <header className="topbar">
        <div className="topbar-inner">
          <button type="button" aria-label="Open menu" className={styles.open} aria-haspopup="dialog"
            aria-controls="service-drawer" onClick={() => { setMenu(false); drawer.current?.showModal(); }}>{icon}</button>
          <button type="button" className={styles.collapse} aria-controls="service-sidebar" aria-expanded={!collapsed}
            aria-label={collapsed ? "Show services" : "Hide services"} title={collapsed ? "Show services" : "Hide services"}
            onClick={() => setCollapsed(value => !value)}>{icon}</button>
          <Link href="/" className="brand" title="Meridian home" onNavigate={() => navigate("/")}>
            <svg className="mark" viewBox="0 0 24 24" aria-hidden="true">
              <rect width="24" height="24" rx="4" fill="#0078D4" />
              <path d="M5 16.5c2.4-4.6 4.6-7 7-7s4.6 2.4 7 7" stroke="#ffffff" strokeWidth="1.5" strokeLinecap="round" fill="none" />
              <circle cx="12" cy="8.2" r="1.6" fill="#ffffff" />
            </svg>
            <BrandName />
          </Link>
          <form className="portal-search" role="search" action={CATALOG_ENTRY} method="get">
            <svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6">
              <circle cx="8.5" cy="8.5" r="5.5" /><path d="m13 13 4 4" />
            </svg>
            <input type="search" name="q" aria-label="Search services" placeholder="Search Azure services" />
          </form>
          <div className="top-actions">
            <Link className={styles.feedback} href="/feedback" onClick={closeMenus}>
              <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M6 4h12a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H11l-5 4v-4a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3Z M8 9h8M8 13h5" />
              </svg>Feedback
            </Link>
            {viewer ? (
              <div ref={account} className="account-menu">
                <button type="button" className="btn quiet" aria-expanded={menu} title={viewer.displayName || viewer.username} onClick={() => setMenu((open) => !open)}>
                  {viewer.displayName || viewer.username}
                </button>
                {menu ? (
                  <div className="menu-pop" role="menu">
                    <Link href="/studio" onClick={() => setMenu(false)}>Start an estimate</Link>
                    <Link href={WORKSPACE_HOME} onClick={() => setMenu(false)}>Calculator estimates</Link>
                    <Link href="/settings#formats" onClick={() => setMenu(false)}>Currency and formats</Link>
                    <Link href="/settings#password" onClick={() => setMenu(false)}>Change password</Link>
                    <button type="button" onClick={toggleTheme}>{theme === "dark" ? "Light mode" : "Dark mode"}</button>
                    <button type="button" onClick={() => void signOut()}>Sign out</button>
                  </div>
                ) : null}
              </div>
            ) : (
              <Link className="text-btn" href="/login" onClick={(event) => { event.preventDefault(); onAuth("sign-in"); }}>Sign in</Link>
            )}
            <Link className="btn primary home-cta" href={viewer ? WORKSPACE_HOME : "/studio"}>
              {viewer ? "Saved estimates" : "Start an estimate"}
            </Link>
          </div>
        </div>
      </header>
      <dialog id="service-drawer" ref={drawer} aria-label="Service menu" className={styles.drawer}
        onClick={event => { if (event.target === event.currentTarget) closeMenus(); }}>
        <div>
          <div className={styles.drawerTitle}>
            Services
            <button type="button" aria-label="Close menu" onClick={closeMenus}>×</button>
          </div>
          {nav(true)}
        </div>
      </dialog>
      <aside id="service-sidebar" ref={rail} className={styles.rail}>{nav(false)}</aside>
      <div className={styles.content}>
        {children}
        <SiteFooter />
      </div>
    </div>
  );
}
