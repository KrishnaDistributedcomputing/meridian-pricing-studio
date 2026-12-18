import Link from "next/link";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { Shell } from "@/components/shell";
import { userFromToken } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function StudioLayout({ children }: { children: React.ReactNode }) {
  const jar = await cookies();
  const user = await userFromToken(jar.get("meridian_session")?.value);
  if (!user) {
    return (
      <Shell>
        <div className="page">
          <div className="kicker">Workspace</div>
          <h1>Sign in to open this view.</h1>
          <p>Overview, the catalog, the pricing guide, and size comparisons stay open. Studio, your sheets, saved estimates, and admin keep each account’s work private.</p>
          <Link className="btn primary" href="/login">Sign in</Link>
        </div>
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
