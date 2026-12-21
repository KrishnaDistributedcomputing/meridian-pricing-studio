import { useEffect, useState } from "react";
import { useDisplayFormat } from "@/lib/display-client";
import { api } from "../api";
import { useConfirm } from "../confirm-dialog";
import { Dialog, Field } from "../ui";

export function ShareDialog({ id, open, owner, onClose }: { id: string; open: boolean; owner: boolean; onClose: () => void }) {
  const { dateTime } = useDisplayFormat();
  const [username, setUsername] = useState("");
  const [permission, setPermission] = useState("view");
  const [shares, setShares] = useState<{ username: string; permission: string }[]>([]);
  const [links, setLinks] = useState<{ token: string; revoked: boolean; expired?: boolean; expiresAt?: string }[]>([]);
  const [message, setMessage] = useState("");
  const { confirm, dialog } = useConfirm();
  useEffect(() => {
    if (!open || !owner) return;
    void api<{ shares: { username: string; permission: string }[] }>(`/api/sheets/${id}/shares`).then((data) => setShares(data.shares));
    void api<{ links: { token: string; revoked: boolean; expired: boolean; expiresAt: string }[] }>(`/api/sheets/${id}/links`).then((data) => setLinks(data.links));
  }, [open, owner, id]);
  return (
    <Dialog title="Share this sheet" open={open} onClose={onClose}>
      {dialog}
      {owner ? (
        <form className="stack" onSubmit={(event) => {
          event.preventDefault();
          void api<{ shares: { username: string; permission: string }[] }>(`/api/sheets/${id}/shares`, { method: "POST", body: JSON.stringify({ username, permission }) })
            .then((data) => { setShares(data.shares); setUsername(""); setMessage("Shared."); })
            .catch((reason: Error) => setMessage(reason.message));
        }}>
          <Field label="Username"><input className="text-input" value={username} onChange={(event) => setUsername(event.target.value)} /></Field>
          <Field label="Access">
            <select className="text-input" value={permission} onChange={(event) => setPermission(event.target.value)}>
              <option value="view">View</option>
              <option value="edit">Edit</option>
            </select>
          </Field>
          <button className="btn primary" type="submit">Share with account</button>
        </form>
      ) : <p>Only the owner can invite people or create a public link.</p>}
      <ul>{shares.map((share) => <li key={share.username}>{share.username} · {share.permission} <button type="button" className="btn quiet" onClick={() => confirm({
        title: "Remove access",
        item: share.username,
        confirmLabel: "Remove",
        detail: "They can no longer open this sheet unless another share still includes them.",
        onConfirm: async () => {
          await api(`/api/sheets/${id}/shares/${encodeURIComponent(share.username)}`, { method: "DELETE" });
          setShares(shares.filter((item) => item.username !== share.username));
        },
      })}>Remove</button></li>)}</ul>
      <p className="muted">A read-only link works for 90 days. You can revoke it sooner.</p>
      <button type="button" className="btn quiet" disabled={!owner} onClick={() => void api<{ token: string; expiresAt: string }>(`/api/sheets/${id}/links`, { method: "POST" }).then((data) => setLinks([{ token: data.token, revoked: false, expired: false, expiresAt: data.expiresAt }, ...links]))}>Create read-only link</button>
      <ul>
        {links.filter((link) => !link.revoked && !link.expired).map((link) => (
          <li key={link.token}>
            <a href={`/shared/${link.token}`}>{`/shared/${link.token.slice(0, 8)}…`}</a>
            {link.expiresAt ? <span className="muted">Expires {dateTime(link.expiresAt)}</span> : null}
            <button type="button" className="btn quiet" onClick={() => confirm({
              title: "Revoke share link",
              item: `/shared/${link.token.slice(0, 8)}…`,
              confirmLabel: "Revoke",
              detail: "Anyone using this read-only link loses access immediately. The what-if sheet itself stays.",
              onConfirm: async () => {
                await api(`/api/sheets/${id}/links/${link.token}`, { method: "DELETE" });
                setLinks(links.map((item) => item.token === link.token ? { ...item, revoked: true } : item));
              },
            })}>Revoke</button>
          </li>
        ))}
      </ul>
      {message ? <p>{message}</p> : null}
    </Dialog>
  );
}
