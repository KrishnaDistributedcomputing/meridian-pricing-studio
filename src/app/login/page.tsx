"use client";

import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { AuthPanel, type AuthMode } from "@/components/auth-panel";
import { AuthLayout } from "@/components/auth-layout";

export function LoginScreen({ mode, next, sso }: { mode: AuthMode; next?: string; sso?: string | null }) {
  return (
    <AuthLayout>
      <AuthPanel initialMode={mode} next={next} sso={sso} />
    </AuthLayout>
  );
}

function LoginForm() {
  const params = useSearchParams();
  const requested = params.get("mode");
  const mode: AuthMode = requested === "create" ? "create" : requested === "forgot" ? "forgot" : "sign-in";
  return <LoginScreen mode={mode} next={params.get("next") ?? undefined} sso={params.get("sso")} />;
}

export default function LoginPage() {
  return (
    <Suspense fallback={<LoginScreen mode="sign-in" />}>
      <LoginForm />
    </Suspense>
  );
}
