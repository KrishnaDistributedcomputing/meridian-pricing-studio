import { useState } from "react";
import { api } from "../api";
import { Dialog, Field } from "../ui";

export function MailDialog({ id, open, name, onClose }: { id: string; open: boolean; name: string; onClose: () => void }) {
  const [to, setTo] = useState("");
  const [note, setNote] = useState("");
  const [result, setResult] = useState<{ text: string; smtpConfigured: boolean; sent?: boolean; shareUrl?: string } | null>(null);
  return (
    <Dialog title="Email this estimate" open={open} onClose={onClose}>
      <form className="stack" onSubmit={(event) => {
        event.preventDefault();
        void api<{ text: string; smtpConfigured: boolean; sent?: boolean; shareUrl?: string }>(`/api/sheets/${id}/email`, { method: "POST", body: JSON.stringify({ to, note, subject: name }) })
          .then(setResult)
          .catch((reason: Error) => setResult({ text: reason.message, smtpConfigured: false }));
      }}>
        <Field label="To"><input className="text-input" value={to} onChange={(event) => setTo(event.target.value)} placeholder="name@company.com" /></Field>
        <Field label="Note"><textarea className="text-input" value={note} onChange={(event) => setNote(event.target.value)} /></Field>
        <button className="btn primary" type="submit">Prepare email</button>
      </form>
      {result ? (
        <div className="stack" style={{ marginTop: 12 }}>
          <p>{result.smtpConfigured ? "A server mailbox is configured, so this can send directly." : "No mailbox is configured. Use your own mail app or copy the summary."}</p>
          <textarea className="text-input" readOnly value={result.text} />
          <div className="btn-row">
            <a className="btn quiet" href={`mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(name)}&body=${encodeURIComponent(result.text)}`}>Open mail app</a>
            <button type="button" className="btn quiet" onClick={() => void navigator.clipboard.writeText(result.text)}>Copy summary</button>
          </div>
          {result.shareUrl ? <a href={result.shareUrl}>Read-only quote link</a> : null}
        </div>
      ) : null}
    </Dialog>
  );
}
