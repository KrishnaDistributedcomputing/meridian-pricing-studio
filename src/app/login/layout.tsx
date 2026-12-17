import type { Metadata } from "next";
import { pageMeta } from "@/lib/agent/site";

export const metadata: Metadata = pageMeta({
  path: "/login",
  title: "Sign in — Meridian",
  description: "Sign in or create a Meridian account to price Azure estates, save sheets, and share a read-only quote.",
});

export default function LoginLayout({ children }: { children: React.ReactNode }) {
  return children;
}