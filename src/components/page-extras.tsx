"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useState } from "react";
import { feedbackDraft } from "./feedback-draft";
import { Dialog } from "./ui";

const FeedbackForm = dynamic(() => import("./feedback-form").then((entry) => entry.FeedbackForm), {
  loading: () => <p role="status">Loading form…</p>,
});

export function PageExtras({ pathname, compact = false }: { pathname: string; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  if (pathname === "/feedback") return null;
  const params = new URLSearchParams({ page: pathname });
  if (pathname.startsWith("/s/")) params.set("sheet", pathname.split("/")[2] ?? "");
  const draft = feedbackDraft(params);
  return (
    <div className="page-extras">
      <div className="page-extras-row">
        <span className="muted">Have an idea or an issue with this page?</span>
        <div className="btn-row">
          {!compact && <Link href="/feedback" className="text-btn">Your feedback</Link>}
          <button type="button" className="btn quiet" onClick={() => setOpen(true)}>Send feedback</button>
        </div>
      </div>
      <Dialog open={open} onClose={() => setOpen(false)} title="Feedback on this page">
        <FeedbackForm key={pathname} initial={draft} onClose={() => setOpen(false)} />
      </Dialog>
    </div>
  );
}
