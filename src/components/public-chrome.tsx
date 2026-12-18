"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { AuthMode } from "./auth-panel";
import { SiteFooter } from "./site-footer";

type Viewer = { username: string; displayName: string } | null;

export function PublicChrome({
  onAuth,
  children,
}: {
  onAuth: (mode: AuthMode) => void;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [viewer, setViewer] = useState<Viewer>(null);
  const [theme, setTheme] = useState("light");
  const [menu, setMenu] = useState(false);
  const [navOpen, setNavOpen] = useState(false);

  useEffect(() => {
    setTheme(document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light");
    void fetch("/api/auth/session")
      .then((response) => (response.ok ? response.json() : null))
      .then((body: { user?: { username?: string; displayName?: string } | null } | null) => {
        const data = body?.user;
        setViewer(data?.username ? { username: data.username, displayName: data.displayName || "" } : null);
      })
      .catch(() => setViewer(null));
  }, []);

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
    setMenu(false);
    router.replace("/");
    router.refresh();
  }

  return (
    <div className="public-site" onKeyDown={(event) => { if (event.key === "Escape") { setMenu(false); setNavOpen(false); } }}>
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="topbar">
        <div className="topbar-inner">
          <Link href="/" className="brand">
            <svg className="mark" viewBox="0 0 24 24" aria-hidden="true">
              <rect width="24" height="24" rx="4" fill="#0078D4" />
              <path d="M5 16.5c2.4-4.6 4.6-7 7-7s4.6 2.4 7 7" stroke="#ffffff" strokeWidth="1.5" strokeLinecap="round" fill="none" />
              <circle cx="12" cy="8.2" r="1.6" fill="#ffffff" />
            </svg>
            <b>Meridian</b>
          </Link>
          <button type="button" className="menu-toggle" aria-expanded={navOpen} aria-label={navOpen ? "Close menu" : "Open menu"} onClick={() => setNavOpen((open) => !open)}>
            <svg viewBox="0 0 20 20" aria-hidden="true">
              <path d="M3.5 5.5h13M3.5 10h13M3.5 14.5h13" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </button>
          <nav className={`top-links${navOpen ? " open" : ""}`} aria-label="Primary">
            <Link href="/overview" onClick={() => setNavOpen(false)}>Overview</Link>
            <Link href="/studio" onClick={() => setNavOpen(false)}>Studio</Link>
            <Link href="/catalog" onClick={() => setNavOpen(false)}>Catalog</Link>
            <Link href="/guide" onClick={() => setNavOpen(false)}>Pricing Guide</Link>
          </nav>
          <div className="top-actions">
            {viewer ? (
              <div className="account-menu">
                <button type="button" className="btn quiet" aria-expanded={menu} aria-haspopup="menu" onClick={() => setMenu((open) => !open)}>
                  {viewer.displayName || viewer.username}
                </button>
                {menu ? (
                  <div className="menu-pop" role="menu" aria-label="Account">
                    <Link role="menuitem" href="/studio" onClick={() => setMenu(false)}>Open Pricing Studio</Link>
                    <Link role="menuitem" href="/settings#password" onClick={() => setMenu(false)}>Change password</Link>
                    <button role="menuitem" type="button" onClick={toggleTheme}>{theme === "dark" ? "Light mode" : "Dark mode"}</button>
                    <button role="menuitem" type="button" onClick={() => void signOut()}>Sign out</button>
                  </div>
                ) : null}
              </div>
            ) : (
              <Link className="text-btn" href="/login" onClick={(event) => { event.preventDefault(); onAuth("sign-in"); }}>Sign in</Link>
            )}
            <Link className="btn primary home-cta" href="/studio">Open Studio</Link>
          </div>
        </div>
      </header>
      <main id="main" tabIndex={-1}>{children}</main>
      <SiteFooter />
    </div>
  );
}
