import { useEffect, useState } from "react";
import { formatMoney } from "@/lib/format";
import type { PriceChange } from "@/lib/price-watch";
import type { EstimateDocument } from "@/lib/pricing/types";
import { api } from "../api";
import { Dialog } from "../ui";

/** Prices the sheet again from Microsoft's current list prices and shows the lines that moved. */
export function PriceCheckDialog({ id, currency, onClose, onApply }: { id: string; currency: string; onClose: () => void; onApply: (fresh: EstimateDocument) => void }) {
  const [result, setResult] = useState<{ changes: PriceChange[]; document: EstimateDocument; warnings: string[] } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    void api<{ changes: PriceChange[]; document: EstimateDocument; warnings: string[] }>(`/api/sheets/${id}/price-check`, { method: "POST" })
      .then(setResult)
      .catch((reason: Error) => setError(reason.message));
  }, [id]);
  const before = result?.changes.reduce((sum, change) => sum + change.before, 0) ?? 0;
  const after = result?.changes.reduce((sum, change) => sum + change.after, 0) ?? 0;
  return (
    <Dialog title="Check for price changes" open onClose={onClose}>
      <div className="stack">
        {error ? <p className="warn">{error}</p> : null}
        {!result && !error ? <p className="muted">Pricing every line again from Microsoft&apos;s current list prices…</p> : null}
        {result && result.changes.length === 0 ? <p>No line has moved by 1% or more since it was priced.</p> : null}
        {result && result.changes.length ? (
          <>
            <p>{result.changes.length} {result.changes.length === 1 ? "line has" : "lines have"} a different monthly cost at today&apos;s list prices ({formatMoney(after - before, currency)} a month in total).</p>
            <table className="data price-check">
              <thead><tr><th>Line</th><th className="num">Saved</th><th className="num">Now</th><th className="num">Change</th></tr></thead>
              <tbody>
                {result.changes.map((change) => (
                  <tr key={change.id}>
                    <td>{change.role}</td>
                    <td className="num">{formatMoney(change.before, currency)}</td>
                    <td className="num">{formatMoney(change.after, currency)}</td>
                    <td className={`num ${change.pct > 0 ? "price-up" : "price-down"}`}>{change.pct > 0 ? "+" : ""}{change.pct.toFixed(1)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {result.warnings.length ? <p className="muted small">{result.warnings.length} {result.warnings.length === 1 ? "line" : "lines"} could not be priced just now and keep their saved price.</p> : null}
            <div className="btn-row">
              <button type="button" className="btn primary" onClick={() => onApply(result.document)}>Apply current prices</button>
              <button type="button" className="btn quiet" onClick={onClose}>Keep saved prices</button>
            </div>
          </>
        ) : null}
      </div>
    </Dialog>
  );
}
