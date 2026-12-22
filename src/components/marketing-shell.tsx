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
  // Keep these pages public while giving the library and every design the workspace navigation.
  if (isNavActive(pathname, "/architectures")) return <Shell>{children}</Shell>;
  const title = mode === "create" ? "Create account" : mode === "forgot" ? "Reset password" : "Sign in";
  return (
    <>
      <PublicChrome onAuth={setMode}>{children}</PublicChrome>
      <Dialog title={title} open={mode !== null} onClose={() => setMode(null)}>
        {mode ? <AuthPanel initialMode={mode} heading={false} onMode={setMode} /> : null}
      </Dialog>
    </>
  );
}
