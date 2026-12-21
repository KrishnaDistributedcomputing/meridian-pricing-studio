import type { Metadata } from "next";
import { Suspense } from "react";
import { ResetPassword } from "@/components/reset-password";

export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: "strict-origin" };

export default function ResetPage() {
  return (
    <Suspense fallback={<div className="page">Loading…</div>}>
      <ResetPassword />
    </Suspense>
  );
}
