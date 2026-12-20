import type { Metadata } from "next";
import { cookies } from "next/headers";
import { AuthLayout } from "@/components/auth-layout";
import { JoinPanel } from "@/components/join-panel";
import { userFromToken } from "@/lib/auth";
import { inviteDetails, listMyOrgs } from "@/lib/orgs";

export const dynamic = "force-dynamic";
// Invite links carry a secret: never index them or send them on as a referrer.
export const metadata: Metadata = { title: "Join an organization — Meridian", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function JoinPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const valid = /^[A-Za-z0-9_-]{20,80}$/.test(token);
  const invite = valid ? await inviteDetails(token) : null;
  const jar = await cookies();
  const user = await userFromToken(jar.get("meridian_session")?.value);
  const alreadyMember = Boolean(invite && user && (await listMyOrgs(user.id)).some((org) => org.id === invite.orgId));
  return (
    <AuthLayout
      pitch={
        invite ? (
          <>
            <h1>You&apos;re invited to {invite.orgName}.</h1>
            <ul className="login-facts">
              <li>Work on the organization&apos;s what-if sheets, saved estimates and customers.</li>
              <li>Join as {invite.role === "admin" ? "an admin: manage people, customers and roles" : "a member: create and edit your own estimates"}.</li>
              <li>Already in other organizations? Switch between them from the sidebar.</li>
            </ul>
          </>
        ) : undefined
      }
    >
      <JoinPanel
        token={token}
        invite={invite ? { orgName: invite.orgName, role: invite.role } : null}
        signedInAs={user ? user.displayName || user.username : null}
        alreadyMember={alreadyMember}
      />
    </AuthLayout>
  );
}
