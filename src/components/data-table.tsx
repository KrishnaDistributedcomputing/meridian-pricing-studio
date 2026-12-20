"use client";

import { useEffect, useMemo, useState } from "react";

export type SortDir = "asc" | "desc";
export type SortValue = string | number | boolean | null | undefined | Date;
/** How to read each sortable column's value from a row. */
export type Sorters<T> = Record<string, (row: T) => SortValue>;
export type SortState = { key: string; dir: SortDir } | null;

export const PAGE_SIZES = [25, 50, 100] as const;

function normalize(value: SortValue): string | number | null {
  if (value == null || value === "") return null;
  if (value instanceof Date) return value.getTime();
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  return value;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/** Compares two values; empty values always sort last, whichever the direction. */
export function compareValues(left: SortValue, right: SortValue, dir: SortDir): number {
  const a = normalize(left);
  const b = normalize(right);
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  const order = typeof a === "number" && typeof b === "number" ? a - b : collator.compare(String(a), String(b));
  return dir === "asc" ? order : -order;
}

/** Sorts a copy of `rows`; rows that compare equal keep their original order. */
export function sortRows<T>(rows: readonly T[], sorters: Sorters<T>, sort: SortState): T[] {
  const read = sort ? sorters[sort.key] : undefined;
  if (!sort || !read) return [...rows];
  return rows
    .map((row, index) => ({ row, index, value: read(row) }))
    .sort((left, right) => compareValues(left.value, right.value, sort.dir) || left.index - right.index)
    .map((item) => item.row);
}

export function pageCount(total: number, size: number): number {
  return Math.max(1, Math.ceil(total / size));
}

export type Table<T> = {
  /** The rows to render on this page, sorted. */
  rows: T[];
  /** Every row, sorted (for totals or export). */
  sorted: T[];
  total: number;
  sort: SortState;
  toggle: (key: string, numeric?: boolean) => void;
  page: number;
  pageSize: number;
  setPage: (page: number) => void;
  setPageSize: (size: number) => void;
  /** The value readers the table sorts by; CSV export reuses them. */
  sorters: Sorters<T>;
};

/** Which sortable columns to export, by sorter key, with their CSV headings. */
export type CsvSpec = { filename: string; columns: Record<string, string> };

function csvCell(value: SortValue): string {
  if (value == null) return "";
  const text = value instanceof Date ? value.toISOString() : String(value);
  // Quote when needed, and stop spreadsheet apps reading the cell as a formula.
  const safe = /^[=+\-@\t\r]/.test(text) && typeof value !== "number" ? `'${text}` : text;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** Every row (sorted, all pages) as CSV text with a header line. */
export function toCsv<T>(rows: readonly T[], sorters: Sorters<T>, columns: Record<string, string>): string {
  const keys = Object.keys(columns).filter((key) => sorters[key]);
  const lines = [keys.map((key) => csvCell(columns[key])).join(",")];
  for (const row of rows) lines.push(keys.map((key) => csvCell(sorters[key](row))).join(","));
  return lines.join("\r\n") + "\r\n";
}

function downloadCsv(filename: string, text: string) {
  const url = URL.createObjectURL(new Blob(["\ufeff", text], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${filename}-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** Downloads the table's rows (all pages, current sort and filters) as CSV. */
export function ExportCsv<T>({ table, csv }: { table: Table<T>; csv: CsvSpec }) {
  return (
    <button type="button" className="btn quiet pager-export" disabled={table.total === 0} onClick={() => downloadCsv(csv.filename, toCsv(table.sorted, table.sorters, csv.columns))}>
      Export CSV
    </button>
  );
}

/**
 * Client-side sorting and pagination for a list of rows. Changing the rows' count, the sort or
 * `resetKey` (pass the active filters) goes back to the first page.
 */
export function useTable<T>(
  rows: readonly T[],
  sorters: Sorters<T>,
  options: { initial?: SortState; pageSize?: number; resetKey?: unknown } = {},
): Table<T> {
  const [sort, setSort] = useState<SortState>(options.initial ?? null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(options.pageSize ?? PAGE_SIZES[0]);
  const sorted = useMemo(() => sortRows(rows, sorters, sort), [rows, sorters, sort]);
  const pages = pageCount(sorted.length, pageSize);

  useEffect(() => {
    setPage(1);
  }, [sort, pageSize, options.resetKey, rows.length]);

  const current = Math.min(page, pages);
  return {
    rows: sorted.slice((current - 1) * pageSize, current * pageSize),
    sorted,
    total: sorted.length,
    sort,
    toggle(key, numeric = false) {
      setSort((previous) => {
        if (previous?.key === key) return { key, dir: previous.dir === "asc" ? "desc" : "asc" };
        // Numbers start largest first (the usual question is "what costs most"); text starts A to Z.
        return { key, dir: numeric ? "desc" : "asc" };
      });
    },
    page: current,
    pageSize,
    setPage: (next) => setPage(Math.min(Math.max(1, next), pages)),
    setPageSize,
    sorters,
  };
}

/** A column heading that sorts the table when clicked. */
export function SortTh<T>({
  table,
  sortKey,
  numeric = false,
  className,
  children,
}: {
  table: Table<T>;
  sortKey: string;
  numeric?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const active = table.sort?.key === sortKey ? table.sort.dir : null;
  const classes = [className, numeric ? "num" : "", "sortable", active ? "sorted" : ""].filter(Boolean).join(" ");
  return (
    <th className={classes} aria-sort={active === "asc" ? "ascending" : active === "desc" ? "descending" : "none"} scope="col">
      <button type="button" className="sort-btn" onClick={() => table.toggle(sortKey, numeric)}>
        <span>{children}</span>
        <span className="sort-mark" aria-hidden="true">{active === "asc" ? "▲" : active === "desc" ? "▼" : "↕"}</span>
      </button>
    </th>
  );
}

/** Page controls under a table; hidden when everything fits on one page of the smallest size. */
export function Pager<T>({ table, label = "rows", csv }: { table: Table<T>; label?: string; csv?: CsvSpec }) {
  if (table.total <= PAGE_SIZES[0]) {
    return csv && table.total > 0 ? <nav className="pager" aria-label={`Export ${label}`}><ExportCsv table={table} csv={csv} /></nav> : null;
  }
  const pages = pageCount(table.total, table.pageSize);
  const first = (table.page - 1) * table.pageSize + 1;
  const last = Math.min(table.page * table.pageSize, table.total);
  return (
    <nav className="pager" aria-label={`Pages of ${label}`}>
      <span className="pager-count">
        {first}–{last} of {table.total} {label}
      </span>
      <label className="pager-size">
        <span>Per page</span>
        <select className="text-input" value={table.pageSize} onChange={(event) => table.setPageSize(Number(event.target.value))}>
          {PAGE_SIZES.map((size) => <option key={size} value={size}>{size}</option>)}
        </select>
      </label>
      {csv && <ExportCsv table={table} csv={csv} />}
      <div className="pager-buttons">
        <button type="button" className="btn quiet" disabled={table.page <= 1} onClick={() => table.setPage(1)} aria-label="First page">«</button>
        <button type="button" className="btn quiet" disabled={table.page <= 1} onClick={() => table.setPage(table.page - 1)}>Previous</button>
        <span className="pager-page">Page {table.page} of {pages}</span>
        <button type="button" className="btn quiet" disabled={table.page >= pages} onClick={() => table.setPage(table.page + 1)}>Next</button>
        <button type="button" className="btn quiet" disabled={table.page >= pages} onClick={() => table.setPage(pages)} aria-label="Last page">»</button>
      </div>
    </nav>
  );
}

export type SimpleColumn = { label: React.ReactNode; numeric?: boolean; className?: string };
export type SimpleRow = { key: string; cells: React.ReactNode[]; values: SortValue[] };

const SIMPLE_SORTERS = new Proxy({}, {
  get: (_target, key) => (row: SimpleRow) => row.values[Number(key)],
}) as Sorters<SimpleRow>;

/**
 * A sortable, paginated table for rows that are already rendered (server components pass the
 * cells and the plain values to sort by).
 */
export function SimpleTable({ columns, rows, className = "data", label = "rows" }: { columns: SimpleColumn[]; rows: SimpleRow[]; className?: string; label?: string }) {
  const table = useTable(rows, SIMPLE_SORTERS);
  return (
    <>
      <table className={className}>
        <thead>
          <tr>
            {columns.map((column, index) => (
              <SortTh key={index} table={table} sortKey={String(index)} numeric={column.numeric} className={column.className}>{column.label}</SortTh>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row) => (
            <tr key={row.key}>
              {row.cells.map((cell, index) => <td key={index} className={columns[index]?.numeric ? "num" : columns[index]?.className}>{cell}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      <Pager table={table} label={label} />
    </>
  );
}
