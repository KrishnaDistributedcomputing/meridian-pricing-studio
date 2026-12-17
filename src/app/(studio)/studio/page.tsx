import { Suspense } from "react";
import { Home } from "@/components/home";

export default function StudioPage() {
  return (
    <Suspense fallback={<div className="page">Loading sheets…</div>}>
      <Home />
    </Suspense>
  );
}
