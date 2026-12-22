import { WORKSPACE_HOME } from "@/lib/safe-next";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AuthLayout } from "@/components/auth-layout";
import { WelcomePanel } from "@/components/welcome-panel";
import { userFromToken } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Set up your organization — Meridian", robots: { index: false } };

export default async function WelcomePage({ searchParams }: { searchParams: Promise<{ new?: string }> }) {
  const jar = await cookies();
  const user = await userFromToken(jar.get("meridian_session")?.value);
  if (!user) redirect("/login?next=/welcome");
  const another = (await searchParams).new === "1";
  if (user.orgId && !another) redirect(WORKSPACE_HOME);
  return (
    <AuthLayout
      pitch={
        <>
          <h1>Your team&apos;s private pricing workspace.</h1>
          <ul className="login-facts">
            <li>Sheets, saved estimates and customers belong to the organization, not to one person.</li>
            <li>Invite colleagues with a single-use link, as admins or members.</li>
            <li>Belong to several organizations and switch between them from the sidebar.</li>
          </ul>
        </>
      }
    >
      <WelcomePanel name={user.displayName || user.username} hasOrg={Boolean(user.orgId)} />
    </AuthLayout>
  );
}
