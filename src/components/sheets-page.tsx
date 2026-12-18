"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { REGIONS } from "@/lib/azure/regions";
import { forgetSheet } from "@/lib/recent";
import { api } from "./api";
import { useConfirm } from "./confirm-dialog";
import { Money } from "./ui";
import { MoreMenu } from "./more-menu";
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
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString(undefined, sameYear ? { month: "short", day: "numeric" } : { month: "short", day: "numeric", year: "numeric" });
}

type SortKey = "updated" | "name" | "monthly";
const SORT_LABEL: Record<SortKey, string> = { updated: "Recently updated", name: "Name", monthly: "Monthly cost" };

export function SheetsPage() {
  const router = useRouter();
  const [sheets, setSheets] = useState<SheetCard[]>([]);
  const [query, setQuery] = useState("");
  const [currency, setCurrency] = useState("all");
  const [team, setTeam] = useState("all");
  const [sort, setSort] = useState<SortKey>("updated");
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
    }).sort((a, b) => {
      if (sort === "name") return a.name.localeCompare(b.name);
      if (sort === "monthly") return b.monthly - a.monthly;
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });
  }, [sheets, query, currency, team, sort]);
  // Columns that would only show dashes or zeros for every sheet are left out.
  const showTeams = sheets.some((sheet) => sheet.teamNames.length > 0);
  const showUpfront = sheets.some((sheet) => sheet.upfront > 0);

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
          <div className="kicker">Customer work</div>
          <h1>Pricing sheets</h1>
          <p>Estimates you build in Meridian, priced live from Microsoft, including sheets shared with you. Open one to keep editing. To start one, use <Link href="/studio">New estimate</Link>; uploaded Azure Pricing Calculator exports live in <Link href="/estimates">Calculator imports</Link>.</p>
        </div>
        <div className="btn-row">
          <button className="btn primary" type="button" onClick={() => void blank()}>New sheet</button>
          <UploadCostingButton emphasis="quiet" />
          <label className="btn quiet">
            Import JSON
            <input type="file" accept="application/json" hidden onChange={(event) => void importJson(event.target.files?.[0])} />
          </label>
        </div>
      </header>
      {dialog}
      {error ? <p className="warn">{error}</p> : null}
      {notice ? <p className="good">{notice}</p> : null}
      <div className="sheet-filters">
        <input className="text-input" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search sheets, customers, tags or teams" aria-label="Search sheets" />
        {currencies.length > 1 ? (
          <select className="text-input" value={currency} onChange={(event) => setCurrency(event.target.value)} aria-label="Filter by currency">
            <option value="all">All currencies</option>
            {currencies.map((code) => <option key={code} value={code}>{code}</option>)}
          </select>
        ) : null}
        {showTeams ? (
          <select className="text-input" value={team} onChange={(event) => setTeam(event.target.value)} aria-label="Filter by team">
            <option value="all">All teams</option>
            <option value="none">No team</option>
            {teams.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        ) : null}
        <select className="text-input" value={sort} onChange={(event) => setSort(event.target.value as SortKey)} aria-label="Sort sheets">
          {(Object.keys(SORT_LABEL) as SortKey[]).map((key) => <option key={key} value={key}>Sort: {SORT_LABEL[key]}</option>)}
        </select>
        <span className="muted">{visible.length} {visible.length === 1 ? "sheet" : "sheets"}</span>
      </div>
      {sheets.length === 0 ? <p className="muted">Nothing saved yet. A blank sheet or a Studio template is the fastest way to start a bill of materials.</p> : visible.length === 0 ? <p className="muted">No sheets match that search.</p> : (
        <div className="table-wrap">
          <table className="sheet-table sheets-list">
            <thead>
              <tr>
                <th>Sheet</th>
                {showTeams ? <th>Team</th> : null}
                <th className="right">Lines</th>
                {showUpfront ? <th className="right">Upfront</th> : null}
                <th className="right">Monthly</th>
                <th className="right">Annual</th>
                <th>Updated</th>
                <th><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {visible.map((sheet) => (
                <tr key={sheet.id}>
                  <td className="sheet-cell">
                    <Link href={`/s/${sheet.id}`}>{sheet.name}</Link>
                    {sheet.permission === "owner" ? null : <span className="pill quiet">Shared · {sheet.permission}</span>}
                    <div className="sheet-meta">
                      {[sheet.clientName, regionLabel(sheet.region), sheet.devTest ? "Dev/Test" : "", ...sheet.tags].filter(Boolean).join(" · ")}
                    </div>
                  </td>
                  {showTeams ? <td data-label="Team">{sheet.teamNames.length ? sheet.teamNames.join(", ") : "—"}</td> : null}
                  <td className="right num" data-label="Lines">{sheet.items}</td>
                  {showUpfront ? <td className="right" data-label="Upfront">{sheet.upfront ? <Money value={sheet.upfront} currency={sheet.currency} /> : "—"}</td> : null}
                  <td className="right" data-label="Monthly"><b><Money value={sheet.monthly} currency={sheet.currency} /></b></td>
                  <td className="right" data-label="Annual"><Money value={sheet.annual} currency={sheet.currency} /></td>
                  <td className="num" data-label="Updated" title={new Date(sheet.updatedAt).toLocaleString()}>{stamp(sheet.updatedAt)}</td>
                  <td className="sheet-row-actions">
                    <MoreMenu
                      label="⋯"
                      ariaLabel={`Actions for ${sheet.name}`}
                      align="right"
                      items={[
                        { label: "Open", href: `/s/${sheet.id}` },
                        { label: "Duplicate", onSelect: () => void duplicate(sheet) },
                        ...(sheet.permission === "owner" ? [{
                          label: "Delete",
                          danger: true,
                          onSelect: () => confirm({
                            title: "Delete pricing sheet",
                            item: sheet.name,
                            detail: "The sheet, its lines, and its share links are removed. This cannot be undone.",
                            onConfirm: async () => {
                              await api(`/api/sheets/${encodeURIComponent(sheet.id)}`, { method: "DELETE" });
                              forgetSheet(sheet.id);
                              await reload();
                            },
                          }),
                        }] : []),
                      ]}
                    />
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
