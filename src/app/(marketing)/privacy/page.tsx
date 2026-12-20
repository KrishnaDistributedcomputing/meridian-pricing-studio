import type { Metadata } from "next";
import { PrivacyPage } from "@/components/privacy-page";
import { pageMeta } from "@/lib/agent/site";

export const metadata: Metadata = pageMeta({
  path: "/privacy",
  title: "Privacy — Meridian",
  description: "How Meridian stores accounts, sessions, what-if sheets, and share links, and what a retail price query sends to Microsoft.",
});

export default function Page() {
  return <PrivacyPage />;
}
