"use client";

import { createContext, useContext, useState } from "react";
import { Dialog } from "./ui";
import { AuthPanel, type AuthMode } from "./auth-panel";
import { PublicChrome } from "./public-chrome";

const AuthOpen = createContext<(mode: AuthMode) => void>(() => undefined);

export function useOpenAuth(): (mode: AuthMode) => void {
  return useContext(AuthOpen);
}

export function MarketingShell({ children }: { children: React.ReactNode }) {
  const [mode, setMode] = useState<AuthMode | null>(null);
  const title = mode === "create" ? "Create account" : mode === "forgot" ? "Reset password" : "Sign in";
  return (
    <AuthOpen.Provider value={setMode}>
      <PublicChrome onAuth={setMode}>{children}</PublicChrome>
      <Dialog title={title} open={mode !== null} onClose={() => setMode(null)}>
        {mode ? <AuthPanel initialMode={mode} heading={false} onMode={setMode} /> : null}
      </Dialog>
    </AuthOpen.Provider>
  );
}
