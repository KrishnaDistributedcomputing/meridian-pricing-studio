"use client";

import { usePathname } from "next/navigation";
import { isNavActive } from "@/lib/nav";
import { Shell } from "./shell";
import { useState } from "react";
import { Dialog } from "./ui";
import { AuthPanel, type AuthMode } from "./auth-panel";
import { PublicChrome } from "./public-chrome";

export function MarketingShell({ children }: { children: React.ReactNode }) {
  const [mode, setMode] = useState<AuthMode | null>(null);
  const pathname = usePathname();
  const [returnTo, setReturnTo] = useState("/");
  function openAuth(request: AuthMode) {
    // Only send public anchors and the selected cost model through OAuth.
    const { hash, search } = window.location;
    const model = pathname === "/" ? new URLSearchParams(search).get("model") : null;
    const query = model && /^[a-z0-9-]{1,64}$/.test(model) ? "?model=" + model : "";
    const section = /^#[a-z0-9-]{1,80}$/i.test(hash) ? hash : "";
    setReturnTo(pathname + query + section);
    setMode(request);
  }
  // Keep these pages public while giving the library and every design the workspace navigation.
  if (isNavActive(pathname, "/architectures")) return <Shell>{children}</Shell>;
  const title = mode === "create" ? "Create account" : mode === "forgot" ? "Reset password" : "Sign in";
  return (
    <>
      <PublicChrome onAuth={openAuth}>{children}</PublicChrome>
      <Dialog title={title} open={mode !== null} onClose={() => setMode(null)}>
        {mode ? <AuthPanel initialMode={mode} heading={false} next={returnTo} onMode={setMode} onAuthenticated={() => setMode(null)} /> : null}
      </Dialog>
    </>
  );
}
