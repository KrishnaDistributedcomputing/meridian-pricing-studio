"use client";

import { useDisplayFormat } from "@/lib/display-client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { REGIONS } from "@/lib/azure/regions";
import { forgetSheet } from "@/lib/recent";
import { useOrgTerms } from "@/lib/session-client";
import { Pager, SortTh, useTable, type Sorters } from "./data-table";
import { api } from "./api";
import { useConfirm } from "./confirm-dialog";
import { Money } from "./ui";
import { MoreMenu } from "./more-menu";

type SheetCard = {
  id: string;
  name: string;
  clientName: string;
  projectName: string;
  businessUnit: string;
  department: string;
  currency: string;
  region: string;
  items: number;
  unpricedCount: number;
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

const SHEET_SORTERS: Sorters<SheetCard> = {
  name: (sheet) => sheet.name,
  team: (sheet) => sheet.teamNames.join(", "),
  lines: (sheet) => sheet.items,
  unpriced: (sheet) => sheet.unpricedCount,
  upfront: (sheet) => sheet.upfront,
  monthly: (sheet) => sheet.monthly,
  annual: (sheet) => sheet.annual,
  updated: (sheet) => sheet.updatedAt,
};

export function SheetsPage() {
  const { date, dateTime } = useDisplayFormat();
  const router = useRouter();
  const [sheets, setSheets] = useState<SheetCard[]>([]);
  const [query, setQuery] = useState("");
  const [currency, setCurrency] = useState("all");
  const [team, setTeam] = useState("all");
  const [record, setRecord] = useState("all");
  const [unit, setUnit] = useState("all");
  const [department, setDepartment] = useState("all");
  const terms = useOrgTerms();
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
  const distinct = (pick: (sheet: SheetCard) => string) => [...new Set(sheets.map(pick).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const records = useMemo(() => distinct((sheet) => sheet.clientName), [sheets]);
  const units = useMemo(() => distinct((sheet) => sheet.businessUnit), [sheets]);
  const departments = useMemo(() => distinct((sheet) => sheet.department), [sheets]);
  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return sheets.filter((sheet) => {
      if (record !== "all" && sheet.clientName !== record) return false;
      if (unit !== "all" && sheet.businessUnit !== unit) return false;
      if (department !== "all" && sheet.department !== department) return false;
      if (currency !== "all" && sheet.currency !== currency) return false;
      if (team === "none" && sheet.teamNames.length > 0) return false;
      if (team !== "all" && team !== "none" && !sheet.teamNames.includes(team)) return false;
      if (!needle) return true;
      const haystack = [
        sheet.name,
        sheet.clientName,
        sheet.projectName,
        sheet.businessUnit,
        sheet.department,
        sheet.currency,
        regionLabel(sheet.region),
        sheet.devTest ? "dev/test" : "",
        ...sheet.tags,
        ...sheet.teamNames,
      ].join(" ").toLowerCase();
      return haystack.includes(needle);
    });
  }, [sheets, query, currency, team, record, unit, department]);
  const table = useTable(visible, SHEET_SORTERS, { initial: { key: "updated", dir: "desc" }, resetKey: `${query}|${currency}|${team}|${record}|${unit}|${department}` });
  // Columns that would only show dashes or zeros for every sheet are left out.
  const showTeams = sheets.some((sheet) => sheet.teamNames.length > 0);
  const showUpfront = sheets.some((sheet) => sheet.upfront > 0);


  async function importJson(file?: File) {
    if (!file) return;
    setError("");
    try {
      const document = JSON.parse(await file.text()) as unknown;
      const data = await api<{ sheet: { id: string } }>("/api/sheets/import", { method: "POST", body: JSON.stringify({ document }) });
      router.push(`/s/${data.sheet.id}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "That file could not be imported.");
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
      setError(reason instanceof Error ? reason.message : "Could not duplicate that sheet.");
    }
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <div className="kicker">Estimates</div>
          <h1>What-if sheets</h1>
          <p>Quick drafts you build in Meridian, priced from Microsoft&apos;s list prices, to compare options and sizes. They are not the official figure: price the final design in the Azure Pricing Calculator and upload it to <Link href="/estimates">Calculator estimates</Link>. Start a sheet with <Link href="/studio">New estimate</Link>.</p>
        </div>
        <div className="btn-row">
          <Link className="btn primary" href="/studio">New estimate</Link>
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
        <input className="text-input" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={`Search sheets, ${terms.recordsLower}, tags or teams`} aria-label="Search sheets" />
        {records.length ? (
          <select className="text-input" value={record} onChange={(event) => setRecord(event.target.value)} aria-label={`Filter by ${terms.recordLower}`}>
            <option value="all">All {terms.recordsLower}</option>
            {records.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        ) : null}
        {terms.tags.includes("businessUnit") && units.length ? (
          <select className="text-input" value={unit} onChange={(event) => setUnit(event.target.value)} aria-label="Filter by business unit">
            <option value="all">All business units</option>
            {units.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        ) : null}
        {terms.tags.includes("department") && departments.length ? (
          <select className="text-input" value={department} onChange={(event) => setDepartment(event.target.value)} aria-label="Filter by department">
            <option value="all">All departments</option>
            {departments.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        ) : null}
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
        <span className="muted">{visible.length} {visible.length === 1 ? "sheet" : "sheets"}</span>
      </div>
      {sheets.length === 0 ? <p className="muted">Nothing saved yet. Use <Link href="/studio">New estimate</Link> to start from a sample architecture or a blank sheet.</p> : visible.length === 0 ? <p className="muted">No sheets match that search.</p> : (
        <div className="table-wrap">
          <table className="sheet-table sheets-list">
            <thead>
              <tr>
                <SortTh table={table} sortKey="name">Sheet</SortTh>
                {showTeams ? <SortTh table={table} sortKey="team">Team</SortTh> : null}
                <SortTh table={table} sortKey="lines" numeric className="right">Lines</SortTh>
                {showUpfront ? <SortTh table={table} sortKey="upfront" numeric className="right">Upfront</SortTh> : null}
                <SortTh table={table} sortKey="monthly" numeric className="right">Monthly</SortTh>
                <SortTh table={table} sortKey="annual" numeric className="right">Annual</SortTh>
                <SortTh table={table} sortKey="updated">Updated</SortTh>
                <th><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {table.rows.map((sheet) => (
                <tr key={sheet.id}>
                  <td className="sheet-cell">
                    <Link href={`/s/${sheet.id}`}>{sheet.name}</Link>
                    {sheet.unpricedCount > 0 && <span className="pill warn">Incomplete · {sheet.unpricedCount} unpriced</span>}
                    {sheet.permission === "owner" ? null : <span className="pill quiet">Shared · {sheet.permission}</span>}
                    <div className="sheet-meta">
                      {[sheet.clientName, sheet.businessUnit, sheet.department, regionLabel(sheet.region), sheet.devTest ? "Dev/Test" : "", ...sheet.tags].filter(Boolean).join(" · ")}
                    </div>
                  </td>
                  {showTeams ? <td data-label="Team">{sheet.teamNames.length ? sheet.teamNames.join(", ") : "—"}</td> : null}
                  <td className="right num" data-label="Lines">{sheet.items}</td>
                  {showUpfront ? <td className="right" data-label="Upfront">{sheet.upfront ? <Money value={sheet.upfront} currency={sheet.currency} /> : "—"}</td> : null}
                  <td className="right" data-label="Monthly"><b><Money value={sheet.monthly} currency={sheet.currency} /></b></td>
                  <td className="right" data-label="Annual"><Money value={sheet.annual} currency={sheet.currency} /></td>
                  <td className="num" data-label="Updated" title={dateTime(sheet.updatedAt)}>{date(sheet.updatedAt)}</td>
                  <td className="sheet-row-actions">
                    <MoreMenu
                      label="⋯"
                      ariaLabel={`Actions for ${sheet.name}`}
                      align="right"
                      items={[
                        { label: "Open", href: `/s/${sheet.id}` },
                        { label: "Change requests", href: `/studio/changes?sheetId=${encodeURIComponent(sheet.id)}` },
                        { label: "Duplicate", onSelect: () => void duplicate(sheet) },
                        ...(sheet.permission === "owner" ? [{
                          label: "Delete",
                          danger: true,
                          onSelect: () => confirm({
                            title: "Delete what-if sheet",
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
          <Pager table={table} label="sheets" csv={{ filename: "sheets", columns: { name: "Sheet", team: "Teams", lines: "Lines", unpriced: "Unpriced lines", upfront: "Upfront", monthly: "Monthly", annual: "Annual", updated: "Updated" } }} />
        </div>
      )}
    </div>
  );
}
