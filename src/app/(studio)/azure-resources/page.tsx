import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AzureResources } from "@/components/azure-resources";
import { userFromToken } from "@/lib/auth";

export const metadata = { title: "Azure resources", robots: { index: false, follow: false } };

export default async function AzureResourcesPage() {
  const user = await userFromToken((await cookies()).get("meridian_session")?.value);
  if (!user?.orgId) return null; // The studio layout handles sign-in and organization selection.
  if (!user.platformAdmin) redirect("/overview");
  return <AzureResources />;
}
