import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { Shell } from "@/components/shell";
import { SignInGate } from "@/components/sign-in-gate";
import { userFromToken } from "@/lib/auth";

export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: "strict-origin" };

export const dynamic = "force-dynamic";

export default async function StudioLayout({ children }: { children: React.ReactNode }) {
  const jar = await cookies();
  const user = await userFromToken(jar.get("meridian_session")?.value);
  if (!user) {
    return (
      <Shell>
        <SignInGate />
      </Shell>
    );
  }
  // Signed in but in no active organization: create one or accept an invite first.
  if (!user.orgId) redirect("/welcome");
  return (
    <Shell username={user.username} role={user.role} org={{ id: user.orgId, name: user.orgName, role: user.orgRole ?? "member" }} platformAdmin={user.platformAdmin}>
      {children}
    </Shell>
  );
}
