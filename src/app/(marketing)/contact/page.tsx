import type { Metadata } from "next";
import { ContactPage } from "@/components/contact-page";
import { pageMeta, SUPPORT_EMAIL } from "@/lib/agent/site";

export const metadata: Metadata = pageMeta({
  path: "/contact",
  title: "Contact — Meridian",
  description: `Reach AzureTools.wiki about Meridian at ${SUPPORT_EMAIL}. The studio is based in Toronto, Ontario.`,
});

export default function Page() {
  return <ContactPage />;
}
