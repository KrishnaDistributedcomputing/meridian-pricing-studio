import type { EstimateDocument, SheetCost } from "@/lib/pricing/types";
import { formatMoney, formatPercent } from "@/lib/format";
import { Donut } from "../charts";
import { FinopsSummary, type FinopsView, type useFinops } from "../finops-panels";

type Props = {
  doc: EstimateDocument;
  cost: SheetCost;
  finops: ReturnType<typeof useFinops>;
  onOpen: (view: FinopsView) => void;
};

export function SheetTotals({ doc, cost, finops, onOpen }: Props) {
  return (
    <>
      <aside className="rail">
        <div className="card pad">
          <div className="muted">Monthly, after discount and support</div>
          <div className="total num">{formatMoney(cost.monthly, doc.currency)}</div>
          {cost.savingsVsPaygPct != null ? <div className="good">Saves {formatPercent(cost.savingsVsPaygPct)} versus pay as you go</div> : null}
          <div className="stat-grid" style={{ marginTop: 12 }}>
            <div><span>Upfront</span><b className="num">{formatMoney(cost.upfront, doc.currency)}</b></div>
            <div><span>Annual</span><b className="num">{formatMoney(cost.annual, doc.currency)}</b></div>
            <div><span>3-year total</span><b className="num">{formatMoney(cost.tco3y, doc.currency)}</b></div>
            <div><span>Support</span><b className="num">{formatMoney(cost.supportMonthly, doc.currency)}</b></div>
          </div>
          {doc.fxSource === "unavailable" && doc.currency !== "USD" ? <p className="warn">Currency conversion is unavailable, so support is shown as if it were USD.</p> : null}
          {cost.unpricedCount ? <p className="warn">{cost.unpricedCount} lines are unpriced and are not treated as free.</p> : null}
        </div>
        <FinopsSummary doc={doc} finops={finops} onOpen={onOpen} />
        {cost.byFamily.length ? (
          <div className="card pad">
            <Donut slices={cost.byFamily.map((family) => ({ label: family.family, value: family.monthly + family.upfront / 12 }))} />
            {cost.byFamily.slice(0, 6).map((family) => (
              <div className="family-row" key={family.family}>
                <span>{family.family}</span>
                <b className="num">{formatMoney(family.monthly, doc.currency)}</b>
              </div>
            ))}
          </div>
        ) : null}
      </aside>

      <div className="mobile-total">
        <span>Monthly</span>
        <b className="num">{formatMoney(cost.monthly, doc.currency)}</b>
      </div>
    </>
  );
}
