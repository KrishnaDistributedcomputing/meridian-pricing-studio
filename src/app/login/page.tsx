"use client";

import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { AuthPanel, type AuthMode } from "@/components/auth-panel";
import { SiteFooter } from "@/components/site-footer";

export function LoginScreen({ mode, next, sso }: { mode: AuthMode; next?: string; sso?: string | null }) {
  return (
    <>
    <main className="login">
      <section className="login-story">
        <div>
          <div className="kicker" style={{ color: "#ffffff" }}>Meridian</div>
          <h1>Price an Azure estate without the spreadsheet fog.</h1>
          <div className="facts">
            <div>Live retail meters from Microsoft, including reservations and savings plans, across dozens of Azure regions.</div>
            <div>A full project bill of materials for virtual machines, disks, Kubernetes, databases, and egress.</div>
            <div>Share a read-only quote for 90 days, or keep editing the sheet with your team.</div>
          </div>
        </div>
        <p style={{ color: "#ffffff", maxWidth: "46ch" }}>
          Meridian is an independent studio at pricing.azuretools.wiki. Prices are Microsoft retail rates. USD is the authoritative currency. Other currencies are reference estimates from the same public API. This sign-in page opens the studio, where those meters are applied to a saved sheet.
        </p>
      </section>
      <section className="login-form">
        <div className="login-card">
          <AuthPanel initialMode={mode} next={next} sso={sso} />
        </div>
      </section>
    </main>
    <SiteFooter />
    </>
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
