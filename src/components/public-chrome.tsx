"use client";

import { CATALOG_ENTRY, CATALOG_TITLE } from "@/lib/catalog-links";
import { forgetSession, loadSession, sessionEvent } from "@/lib/session-client";

import Link from "next/link";
import { WORKSPACE_HOME } from "@/lib/safe-next";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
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
  const [navOpen, setNavOpen] = useState(false);

  useEffect(() => {
    setTheme(document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light");
    // Reading a session only changes the header. A late response must never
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

  return (
    <div className={`public-site ${styles.site}`}>
      <header className="topbar">
        <div className="topbar-inner">
          <Link href="/" className="brand" title="Meridian home" onClick={() => { setMenu(false); setNavOpen(false); }}>
            <svg className="mark" viewBox="0 0 24 24" aria-hidden="true">
              <rect width="24" height="24" rx="4" fill="#0078D4" />
              <path d="M5 16.5c2.4-4.6 4.6-7 7-7s4.6 2.4 7 7" stroke="#ffffff" strokeWidth="1.5" strokeLinecap="round" fill="none" />
              <circle cx="12" cy="8.2" r="1.6" fill="#ffffff" />
            </svg>
            <BrandName />
          </Link>
          <button type="button" className="menu-toggle" aria-expanded={navOpen} aria-label={navOpen ? "Close menu" : "Open menu"} onClick={() => setNavOpen((open) => !open)}>
            <svg viewBox="0 0 20 20" aria-hidden="true">
              <path d="M3.5 5.5h13M3.5 10h13M3.5 14.5h13" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </button>
          <nav className={`top-links${navOpen ? " open" : ""}`} aria-label="Primary">
            <Link href="/#cost-models" onClick={() => setNavOpen(false)}>Cost models</Link>
            <Link href="/architectures" onClick={() => setNavOpen(false)}>Architectures</Link>
            <Link href={CATALOG_ENTRY} onClick={() => setNavOpen(false)}>{CATALOG_TITLE}</Link>
            <Link href="/guide" onClick={() => setNavOpen(false)}>Pricing guide</Link>
            <Link href="/docs" onClick={() => setNavOpen(false)}>Docs</Link>
            {viewer && <Link className={styles.mobileStart} href={WORKSPACE_HOME} onClick={() => setNavOpen(false)}>Saved estimates</Link>}
            <Link className={styles.mobileStart} href="/studio" onClick={() => setNavOpen(false)}>Start an estimate</Link>
          </nav>
          <div className="top-actions">
            <Link className={styles.feedback} href="/feedback" onClick={() => setNavOpen(false)}>
              <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M6 4h12a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H11l-5 4v-4a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3Z M8 9h8M8 13h5" />
              </svg>Feedback
            </Link>
            {viewer ? (
              <div className="account-menu">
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
      {children}
      <SiteFooter />
    </div>
  );
}
