import { Suspense } from "react";
import { ResetPassword } from "@/components/reset-password";

export default function ResetPage() {
  return (
    <Suspense fallback={<div className="page">Loading…</div>}>
      <ResetPassword />
    </Suspense>
  );
}
