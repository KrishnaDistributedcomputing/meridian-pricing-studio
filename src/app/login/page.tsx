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
        <a className="login-brand" href="/">
          <span className="login-mark" aria-hidden="true">M</span>
          <span>Meridian</span>
        </a>
        <div className="login-pitch">
          <h1>Price an Azure estate without the spreadsheet fog.</h1>
          <ul className="login-facts">
            <li>Live Microsoft retail rates, including reservations and savings plans, across dozens of Azure regions.</li>
            <li>A full bill of materials for VMs, disks, Kubernetes, databases and networking.</li>
            <li>Share a read-only quote with a client, or keep refining the estimate with your team.</li>
          </ul>
        </div>
        <p className="login-fine">
          Independent tool, not affiliated with Microsoft. Prices are Microsoft retail list rates; USD is authoritative and other currencies are estimates.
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
