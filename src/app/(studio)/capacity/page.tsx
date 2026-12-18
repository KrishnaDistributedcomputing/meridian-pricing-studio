import { Suspense } from "react";
import { CapacityPage } from "@/components/capacity-page";

export const metadata = { title: "Capacity" };

export default function CapacityRoute() {
  return (
    <Suspense fallback={<div className="page">Loading capacity…</div>}>
      <CapacityPage />
    </Suspense>
  );
}
