import Link from "next/link";
import { QuoteFormula, QuoteTime } from "./quote-display";
import { billingBasisParts } from "@/lib/pricing/basis";
import { costSheet, isFabricAssumption } from "@/lib/pricing/engine";
import { MODEL_SHORT, SUPPORT_LABEL, type EstimateDocument } from "@/lib/pricing/types";
import { formatPercent } from "@/lib/format";
import { Money } from "./ui";
import { regionLabel } from "@/lib/azure/regions";
import { Donut } from "./charts";
import { AGREEMENT_LABEL, type Customer } from "@/lib/customer-terms";

export function QuoteView({
  document,
  shareNote,
  customer,
}: {
  document: EstimateDocument;
  shareNote?: React.ReactNode;
  /** Only passed on the signed-in print page: public share links do not show customer contacts. */
  customer?: Customer | null;
}) {
  const cost = costSheet(document);
  return (
    <article className="quote">
      <header className="quote-top">
        <div>
          <div className="kicker">Meridian quote</div>
          <h1>{document.name}</h1>
          <p className="muted">
            {[document.clientName, document.projectName].filter(Boolean).join(" · ") || "Project what-if sheet"}
          </p>
        </div>
        <div className="right">
          <div className="muted">{cost.unpricedCount ? "Monthly subtotal · incomplete" : "Monthly"}</div>
          <div className="display num" style={{ fontSize: 32 }}><Money value={cost.monthly} currency={document.currency} /></div>
        </div>
      </header>
      {cost.unpricedCount > 0 && <p className="warn">
        Incomplete quote. All figures exclude {cost.unpricedCount} {cost.unpricedCount === 1 ? "line" : "lines"} with missing rates.
      </p>}
      {customer ? (
        <section className="quote-customer">
          <div>
            <div className="muted">Prepared for</div>
            <b>{customer.legalName || customer.name}</b>
            {customer.billingAddress ? <div className="quote-address">{customer.billingAddress}</div> : null}
          </div>
          {customer.contactName || customer.contactEmail ? (
            <div>
              <div className="muted">Contact</div>
              <div>{customer.contactName}</div>
              {customer.contactEmail ? <div>{customer.contactEmail}</div> : null}
            </div>
          ) : null}
          <div>
            <div className="muted">Agreement</div>
            <div>{AGREEMENT_LABEL[customer.agreement]}</div>
          </div>
        </section>
      ) : null}
      {shareNote ? <p className="muted">{shareNote}</p> : null}
      <div className="stat-grid" style={{ margin: "18px 0" }}>
        <div><span>Upfront</span><b className="num"><Money value={cost.upfront} currency={document.currency} /></b></div>
        <div><span>Annual recurring</span><b className="num"><Money value={cost.annual} currency={document.currency} /></b></div>
        <div><span>3-year total</span><b className="num"><Money value={cost.tco3y} currency={document.currency} /></b></div>
        <div><span>{customer && customer.agreement !== "payg" ? `${customer.agreement.toUpperCase()} discount` : "Enterprise discount"}</span><b className="num">{document.eaDiscountPct}%</b></div>
      </div>
      <p className="muted">
        {document.currency} retail
        {" · "}
        {regionLabel(document.defaultRegion)}
        {" · "}
        Support {SUPPORT_LABEL[document.supportPlan]} {cost.supportUnavailable ? <span className="warn">excluded because the exchange rate is unavailable</span> : <><Money value={cost.supportMonthly} currency={document.currency} /> / month</>}
        {document.devTest ? " · Dev/Test license removal" : ""}
        {document.hybridBenefit ? " · Hybrid Benefit default" : ""}
      </p>
      {cost.byFamily.length > 0 && <>
        <p className="muted">Monthly by service family, excluding support. Upfront costs are spread over each term.</p>
        <Donut slices={cost.byFamily.map((family) => ({ label: family.family, value: family.amortizedMonthly }))} />
      </>}
      <p className="muted">Calculations show unit rates before any agreement discount. Totals use unrounded amounts.</p>
      {document.eaDiscountPct > 0 && <p className="muted">The agreement discount applies to usage and commitments. {document.items.some(isFabricAssumption) ? "Support and fixed Fabric budgets are excluded." : "Support is excluded."}</p>}
      {cost.upfront > 0 && <p className="muted">Monthly and annual figures exclude upfront payments. The three-year total includes renewals.</p>}
      <div style={{ overflowX: "auto" }}>
      <table className="data" style={{ marginTop: 12 }}>
        <thead>
          <tr>
            <th>Role</th>
            <th>What it is</th>
            <th className="right">Upfront</th>
            <th className="right">Monthly</th>
            <th className="right">Annual</th>
          </tr>
        </thead>
        <tbody>
          {document.items.map((line, index) => {
            const row = cost.lines[index];
            return (
              <tr key={line.id}>
                <td>
                  <b>{line.role}</b>
                  <div className="muted">{line.serviceName} · {MODEL_SHORT[line.model]} · {regionLabel(line.region)}</div>
                </td>
                <td style={{ whiteSpace: "normal", minWidth: 230, maxWidth: 360 }}>
                  {line.spec}
                  {row.unpriced && <div className="warn">{row.missingCompute ? "VM compute rate unavailable" : "Price unavailable"} · excluded</div>}
                  {!row.unpriced && <div className="num" style={{ whiteSpace: "normal", marginTop: 5 }}><QuoteFormula parts={billingBasisParts(line, document)} currency={document.currency} /></div>}
                  {line.pricedAt && Number.isFinite(Date.parse(line.pricedAt)) &&
                    <div className="muted">{line.priceSource} · <QuoteTime value={line.pricedAt} /></div>}
                </td>
                <td className="right num">{row.unpriced ? "—" : <Money value={row.upfront} currency={document.currency} />}</td>
                <td className="right num">{row.unpriced ? "—" : <Money value={row.monthly} currency={document.currency} />}</td>
                <td className="right num">{row.unpriced ? "—" : <Money value={row.annual} currency={document.currency} />}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>
      {cost.savingsVsPaygPct != null && <p>Before support, the selected rates cost <b className="num">{formatPercent(Math.abs(cost.savingsVsPaygPct))}</b> {cost.savingsVsPaygPct < 0 ? "more" : "less"} than pay as you go.</p>}
      {document.notes ? <p style={{ whiteSpace: "pre-line" }}>{document.notes}</p> : null}
      <p className="faint">Rates are Microsoft retail prices. A reservation’s retail price is the full term commitment. USD is authoritative. Other currencies are estimates.</p>
      <p className="no-print"><Link href="/guide">How these numbers are built</Link></p>
    </article>
  );
}
