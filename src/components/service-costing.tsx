"use client";

import { useEffect, useState } from "react";
import { DISCOUNT_LABEL, type CostGuide } from "@/lib/pricing-context/guide-types";
import { unitLabel } from "@/lib/pricing-context/model";
import type { ServiceDetail } from "@/lib/pricing-context/store";
import { api } from "./api";

const OPTION_LABEL: [keyof NonNullable<ServiceDetail["service"]>["pricing"], string][] = [
  ["payAsYouGo", "Pay as you go"],
  ["savingsPlan", "Savings plan"],
  ["devTest", "Dev/Test rates"],
  ["spot", "Spot"],
  ["lowPriority", "Low priority"],
  ["tiered", "Tiered prices"],
  ["freeAllowance", "Free allowance"],
];

/** "How it's costed" for one Azure service: the model from Microsoft's price list plus the written guide. */
export function ServiceCosting({ name }: { name: string }) {
  const [detail, setDetail] = useState<ServiceDetail | null>(null);
  const [error, setError] = useState("");
  const [showMeters, setShowMeters] = useState(false);

  useEffect(() => {
    let alive = true;
    setDetail(null);
    setError("");
    setShowMeters(false);
    void api<ServiceDetail>(`/api/pricing-context/service?name=${encodeURIComponent(name)}`)
      .then((data) => { if (alive) setDetail(data); })
      .catch((reason: Error) => { if (alive) setError(reason.message); });
    return () => { alive = false; };
  }, [name]);

  if (error) return null;
  if (!detail) return <p className="muted">Loading how {name} is costed…</p>;
  const { service, guide } = detail;
  if (!service && !guide) return null;

  return (
    <section className="costing" aria-labelledby="costing-title">
      <h3 id="costing-title">How {guide?.title ?? name} is costed</h3>
      {service ? (
        <>
          <ul className="costing-facts">
            {service.summary.map((line) => <li key={line}>{line}</li>)}
          </ul>
          <ul className="costing-options" aria-label="Purchase options in the price list">
            {OPTION_LABEL.filter(([key]) => service.pricing[key]).map(([key, label]) => <li key={key}>{label}</li>)}
            {service.pricing.reservationTerms.map((term) => <li key={term}>Reservation {term.toLowerCase()}</li>)}
          </ul>
          <p className="muted costing-source">
            From Microsoft&apos;s price list: {service.meterCount.toLocaleString()} meters across {service.productCount.toLocaleString()} products, in East US and global meters.
          </p>
        </>
      ) : <p className="muted">This service is not in the latest price-list build yet.</p>}
      {guide ? <Guide guide={guide} /> : null}
      {detail.meters.length ? (
        <div className="costing-meters">
          <button type="button" className="text-btn" aria-expanded={showMeters} onClick={() => setShowMeters((open) => !open)}>
            {showMeters ? "Hide meters" : `Show ${detail.meters.length}${detail.truncated ? "+" : ""} meters (USD, East US)`}
          </button>
          {showMeters ? (
            <div className="estimate-table-wrap">
              <table className="estimate-table">
                <caption className="sr-only">Meters for {name}</caption>
                <thead><tr><th scope="col">Product · SKU</th><th scope="col">Meter</th><th scope="col">Type</th><th scope="col" className="num">From</th><th scope="col" className="num">USD</th></tr></thead>
                <tbody>
                  {detail.meters.map((meter, index) => (
                    <tr key={index}>
                      <td>{meter.product}<div className="muted">{meter.sku}</div></td>
                      <td>{meter.meter}<div className="muted">per {unitLabel(meter.unit)}{meter.region === "global" ? " · global" : ""}</div></td>
                      <td>{meter.type === "Consumption" ? "Pay as you go" : meter.type === "DevTestConsumption" ? "Dev/Test" : `${meter.type}${meter.term ? ` ${meter.term}` : ""}`}</td>
                      <td className="num">{meter.tierMin ? meter.tierMin.toLocaleString() : "—"}</td>
                      <td className="num">{meter.usd.toLocaleString(undefined, { maximumFractionDigits: 6 })}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {detail.truncated ? <p className="muted">Showing the first {detail.meters.length}. Use the rates table for a specific region and product.</p> : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function Guide({ guide }: { guide: CostGuide }) {
  return (
    <div className="costing-guide">
      <div>
        <h4>What you pay for</h4>
        <ul>{guide.billedBy.map((line) => <li key={line}>{line}</li>)}</ul>
      </div>
      <div>
        <h4>What drives the bill</h4>
        <ul>{guide.drivers.map((line) => <li key={line}>{line}</li>)}</ul>
      </div>
      {guide.discounts.length ? (
        <div>
          <h4>Ways to pay less</h4>
          <ul>{guide.discounts.map((discount) => <li key={discount}>{DISCOUNT_LABEL[discount]}</li>)}</ul>
        </div>
      ) : null}
      <div>
        <h4>Tips</h4>
        <ul>{guide.tips.map((line) => <li key={line}>{line}</li>)}</ul>
      </div>
      <p><a href={guide.docs} target="_blank" rel="noopener noreferrer">Microsoft pricing page<span className="sr-only"> (opens in a new tab)</span></a></p>
    </div>
  );
}
