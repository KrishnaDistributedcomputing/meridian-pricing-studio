import { Suspense } from "react";
import { FeedbackPage } from "@/components/feedback-page";

export const metadata = { title: "Feedback" };

export default function FeedbackRoute() {
  return (
    <Suspense fallback={<div className="page">Loading feedback…</div>}>
      <FeedbackPage />
    </Suspense>
  );
}
