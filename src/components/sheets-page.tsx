"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { REGIONS } from "@/lib/azure/regions";
import { api } from "./api";
import { useConfirm } from "./confirm-dialog";
import { Money } from "./ui";
import { UploadCostingButton } from "./upload-costing";

type SheetCard = {
  id: string;
  name: string;
  clientName: string;
  projectName: string;
  currency: string;
  region: string;
  items: number;
  monthly: number;
  annual: number;
  upfront: number;
  permission: string;
  updatedAt: string;
  teamNames: string[];
  devTest: boolean;
  tags: string[];
};

function regionLabel(id: string): string {
  return REGIONS.find((region) => region.id === id)?.name ?? id;
}

function stamp(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
}

export function SheetsPage() {
  const router = useRouter();
  const [sheets, setSheets] = useState<SheetCard[]>([]);
  const [query, setQuery] = useState("");
  const [currency, setCurrency] = useState("all");
  const [team, setTeam] = useState("all");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const { confirm, dialog } = useConfirm();

  async function reload() {
    const data = await api<{ sheets: SheetCard[] }>("/api/sheets");
    setSheets(data.sheets);
  }

  useEffect(() => {
    const preset = new URLSearchParams(window.location.search).get("q");
    if (preset) setQuery(preset.slice(0, 140));
    void reload().catch((reason: Error) => setError(reason.message));
  }, []);

  const currencies = useMemo(() => [...new Set(sheets.map((sheet) => sheet.currency))].sort(), [sheets]);
  const teams = useMemo(() => [...new Set(sheets.flatMap((sheet) => sheet.teamNames))].sort((a, b) => a.localeCompare(b)), [sheets]);
  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return sheets.filter((sheet) => {
      if (currency !== "all" && sheet.currency !== currency) return false;
      if (team === "none" && sheet.teamNames.length > 0) return false;
      if (team !== "all" && team !== "none" && !sheet.teamNames.includes(team)) return false;
      if (!needle) return true;
      const haystack = [
        sheet.name,
        sheet.clientName,
        sheet.projectName,
        sheet.currency,
        regionLabel(sheet.region),
        sheet.devTest ? "dev/test" : "",
        ...sheet.tags,
        ...sheet.teamNames,
      ].join(" ").toLowerCase();
      return haystack.includes(needle);
    });
  }, [sheets, query, currency, team]);

  async function blank() {
    setError("");
    try {
      const data = await api<{ sheet: { id: string } }>("/api/sheets", {
        method: "POST",
        body: JSON.stringify({ document: { name: "New pricing sheet", currency: "CAD", defaultRegion: "canadacentral" } }),
      });
      router.push(`/s/${data.sheet.id}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not create a sheet");
    }
  }

  async function importJson(file?: File) {
    if (!file) return;
    setError("");
    try {
      const document = JSON.parse(await file.text()) as unknown;
      const data = await api<{ sheet: { id: string } }>("/api/sheets/import", { method: "POST", body: JSON.stringify({ document }) });
      router.push(`/s/${data.sheet.id}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "That file could not be imported");
    }
  }

  async function duplicate(sheet: SheetCard) {
    setError("");
    setNotice("");
    try {
      await api(`/api/sheets/${encodeURIComponent(sheet.id)}/clone`, {
        method: "POST",
        body: JSON.stringify({ name: `${sheet.name} copy` }),
      });
      setNotice(`Duplicated ${sheet.name}.`);
      await reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not duplicate that sheet");
    }
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <div className="kicker">Workspace</div>
          <h1>Your sheets</h1>
          <p>Every pricing sheet on this account, including sheets shared with you. Open one to keep editing, or duplicate it into a private copy.</p>
        </div>
        <div className="btn-row">
          <button className="btn primary" type="button" onClick={() => void blank()}>New sheet</button>
          <label className="btn quiet">
            Import JSON
            <input type="file" accept="application/json" hidden onChange={(event) => void importJson(event.target.files?.[0])} />
          </label>
          <UploadCostingButton emphasis="primary" />
        </div>
      </header>
      {dialog}
      {error ? <p className="warn">{error}</p> : null}
      {notice ? <p className="good">{notice}</p> : null}
      <div className="sheet-filters">
        <input className="text-input" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search name, customer, environment, tag, or team" aria-label="Search sheets" />
        <select className="text-input" value={currency} onChange={(event) => setCurrency(event.target.value)} aria-label="Filter by currency">
          <option value="all">All currencies</option>
          {currencies.map((code) => <option key={code} value={code}>{code}</option>)}
        </select>
        <select className="text-input" value={team} onChange={(event) => setTeam(event.target.value)} aria-label="Filter by team">
          <option value="all">All teams</option>
          <option value="none">No team</option>
          {teams.map((name) => <option key={name} value={name}>{name}</option>)}
        </select>
        <span className="muted">{visible.length} {visible.length === 1 ? "sheet" : "sheets"}</span>
      </div>
      {sheets.length === 0 ? <p className="muted">Nothing saved yet. A blank sheet or a Studio template is the fastest way to start a bill of materials.</p> : visible.length === 0 ? <p className="muted">No sheets match that search.</p> : (
        <div className="table-wrap">
          <table className="sheet-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Environment / tags</th>
                <th>Team</th>
                <th>Lines</th>
                <th>Currency</th>
                <th className="right">Upfront</th>
                <th className="right">Monthly</th>
                <th className="right">Annual</th>
                <th>Updated</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((sheet) => (
                <tr key={sheet.id}>
                  <td>
                    <Link href={`/s/${sheet.id}`}>{sheet.name}</Link>
                    {sheet.permission === "owner" ? null : <div className="muted">{sheet.permission}</div>}
                  </td>
                  <td>
                    <div>{regionLabel(sheet.region)}{sheet.devTest ? " · Dev/test" : ""}</div>
                    <div className="sheet-tags">{sheet.tags.length ? sheet.tags.join(" · ") : "—"}</div>
                  </td>
                  <td>{sheet.teamNames.length ? sheet.teamNames.join(", ") : "—"}</td>
                  <td className="num">{sheet.items}</td>
                  <td className="num">{sheet.currency}</td>
                  <td className="right"><Money value={sheet.upfront} currency={sheet.currency} /></td>
                  <td className="right"><Money value={sheet.monthly} currency={sheet.currency} /></td>
                  <td className="right"><Money value={sheet.annual} currency={sheet.currency} /></td>
                  <td className="num">{stamp(sheet.updatedAt)}</td>
                  <td>
                    <div className="sheet-actions">
                      <Link className="btn quiet" href={`/s/${sheet.id}`}>Open</Link>
                      <button className="btn quiet" type="button" onClick={() => void duplicate(sheet)}>Duplicate</button>
                      {sheet.permission === "owner" ? (
                        <button
                          type="button"
                          className="text-btn"
                          onClick={() => confirm({
                            title: "Delete pricing sheet",
                            item: sheet.name,
                            detail: "The sheet, its lines, and its share links are removed. This cannot be undone.",
                            onConfirm: async () => {
                              await api(`/api/sheets/${encodeURIComponent(sheet.id)}`, { method: "DELETE" });
                              await reload();
                            },
                          })}
                        >
                          Delete
                        </button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
