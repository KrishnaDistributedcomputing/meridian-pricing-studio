"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { REGIONS } from "@/lib/azure/regions";
import {
  CATEGORY_LABEL, FEEDBACK_CATEGORIES, FEEDBACK_PRODUCTS, FEEDBACK_TYPES,
  PRODUCT_LABEL, TYPE_LABEL, sanitizeFeedback, type FeedbackItem, type FeedbackType,
} from "@/lib/feedback-core";
import { api } from "./api";
import { feedbackDraft, saveForSignIn, takeDraft, type Draft } from "./feedback-draft";
import s from "./feedback-page.module.css";

const choices = {
  bug: {
    icon: <path d="M8 10V8a4 4 0 0 1 8 0v2m-9 0h10v5a5 5 0 0 1-10 0zm5 4v6M7 11 4 9V7m13 4 3-2V7M7 14H3m14 0h4M7.5 17 4 19v2m12.5-4 3.5 2v2M10 4 8 2m6 2 2-2"/>,
    hint: "Something went wrong",
    prompt: "What did you do, what happened, and what did you expect?",
  },
  feature: {
    icon: <path d="M9 17c0-4-4-4-4-9a7 7 0 0 1 14 0c0 5-4 5-4 9zm0 3h6m-5 2h4m-2-5v-6m-2-2 2 2 2-2"/>,
    hint: "I have an idea",
    prompt: "What would you like to do? Describe how the new feature would help.",
  },
  both: {
    icon: <path d="m12 3 10 5-10 5L2 8zm-10 9 10 5 10-5M2 16l10 5 10-5"/>,
    hint: "A bug and an idea",
    prompt: "How can we reproduce the problem? What change would improve the experience?",
  },
} satisfies Record<FeedbackType, { icon: React.ReactNode; hint: string; prompt: string }>;

type Props = {
  initial: Draft;
  guest?: boolean;
  resume?: string | null;
  onSent?: (item: FeedbackItem) => void;
  onClose?: () => void;
};

function hasPricing(draft: Draft) {
  return Boolean(draft.category !== "other" || draft.region || draft.service || draft.sku || draft.expected);
}

export function FeedbackForm({ initial, guest, resume, onSent, onClose }: Props) {
  const [draft, setDraft] = useState(initial);
  const [expanded, setExpanded] = useState(hasPricing(initial));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [restored, setRestored] = useState(false);
  const [sent, setSent] = useState<FeedbackItem | null>(null);
  const resumed = useRef("");
  const receipt = useRef<HTMLHeadingElement>(null);
  const product = useRef<HTMLSelectElement>(null);
  const quick = Boolean(onClose);

  useEffect(() => {
    if (guest || !resume || resumed.current === resume) return;
    resumed.current = resume;
    const pending = takeDraft(resume);
    const current = new URL(window.location.href);
    current.searchParams.delete("resume");
    window.history.replaceState(null, "", current.pathname + current.search + current.hash);
    if (pending) {
      setDraft(pending);
      setExpanded(hasPricing(pending));
      setRestored(true);
    } else setError("The saved draft expired or is unavailable in this tab. Please enter your feedback again.");
  }, [resume, guest]);

  useEffect(() => { if (sent) receipt.current?.focus(); }, [sent]);

  function change(patch: Partial<Draft>) {
    setDraft((previous) => ({ ...previous, ...patch }));
    setError("");
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const parsed = sanitizeFeedback(draft);
    if (!parsed.ok) return setError(parsed.error);
    setError("");
    setBusy(true);
    if (guest) {
      try {
        window.location.assign(saveForSignIn(parsed.feedback));
      } catch {
        setError("This browser could not keep your draft. Copy your text before signing in.");
        setBusy(false);
      }
      return;
    }
    try {
      const { item } = await api<{ item: FeedbackItem }>("/api/feedback", {
        method: "POST", body: JSON.stringify(parsed.feedback),
      });
      setSent(item);
      setDraft(feedbackDraft());
      setExpanded(false);
      setRestored(false);
      onSent?.(item);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not send feedback.");
    } finally {
      setBusy(false);
    }
  }

  if (sent) return (
    <section className={s.confirm}>
      <svg aria-hidden="true" viewBox="0 0 24 24"><path d="m5 12 4 4L19 6" /></svg>
      <h2 ref={receipt} tabIndex={-1}>Feedback sent</h2>
      <p role="status">The Meridian team received your feedback on <strong>{PRODUCT_LABEL[sent.product]}</strong>.</p>
      <p className={s.receipt}>{TYPE_LABEL[sent.type]} · {sent.summary}</p>
      {quick ? <div className="btn-row">
        <Link href="/feedback" className="btn primary">View your feedback</Link>
        <button type="button" className="btn quiet" onClick={onClose}>Close</button>
      </div> : <button type="button" className="btn quiet" onClick={() => {
        setSent(null);
        requestAnimationFrame(() => product.current?.focus());
      }}>Send more feedback</button>}
    </section>
  );

  return <form className={s.form} onSubmit={send} aria-label="Product feedback">
    {restored ? <p role="status" className={s.restore}>Draft restored. Review your feedback, then select Send feedback.</p> : null}
    <fieldset disabled={busy} className={s.fields}>
      <legend className="visually-hidden">Product feedback</legend>
      <label className={s.field}>
        <span>Product name</span>
        <select name="product" ref={product} required className="text-input" value={draft.product}
          onChange={(event) => change({ product: event.target.value as Draft["product"] })}>
          <option value="" disabled>Select a product</option>
          {FEEDBACK_PRODUCTS.map((id) => <option key={id} value={id}>{PRODUCT_LABEL[id]}</option>)}
        </select>
      </label>
      <fieldset className={s.types}>
        <legend>Feedback type</legend>
        <div className={s.choices}>
          {FEEDBACK_TYPES.map((id) => (
            <label key={id} className={s.choice}>
              <input type="radio" name="type" value={id} required checked={id === draft.type}
                aria-label={TYPE_LABEL[id]} onChange={() => change({ type: id })}/>
              <svg aria-hidden="true" viewBox="0 0 24 24">{choices[id].icon}</svg>
              <strong>{TYPE_LABEL[id]}</strong>
              <small>{choices[id].hint}</small>
            </label>
          ))}
        </div>
      </fieldset>
      <label className={s.field}>
        <span>Summary</span>
        <input name="summary" className="text-input" required minLength={4} maxLength={160}
          placeholder={draft.type === "bug" ? "What stopped working?" : draft.type === "feature" ? "What would you like to add?" : "Describe it in one sentence"}
          value={draft.summary} onChange={(event) => change({ summary: event.target.value })} />
      </label>
      <label className={s.field}>
        <span>Details <small>Optional</small></span>
        <textarea name="details" className="text-input" maxLength={4000} rows={quick ? 3 : 4}
          placeholder={draft.type ? choices[draft.type].prompt : "Tell us what happened or what would make the product more useful."}
          value={draft.details} onChange={(event) => change({ details: event.target.value })} />
      </label>
      <details open={expanded} onToggle={(event) => setExpanded(event.currentTarget.open)} className={s.pricing}>
        <summary>Azure pricing details <small>Optional</small></summary>
        <div className={s.options}>
          <label className={s.field}>
            <span>Topic</span>
            <select name="category" className="text-input" value={draft.category}
              onChange={(event) => change({ category: event.target.value as Draft["category"] })}>
              {FEEDBACK_CATEGORIES.map((id) => <option key={id} value={id}>{CATEGORY_LABEL[id]}</option>)}
            </select>
          </label>
          <label className={s.field}>
            <span>Azure service</span>
            <input name="service" className="text-input" maxLength={140} placeholder="Virtual Machines"
              value={draft.service} onChange={(event) => change({ service: event.target.value })}/>
          </label>
          <label className={s.field}>
            <span>SKU, tier or meter</span>
            <input name="sku" className="text-input" maxLength={140} placeholder="Standard_D4s_v5"
              value={draft.sku} onChange={(event) => change({ sku: event.target.value })}/>
          </label>
          <label className={s.field}>
            <span>Region</span>
            <select name="region" className="text-input" value={draft.region} onChange={(event) => change({ region: event.target.value })}>
              <option value="">Any or not sure</option>
              {draft.region && !REGIONS.some((r) => r.id === draft.region) ? <option value={draft.region}>{draft.region}</option> : null}
              {REGIONS.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </label>
          <label className={s.field}>
            <span>Expected price or source</span>
            <input name="expected" className="text-input" maxLength={500} placeholder="Rate, currency and public pricing source"
              value={draft.expected} onChange={(event) => change({ expected: event.target.value })}/>
          </label>
        </div>
      </details>
      {draft.sheetId || draft.page ? <div className={s.context}>
        <span>Attached page · {draft.sheetId ? <Link href={"/s/" + encodeURIComponent(draft.sheetId)}>What-if sheet</Link> : draft.page}</span>
        <button type="button" className="text-btn" onClick={() => change({ sheetId: "", page: "" })}>Remove link</button>
      </div> : null}
    </fieldset>
    {error ? <p role="alert" className={s.error}>{error}</p> : null}
    <div className={s.actions}>
      <p>Leave out customer data, passwords and access keys.</p>
      <div className="btn-row">
        {quick ? <button className="btn quiet" type="button" disabled={busy} onClick={onClose}>Cancel</button> : null}
        <button className="btn primary" type="submit" disabled={busy}>
          {busy ? (guest ? "Opening sign-in…" : "Sending…") : (guest ? "Sign in to send" : "Send feedback")}
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round">
            <path d={guest ? "M4 12h16m-6-6 6 6-6 6" : "M21 3 3 10l8 3 3 8 7-18Zm0 0L11 13"} />
          </svg>
        </button>
      </div>
    </div>
    {guest ? <p className={s.draftNote}>This tab keeps your draft for up to 30 minutes while you sign in. You can review it before sending.</p> : null}
  </form>;
}
