"use client";

import { useRef, useState } from "react";
import { api } from "./api";
import { Dialog, Field } from "./ui";

type Preview = {
  to: string[]; subject: string; text: string; shareUrl: string;
  canLink: boolean; smtpConfigured: boolean; review: string;
};

export function MailDialog({id, onClose}: {id: string; onClose: () => void}) {
  const [to, setTo] = useState("");
  const [note, setNote] = useState("");
  const [link, setLink] = useState("");
  const [result, setResult] = useState<Preview>();
  const [confirmed, setConfirmed] = useState(false);
  const [sent, setSent] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const root = "/api/sheets/" + encodeURIComponent(id);

  function reset() {
    setResult(undefined);
    setConfirmed(false);
    setError("");
    setNotice("");
    setBlocked(false);
  }

  async function act(mode: "review" | "add" | "remove" | "send") {
    if (pending.current || sent || (mode === "send" && (!result?.review || !confirmed || blocked))) return;
    pending.current = true;
    setBusy(true);
    setNotice("");
    setError("");
    try {
      if (mode === "send") {
        const status = await api<{sent: boolean}>(root + "/email/send", {
          method: "POST", body: JSON.stringify({to, note, link, confirmed, review: result!.review}),
        });
        if (!status.sent) throw new Error("The mail server did not confirm submission.");
        setSent(true);
        return;
      }
      let token = link;
      reset();
      if (mode === "add") {
        const created = await api<{token: string}>(root + "/links", {method: "POST", body: "{}"});
        token = created.token;
        setLink(token);
      } else if (mode === "remove" && token) {
        await api(root + "/links/" + encodeURIComponent(token), {method: "DELETE"});
        token = "";
        setLink("");
      }
      setResult(await api<Preview>(root + "/email", {method: "POST", body: JSON.stringify({to, note, link: token})}));
    } catch (reason) {
      if (mode === "send") setBlocked(true);
      setError(reason instanceof Error ? reason.message : "The request did not complete.");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return <Dialog title="Email this estimate" open onClose={onClose} closeDisabled={busy}>
    <div className="stack" style={{overflowWrap: "anywhere"}}>
      {!result ? <form className="stack" onSubmit={event => {event.preventDefault(); void act("review");}}>
        <Field label="To"><input required autoComplete="off" className="text-input" maxLength={2700} disabled={busy}
          value={to} onChange={event => setTo(event.target.value)} placeholder="name@company.com" /></Field>
        <p>Enter up to ten addresses separated by commas. Recipients can see all addresses.</p>
        <Field label="Note"><textarea className="text-input" maxLength={1000} disabled={busy} value={note}
          onChange={event => setNote(event.target.value)} /></Field>
        <p>Previewing does not send mail or create a link.</p>
        <button className="btn primary" type="submit" disabled={busy}>Preview email</button>
      </form> : sent ? <p role="status">The mail server accepted the email for {result.to.join(", ")}. {result.shareUrl ? "The read-only link was included." : "No quote link was included."}</p> : <>
        <p><strong>To</strong> {result.to.join(", ")}</p>
        <p><strong>Subject</strong> {result.subject}</p>
        <textarea aria-label="Email preview" className="text-input" style={{minHeight: "11rem"}} readOnly value={result.text} />
        {!link && <p>No quote link included. {result.canLink && "Creating a link gives anyone with it read access to this sheet and future edits for 90 days."}</p>}
        {result.canLink && !link && <button className="btn quiet" disabled={busy} onClick={()=>void act("add")}>Create and include read-only link</button>}
        <div className="btn-row">
          <button className="btn quiet" disabled={busy} onClick={reset}>Edit message</button>
          {!busy && !blocked && <a className="btn quiet" href={"mailto:" + result.to.map(encodeURIComponent).join(",") + "?subject=" + encodeURIComponent(result.subject) + "&body=" + encodeURIComponent(result.text)}>Open mail app</a>}
          <button className="btn quiet" disabled={busy} onClick={async () => {
            try { await navigator.clipboard.writeText(result.text); setNotice("Summary copied."); }
            catch { setNotice("Select the preview and copy the text manually."); }
          }}>Copy summary</button>
        </div>
        {result.smtpConfigured ? <>
          <label><input type="checkbox" disabled={busy || blocked} checked={confirmed} onChange={event=>setConfirmed(event.target.checked)} /> I confirm the recipients and agree to send {result.shareUrl ? "with the read-only link" : "without a quote link"}.</label>
          <button className="btn primary" disabled={busy || blocked || !confirmed} onClick={()=>void act("send")}>Send email</button>
        </> : <p>No server mailbox is configured. Copy the summary or open your mail app to send it yourself.</p>}
      </>}
      {link && !sent && <div>
        <p>The read-only link is active even if you close this window. You can revoke it here or under Share.</p>
        <button className="btn quiet" disabled={busy} onClick={()=>void act("remove")}>Revoke and remove link</button>
      </div>}
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
    </div>
  </Dialog>;
}
