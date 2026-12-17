import { Suspense } from "react";
import { AdminConsole } from "@/components/admin-console";

export default function AdminPage() {
  return (
    <Suspense fallback={<div className="page">Loading admin…</div>}>
      <AdminConsole />
    </Suspense>
  );
}
