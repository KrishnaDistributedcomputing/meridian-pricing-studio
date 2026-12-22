"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useDisplayFormat } from "@/lib/display-client";
import { call, message, readPackage, type Artifact, type Review, type Run, type Workspace } from "./workflow";
import { Results, TextSection } from "./results";
import css from "./assistant.module.css";

function sectionText(text: string) {
  if (typeof text !== "string") return JSON.stringify(text, null, 2);
  if (/^\s*[{[]/.test(text)) {
    try { return JSON.stringify(JSON.parse(text), null, 2); }
    catch { /* Keep unstructured text readable. */ }
  }
  return text;
}

function Documents({ artifacts }: { artifacts: Artifact[] }) {
  const draft = readPackage(artifacts);
  return <>
    {draft && <Results draft={draft} />}
    <h2>Versioned evidence</h2>
    {artifacts.map(a => <section key={JSON.stringify(a.ref)} className={"card " + css.card}>
      <div className={css.row}><h2>{a.title}</h2><span>{a.ref.kind} · v{a.ref.version}</span></div>
      <p>{a.summary}</p>
      {Object.entries(a.sections).map(([key, text]) => <TextSection key={key} title={key.replaceAll("_", " ")} text={sectionText(text)} />)}
    </section>)}
  </>;
}

type Receipt = { recordId: string; version: number; auditId: string };

export function PrivateReview({ reviewId }: { reviewId: string }) {
  const { dateTime } = useDisplayFormat();
  const [review, setReview] = useState<Review>();
  const [receipt, setReceipt] = useState<Receipt>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [clock, setClock] = useState(0);
  const [comment, setComment] = useState("");
  const [acknowledged, setAcknowledged] = useState(false);
  const [reload, refresh] = useState(0);
  useEffect(() => {
    const c = new AbortController();
    setClock(Date.now());
    const timer = window.setInterval(() => setClock(Date.now()), 10000);
    void call<Review>("review_read", { reviewId }, c.signal).then(value => {
      if (!c.signal.aborted) setReview(value);
    }).catch(cause => { if (!c.signal.aborted) setError(message(cause)); });
    return () => { c.abort(); window.clearInterval(timer); };
  }, [reviewId, reload]);
  const expired = review && Date.parse(review.expiresAt) <= clock;
  const pending = review?.status === "pending";
  const approved = review?.status === "approved";
  const status = receipt ? "committed" : (pending || approved) && expired ? "expired" : review?.status;

  async function decide(decision: "approved" | "rejected") {
    if (busy || expired || !pending || (decision === "approved" && !acknowledged)) return;
    setBusy(true);
    setError("");
    try {
      await call("review_decide", { reviewId, decision, comment: comment.trim() || undefined });
      setReview(undefined);
      setAcknowledged(false);
      refresh(v => v + 1);
    } catch (cause) { setError(message(cause)); }
    finally { setBusy(false); }
  }

  async function save() {
    if (busy || !review?.canCommit || !approved || expired || receipt) return;
    setBusy(true);
    setError("");
    try {
      const workspace = await call<Workspace>("workspace_context", {});
      const saved = await call<Receipt>("revision_commit", {
        workspaceId: workspace.workspaceId, customerId: review.customerId,
        reviewId, expectedVersion: review.expectedVersion,
        // A retry after a lost response reuses exactly the same operation key.
        idempotencyKey: "portal_save_" + reviewId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 116),
      });
      setReceipt(saved);
    } catch (cause) { setError(message(cause)); }
    finally { setBusy(false); }
  }

  return <div className={"page " + css.page}>
    <header className="page-head">
      <div><div className="kicker">Meridian · Private review</div>
        <h1>Review the draft</h1>
        <p>Approve only the versions shown below. Approval allows a private save. It never deploys resources or shares this package.</p>
      </div>
      <Link href="/assistant?tab=activity" className="btn">Activity &amp; saved drafts</Link>
    </header>
    {!review && !error && <p role="status">Checking access and versions…</p>}
    {review && <>
      <section className={"card " + css.card}>
        <div className={css.row}><h2>Package · {review.artifacts.length} documents</h2><strong role="status">{status}</strong></div>
        <p>Customer · {review.customerName || (review.customerId === "personal" ? "Personal draft" : review.customerId)} · {review.client}</p>
        <p>Destination · {review.recordId} · {review.expectedVersion ? "Based on v" + review.expectedVersion : "New record"}</p>
        {(pending || approved) && !receipt && <p>Review expires {dateTime(review.expiresAt)}</p>}
      </section>
      <Documents artifacts={review.artifacts} />
      <section className={"card " + css.card}>
        <h2>Decision · {status}</h2>
        {status === "pending" && <>
          <label>Review comment (optional)
            <textarea value={comment} onChange={e => setComment(e.target.value)} rows={2} maxLength={400} />
          </label>
          <label className={css.check}>
            <input type="checkbox" checked={acknowledged} onChange={e => setAcknowledged(e.target.checked)} />
            I reviewed the versions, costs and remaining gaps. Incomplete estimates stay provisional.
          </label>
          <div className={css.actions}>
            <button className="btn primary" disabled={busy || !acknowledged || !review.artifacts.length} onClick={() => decide("approved")}>Approve private save</button>
            <button className="btn" disabled={busy} onClick={() => decide("rejected")}>Reject draft</button>
          </div>
        </>}
        {status === "approved" && (review.canCommit
          ? <div><button className="btn primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save approved revision"}</button></div>
          : <p>Return to the requesting client to save the approved revision.</p>)}
        {status === "committed" && <p role="status">Saved privately{receipt && " · version " + receipt.version + " · audit " + receipt.auditId}. <Link href="/assistant?tab=activity">View saved drafts</Link></p>}
        {status && !["approved", "committed", "pending"].includes(status) &&
          <p>This review is closed. <Link href="/assistant">Prepare another draft</Link></p>}
      </section>
    </>}
    {error && <p className={css.alert} role="alert">{error} <button className="btn" type="button" onClick={() => {
      setError(""); setReview(undefined); setAcknowledged(false); refresh(v => v + 1);
    }}>Check status</button></p>}
  </div>;
}

function Revision({ recordId, version }: { recordId: string; version: number }) {
  const [artifacts, setArtifacts] = useState<Artifact[]>();
  const [error, setError] = useState("");
  useEffect(() => {
    const c = new AbortController();
    void call<{ artifacts: Artifact[] }>("revision_read", { recordId, version }, c.signal).then(data => {
      if (!c.signal.aborted) setArtifacts(data.artifacts);
    }).catch(cause => { if (!c.signal.aborted) setError(message(cause)); });
    return () => c.abort();
  }, [recordId, version]);
  if (error) return <p role="alert" className={css.alert}>{error}</p>;
  if (!artifacts) return <p role="status">Opening saved revision…</p>;
  return <Documents artifacts={artifacts} />;
}

export function Activity() {
  const { dateTime } = useDisplayFormat();
  const [runs, setRuns] = useState<Run[]>();
  const [error, setError] = useState("");
  const [active, setActive] = useState("");
  useEffect(() => {
    const c = new AbortController();
    void call<{ runs: Run[] }>("activity_list", {}, c.signal).then(data => {
      if (!c.signal.aborted) setRuns(data.runs);
    }).catch(cause => { if (!c.signal.aborted) setError(message(cause)); });
    return () => c.abort();
  }, []);
  const records = new Map<string, Run>();
  for (const run of runs || []) {
    if (run.recordId && run.version) records.set(run.recordId + "/" + run.version, run);
  }
  return <div className={"page " + css.page}>
    <header className="page-head">
      <div><div className="kicker">Ask Meridian</div>
        <h1>Activity and saved drafts</h1>
        <p>Open a saved revision or return to a private review from recent activity.</p>
      </div>
      <Link className="btn primary" href="/assistant">New draft</Link>
    </header>
    {error ? <p role="alert" className={css.alert}>{error}</p> : !runs ? <p role="status">Loading activity…</p> : <>
      <section className={"card " + css.card}>
        <h2>Saved revisions in recent activity</h2>
        {!records.size && <p className="muted">No saved packages in recent activity.</p>}
        {[...records].map(([key, item]) => <div key={key}>
          <button className="btn" type="button" aria-expanded={active === key} onClick={() => setActive(active === key ? "" : key)}>
            {active === key ? "Close" : "Open"} · v{item.version} · {dateTime(item.createdAt)} · {item.recordId?.slice(0, 8)}
          </button>
          {active === key && item.recordId && item.version && <Revision recordId={item.recordId} version={item.version} />}
        </div>)}
      </section>
      <section className={"card " + css.card}>
        <h2>Recent activity</h2>
        {!runs.length && <p>Run a draft to see activity here.</p>}
        {runs.map((run, i) => <div className={css.row} key={run.runId + "/" + i}>
          <div><strong>{run.name.replaceAll("_", " ")}</strong> · {run.status}
            <p className="muted">{dateTime(run.createdAt)} · {run.client} · {run.durationMs} ms · {run.runId}</p>
          </div>
          {run.reviewId && <Link className="btn" href={"/reviews/" + encodeURIComponent(run.reviewId)}>View review</Link>}
        </div>)}
      </section>
    </>}
  </div>;
}
