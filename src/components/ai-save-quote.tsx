"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { AI_MODELS, deployment, type AiCost, type TokenRates } from "@/lib/ai/cost";
import { quoteAmounts, quoteInput, type AiQuoteInput } from "@/lib/ai/quote-input";
import { regionLabel } from "@/lib/azure/regions";
import { useDisplayFormat } from "@/lib/display-client";
import { forgetSession, loadSession, type ClientSession } from "@/lib/session-client";
import { CHANGED_EVENT } from "./api";
import { CostField } from "./cost-field";

const RETURN_KEY = "meridian.ai-quote-return";

export function resumeAiQuote() {
  try {
    const raw = window.sessionStorage.getItem(RETURN_KEY);
    if (!raw) return;
    window.sessionStorage.removeItem(RETURN_KEY);
    const draft = JSON.parse(raw);
    const input = quoteInput(draft?.input);
    if (input && typeof draft.name === "string" && Date.now() - draft.at < 30 * 60_000) return { input, name: draft.name };
  } catch { /* A missing or expired draft should leave the calculator usable. */ }
}

export function AiSaveQuote({ input, cost, initialName, close, updateRates }: {
  input: AiQuoteInput;
  cost: Extract<AiCost, { priced: true }>;
  initialName: string;
  close: () => void;
  updateRates: (rates: TokenRates) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(initialName);
  const [session, setSession] = useState<ClientSession | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [review, setReview] = useState<{ before: number; fetchedAt: string }>();
  const { money, settings, dateTime } = useDisplayFormat();
  const model = AI_MODELS.find(item => item.id === input.modelId)!;
  const { workload: w, currency = "USD", discountPct = 0 } = input;
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    void loadSession().then(setSession);
    return () => node.close();
  }, []);

  function signIn() {
    try {
      window.sessionStorage.setItem(RETURN_KEY, JSON.stringify({ input, name, at: Date.now() }));
      window.location.assign(session ? "/welcome" : "/login?next=%2Fai");
    } catch {
      setError("Allow session storage in this tab, or sign in from another tab and return here.");
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving || !name.trim() || session === undefined) return;
    if (!session?.org) return signIn();
    setSaving(true);
    setError("");
    try {
      const expected = quoteAmounts(cost);
      const response = await fetch("/api/ai/quotes", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ input, name, expected }),
      });
      const data = await response.json();
      if (response.status === 401) {
        forgetSession();
        setSession(null);
      }
      if (response.status === 409 && data.prices?.region === input.region && data.prices.currency === currency
          && data.prices.source === "live" && data.prices.rates) {
        setReview({ before: cost.monthly, fetchedAt: data.prices.fetchedAt });
        updateRates(data.prices.rates);
      }
      if (!response.ok) throw new Error(data.error || "The quote could not be saved.");
      if (response.status !== 201 || !data.ok || !data.id || data.version !== 1 ||
          data.region !== input.region || data.currency !== currency ||
          !Object.entries(expected).every(([key, value]) => data.amounts?.[key] === value)) {
        throw new Error("Could not confirm this quote. Check Calculator estimates before retrying.");
      }
      setSaved(encodeURIComponent(data.id));
      window.dispatchEvent(new Event(CHANGED_EVENT));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to confirm the save. Check Calculator estimates before retrying.");
    } finally { setSaving(false); }
  }

  return (
    <dialog ref={dialog} className="dialog" style={{ color: "var(--ink)" }} aria-labelledby="ai-save-title"
      onCancel={event => { event.preventDefault(); if (!saving) close(); }}>
      <header className="dialog-head">
        <h2 id="ai-save-title">{saved ? "Quote saved" : "Save AI quote"}</h2>
        <button type="button" className="icon-btn" disabled={saving} aria-label="Close" onClick={close}>×</button>
      </header>
      <form className="stack" onSubmit={submit}>
        {saved ? <p role="status" style={{ overflowWrap: "anywhere" }}><b>{name.trim()}</b> is now in Calculator estimates as version 1.</p> :
          <CostField label="Quote name" help="Use a name you can find later in Calculator estimates."
            example={"Support pilot · " + model.label + " · " + regionLabel(input.region)}>
            <input className="text-input" value={name} onChange={e => setName(e.target.value)} required maxLength={140} disabled={saving} />
          </CostField>}
        <div className="card pad">
          <b>{model.label} · {regionLabel(input.region)}</b>
          {!saved && review && <p role="status">
            Before {money(review.before, currency)} · Now {money(cost.monthly, currency)} per month.
            {review.fetchedAt && " Checked " + dateTime(review.fetchedAt) + "."}
          </p>}
          <p className="muted small">{cost.monthlyRequests.toLocaleString(settings.locale)} requests/month · {w.cachedPct}% cached · {w.batchPct}% Batch
            {w.embeddingTokens > 0 ? " · " + AI_MODELS.find(item => item.id === input.embeddingId)?.label : ""}</p>
          {discountPct > 0 && <p className="muted small">
            {money(cost.retailMonthly, currency)} before discount · {discountPct}% MACC discount · {money(cost.discountAmount, currency)} saved per month
          </p>}
          <p><b>{money(cost.monthly, currency)}</b> / month · <b>{money(cost.annual, currency)}</b> / year</p>
          <span className="muted small">{currency} · {deployment(model, w)} · Token charges only</span>
        </div>
        {saved ? <div className="btn-row">
          <Link className="btn primary" href={`/estimates/${saved}?v=1`}>Open saved quote</Link>
          <a className="btn" href={`/api/estimates/${saved}/download?v=1`}>Download Excel</a>
        </div> : <>
          <p className="muted small">{session === undefined ? "Checking your workspace…" : session?.org
            ? `Save a new estimate in ${session.org.name} with the workload, token prices and an Excel workbook. Azure prices are checked again before saving.`
            : "Your selections will stay in this tab. Review the quote again after you sign in."}</p>
          {error && <p className="warn" role="alert">{error}</p>}
          <div className="btn-row">
            <button type="submit" className="btn primary" disabled={saving || session === undefined || !name.trim()}>
              {saving ? "Checking Azure prices…" : !session?.org ? (session ? "Choose organization" : "Sign in to save") : "Save quote"}
            </button>
            <button type="button" className="btn" disabled={saving} onClick={close}>Cancel</button>
          </div>
        </>}
      </form>
    </dialog>
  );
}
