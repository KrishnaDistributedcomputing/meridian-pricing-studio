import { Suspense } from "react";
import { Catalog } from "@/components/catalog";

export default function CatalogPage() {
  return (
    <Suspense fallback={<div className="page">Loading catalog…</div>}>
      <Catalog />
    </Suspense>
  );
}
