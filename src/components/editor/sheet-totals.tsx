import { CurrencyReview } from "../currency-review";
import type { EstimateDocument, SheetCost } from "@/lib/pricing/types";
import { isFabricAssumption } from "@/lib/pricing/engine";
import { useDisplayFormat } from "@/lib/display-client";
import { formatPercent } from "@/lib/format";
import { Donut } from "../charts";
import { FinopsSummary, type FinopsView, type useFinops } from "../finops-panels";

type Props = {
  doc: EstimateDocument;
  cost: SheetCost;
  finops: ReturnType<typeof useFinops>;
  onOpen: (view: FinopsView) => void;
};

export function SheetTotals({ doc, cost, finops, onOpen }: Props) {
  const { money: formatMoney } = useDisplayFormat();
  return (
    <>
      <aside className="rail">
        <div className="card pad">
          <div className="muted">{cost.unpricedCount ? "Incomplete monthly subtotal" : "Monthly, after discount and support"}</div>
          <div className="total num">{formatMoney(cost.monthly, doc.currency)}</div>
          {cost.savingsVsPaygPct != null && <div className={cost.savingsVsPaygPct < 0 ? "warn" : "good"}>
            {formatPercent(Math.abs(cost.savingsVsPaygPct))} {cost.savingsVsPaygPct < 0 ? "above" : "savings versus"} pay as you go before support
          </div>}
          <div className="stat-grid" style={{ marginTop: 12 }}>
            <div><span>Upfront</span><b className="num">{formatMoney(cost.upfront, doc.currency)}</b></div>
            <div><span>Annual recurring</span><b className="num">{formatMoney(cost.annual, doc.currency)}</b></div>
            <div><span>3-year total</span><b className="num">{formatMoney(cost.tco3y, doc.currency)}</b></div>
            <div><span>Support</span><b className="num">{cost.supportUnavailable ? "—" : formatMoney(cost.supportMonthly, doc.currency)}</b></div>
          </div>
          {!cost.unpricedCount && !cost.supportUnavailable && <CurrencyReview from={doc.currency} rows={[
            ["Monthly",cost.monthly], ["Annual recurring",cost.annual], ["Upfront",cost.upfront], ["3-year total",cost.tco3y],
            ["Support / month",cost.supportMonthly],
            ...doc.items.flatMap((line,i): [string, number][] => [[line.role + " / month",cost.lines[i].monthly], [line.role + " upfront",cost.lines[i].upfront]]),
          ]}/>}
          {cost.upfront > 0 && <p className="muted">Upfront payments are separate from recurring costs. The three-year total includes renewals.</p>}
          {doc.eaDiscountPct > 0 && <p className="muted">The {doc.eaDiscountPct}% discount applies to usage and commitments. {doc.items.some(isFabricAssumption) ? "Support and fixed Fabric budgets are excluded." : "Support is excluded."}</p>}
          {cost.supportUnavailable && <p className="warn">Support is excluded because the exchange rate is unavailable.</p>}
          {cost.unpricedCount ? <p className="warn">Incomplete total · {cost.unpricedCount} {cost.unpricedCount === 1 ? "line is" : "lines are"} unpriced and excluded.</p> : null}
        </div>
        <FinopsSummary doc={doc} finops={finops} onOpen={onOpen} />
        {cost.byFamily.length ? (
          <div className="card pad">
            <p className="muted">Monthly by service family, excluding support. Upfront costs are spread over each term.</p>
            <Donut slices={cost.byFamily.map((family) => ({ label: family.family, value: family.amortizedMonthly }))} />
            {cost.byFamily.slice(0, 6).map((family) => (
              <div className="family-row" key={family.family}>
                <span>{family.family}</span>
                <b className="num">{formatMoney(family.amortizedMonthly, doc.currency)}</b>
              </div>
            ))}
          </div>
        ) : null}
      </aside>

      <div className="mobile-total">
        <span>{cost.unpricedCount ? "Partial monthly total" : "Monthly"}</span>
        <b className="num">{formatMoney(cost.monthly, doc.currency)}</b>
      </div>
    </>
  );
}
