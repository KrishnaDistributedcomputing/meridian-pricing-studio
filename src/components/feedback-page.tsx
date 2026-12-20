"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useDisplayFormat } from "@/lib/display-client";
import { CATEGORY_LABEL, PRODUCT_LABEL, STATUS_LABEL, TYPE_LABEL, type FeedbackItem } from "@/lib/feedback-core";
import { api } from "./api";
import { feedbackDraft } from "./feedback-draft";
import { FeedbackForm } from "./feedback-form";
import { FeedbackInbox } from "./feedback-inbox";
import s from "./feedback-page.module.css";

function History({ items }: { items: FeedbackItem[] }) {
  const { dateTime } = useDisplayFormat();
  const [shown, setShown] = useState(5);
  return <section className={s.history} aria-labelledby="feedback-history">
    <h2 id="feedback-history">Your feedback <span>{items.length}</span></h2>
    <ul>
      {items.slice(0, shown).map((item) => <li key={item.id}>
        <div className={s.row}>
          <span>{PRODUCT_LABEL[item.product]}</span>
          <span className={`pill status-${item.status}`}>{STATUS_LABEL[item.status]}</span>
        </div>
        <details>
          <summary>{item.summary}</summary>
          {item.details ? <p>{item.details}</p> : null}
          {item.category !== "other" ? <p>{CATEGORY_LABEL[item.category]}</p> : null}
          {item.service || item.sku || item.region ? <p>{[item.service, item.sku, item.region].filter(Boolean).join(" · ")}</p> : null}
          {item.expected ? <p>Expected · {item.expected}</p> : null}
          {item.sheetId ? <Link href={"/s/" + encodeURIComponent(item.sheetId)}>View sheet</Link> : null}
          <p>Reference · {item.id}</p>
        </details>
        <small>{TYPE_LABEL[item.type]} · {dateTime(item.createdAt)}</small>
        {item.adminNote ? <p className={s.reply}><strong>Meridian team</strong>{item.adminNote}</p> : null}
      </li>)}
    </ul>
    {items.length > shown ? <button type="button" className="text-btn" onClick={() => setShown(shown + 5)}>Show more</button> : null}
  </section>;
}

function NextSteps({ guest }: { guest: boolean }) {
  return <section className={s.next}>
    <h2>What happens next?</h2>
    <ol>
      <li><strong>Send your feedback</strong><span>{guest ? "Sign in to submit it under your account." : "Your report goes to the Meridian team."}</span></li>
      <li><strong>Team review</strong><span>We review the issue or idea for the product you selected.</span></li>
      <li><strong>Follow progress</strong><span>Return here to see the status and any replies from the team.</span></li>
    </ol>
    {guest ? <Link href="/login?next=%2Ffeedback" className={s.signIn}>Sign in to see your feedback →</Link> : null}
  </section>;
}

export function FeedbackPage({ guest = false }: { guest?: boolean }) {
  const params = useSearchParams();
  // Retire the one-time login key without remounting the restored form.
  const context = new URLSearchParams(params.toString());
  context.delete("resume");
  const [mine, setMine] = useState<FeedbackItem[] | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [inbox, setInbox] = useState(params.get("tab") === "inbox");
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (guest) return;
    const controller = new AbortController();
    setError("");
    void api<{ items: FeedbackItem[]; canManage: boolean }>("/api/feedback", { signal: controller.signal })
      .then((result) => {
        if (controller.signal.aborted) return;
        setCanManage(result.canManage);
        setMine((current) => [
          ...(current ?? []).filter((item) => !result.items.some((saved) => item.id === saved.id)), ...result.items,
        ]);
      })
      .catch(() => { if (!controller.signal.aborted) setError("Could not load your feedback history."); });
    return () => controller.abort();
  }, [guest, retry]);

  const reviewing = !guest && canManage && inbox;
  return <main className={`page ${s.page}`}>
    <header className={s.header}>
      <div>
        <h1>Product feedback</h1>
        <p>{reviewing ? "Review submissions and reply to the people who sent them." : "Report a bug, request a feature or tell us about both."}</p>
      </div>
      {!guest && canManage ? <div className={s.tabs} role="group" aria-label="Feedback view">
        <button type="button" aria-pressed={!reviewing} onClick={() => { setInbox(false); setRetry((value) => value + 1); }}>New feedback</button>
        <button type="button" aria-pressed={reviewing} onClick={() => setInbox(true)}>Inbox</button>
      </div> : null}
    </header>
    {reviewing ? <FeedbackInbox /> : null}
    <div className={s.layout} hidden={reviewing}>
      <section className={s.panel} aria-label="New feedback">
        <FeedbackForm key={context.toString()} initial={feedbackDraft(context)}
          guest={guest} resume={params.get("resume")}
          onSent={(item) => setMine((current) => [item, ...(current ?? []).filter((row) => row.id !== item.id)])}/>
      </section>
      <aside className={s.side}>
        {error ? <p role="alert">{error} <button className="text-btn" type="button" onClick={() => setRetry((value) => value + 1)}>Retry</button></p> : null}
        {!guest && !mine && !error ? <p role="status">Loading your feedback…</p> : null}
        {!guest && mine?.length ? <History items={mine} /> : <NextSteps guest={guest} />}
      </aside>
    </div>
  </main>;
}
