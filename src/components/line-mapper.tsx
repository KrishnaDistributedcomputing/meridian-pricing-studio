"use client";

export const LINE_FIELDS = [
  ["service", "Service type"],
  ["region", "Region"],
  ["description", "Description"],
  ["monthly", "Monthly cost"],
  ["upfront", "Upfront cost"],
  ["name", "Custom name"],
] as const;

export type LineMapping = {
  columns: string[];
  sample: string[][];
  sheets: string[];
  sheet: string;
  headerRow: number;
};

export function LineMapper({
  mapping,
  value,
  onChange,
}: {
  mapping: LineMapping;
  value: Record<string, string>;
  onChange: (next: Record<string, string>) => void;
}) {
  return (
    <div className="stack">
      <h2>Map columns</h2>
      <p className="muted">
        {mapping.sheet ? `${mapping.sheet}, header row ${mapping.headerRow}. ` : ""}
        Match the Azure columns, then save. {mapping.sheets.length > 1 ? `Sheets found: ${mapping.sheets.join(", ")}.` : ""}
      </p>
      {LINE_FIELDS.map(([key, label]) => (
        <label className="field" key={key}>
          <span className="field-label">{label}</span>
          <select className="text-input" value={value[key] ?? ""} onChange={(event) => onChange({ ...value, [key]: event.target.value })}>
            <option value="">Skip</option>
            {mapping.columns.map((column, index) => <option key={`${column}-${index}`} value={index}>{column || `Column ${index + 1}`}</option>)}
          </select>
        </label>
      ))}
      {mapping.sample.length ? (
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>{mapping.columns.map((column, index) => <th key={`${column}-${index}`}>{column || `Column ${index + 1}`}</th>)}</tr>
            </thead>
            <tbody>
              {mapping.sample.map((row, index) => (
                <tr key={index}>{mapping.columns.map((_, column) => <td key={column}>{row[column] ?? ""}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}

export function columnMapPayload(mapping: LineMapping, value: Record<string, string>): string {
  const payload: Record<string, string | number> = { sheet: mapping.sheet, headerRow: mapping.headerRow };
  for (const [key] of LINE_FIELDS) if (value[key]) payload[key] = Number(value[key]);
  return JSON.stringify(payload);
}
