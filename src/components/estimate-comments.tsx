"use client";

import { useDisplayFormat } from "@/lib/display-client";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { api } from "./api";

type Comment = { id: string; body: string; versionNumber: number | null; authorName: string; mine: boolean; createdAt: string | null };

/** Discussion on a calculator estimate. The imported pricing stays read-only. */
export function EstimateComments({ estimateId, version }: { estimateId: string; version: number }) {
  const { dateTime } = useDisplayFormat();
  const base = `/api/estimates/${encodeURIComponent(estimateId)}/comments`;
  const [comments, setComments] = useState<Comment[] | null>(null);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api<{ comments: Comment[] }>(base)
      .then((data) => setComments(data.comments))
      .catch((reason: Error) => setError(reason.message));
  }, [base]);
  useEffect(load, [load]);

  async function post(event: FormEvent) {
    event.preventDefault();
    if (!draft.trim()) return;
    setBusy(true);
    setError("");
    try {
      await api(base, { method: "POST", body: JSON.stringify({ body: draft, version }) });
      setDraft("");
      load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "That comment was not saved.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(commentId: string) {
    setError("");
    try {
      await api(`${base}/${encodeURIComponent(commentId)}`, { method: "DELETE" });
      load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "That comment was not removed.");
    }
  }

  return (
    <section className="card pad stack comments" aria-labelledby="comments-title">
      <div>
        <h2 id="comments-title">Comments</h2>
        <p className="muted">Imported pricing can’t be changed here. Leave a comment to flag a question or a correction; upload a new version to change the numbers.</p>
      </div>
      <form className="stack" onSubmit={post}>
        <textarea className="text-input" rows={3} maxLength={2000} value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Add a comment" aria-label="Comment" />
        <div className="btn-row"><button className="btn primary" type="submit" disabled={busy || !draft.trim()}>Comment</button></div>
      </form>
      {error ? <p className="error" role="alert">{error}</p> : null}
      {comments === null ? <p className="muted">Loading comments…</p> : comments.length === 0 ? <p className="muted">No comments yet.</p> : (
        <ul className="comment-list">
          {comments.map((comment) => (
            <li key={comment.id}>
              <p className="comment-meta">
                <strong>{comment.authorName}</strong>
                <span className="muted">{comment.createdAt ? dateTime(comment.createdAt) : ""}{comment.versionNumber ? ` · on v${comment.versionNumber}` : ""}</span>
                {comment.mine ? <button type="button" className="text-btn" onClick={() => void remove(comment.id)}>Remove</button> : null}
              </p>
              <p className="comment-body">{comment.body}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
