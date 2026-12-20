"use client";

import { useDisplayFormat } from "@/lib/display-client";
import { meterLabel } from "@/lib/catalog-labels";
import { useEffect, useState } from "react";
import { DISCOUNT_LABEL, type CostGuide } from "@/lib/pricing-context/guide-types";
import { unitLabel } from "@/lib/pricing-context/model";
import type { ServiceDetail } from "@/lib/pricing-context/store";
import { Pager, SortTh, useTable, type Sorters } from "./data-table";
import { api } from "./api";

const cache = new Map<string, Promise<ServiceDetail>>();
function loadDetail(name: string): Promise<ServiceDetail> {
  const key = name.toLowerCase();
  let pending = cache.get(key);
  if (!pending) {
    pending = api<ServiceDetail>(`/api/pricing-context/service?name=${encodeURIComponent(name)}`);
    pending.catch(() => cache.delete(key));
    cache.set(key, pending);
  }
  return pending;
}

/**
 * How one Azure service is costed, in two parts: "levers" lists the commitments and discounts that
 * lower the bill; "guide" folds away the full explanation and the meters behind it.
 */
type Meter = ServiceDetail["meters"][number];
const NO_METERS: Meter[] = [];

const meterType = (meter: Meter) => (meter.type === "Consumption" ? "Pay as you go" : meter.type === "DevTestConsumption" ? "Dev/Test" : `${meter.type}${meter.term ? ` ${meter.term}` : ""}`);

const METER_SORTERS: Sorters<Meter> = {
  product: (meter) => `${meter.product} ${meter.sku}`,
  meter: (meter) => meter.meter,
  type: meterType,
  from: (meter) => meter.tierMin,
  usd: (meter) => meter.usd,
};

export function ServiceCosting({ name, part }: { name: string; part: "levers" | "guide" }) {
  const { rate, settings } = useDisplayFormat();
  const [detail, setDetail] = useState<ServiceDetail | null>(null);
  const [failed, setFailed] = useState(false);
  const [showMeters, setShowMeters] = useState(false);

  useEffect(() => {
    let alive = true;
    setDetail(null);
    setFailed(false);
    setShowMeters(false);
    loadDetail(name)
      .then((data) => { if (alive) setDetail(data); })
      .catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [name]);

  const meterTable = useTable(detail?.meters ?? NO_METERS, METER_SORTERS);

  if (failed || !detail) return null;
  const { service, guide } = detail;
  if (!service && !guide) return null;

  if (part === "levers") {
    const levers = new Set<string>();
    for (const discount of guide?.discounts ?? []) levers.add(DISCOUNT_LABEL[discount]);
    if (service) {
      if (service.pricing.savingsPlan) levers.add(DISCOUNT_LABEL["savings-plan"]);
      for (const term of service.pricing.reservationTerms) levers.add(`Reservation, ${term.toLowerCase()}`);
      if (service.pricing.devTest) levers.add(DISCOUNT_LABEL["dev-test"]);
      if (service.pricing.spot) levers.add(DISCOUNT_LABEL.spot);
      if (service.pricing.freeAllowance) levers.add(DISCOUNT_LABEL["free-tier"]);
    }
    if (service?.pricing.reservationTerms.length) levers.delete(DISCOUNT_LABEL.reservation);
    // Only say "pay as you go only" when the price list confirms it.
    if (!levers.size && !service) return null;
    return (
      <section className="catalog-levers" aria-label="Ways to pay less">
        <h3>Ways to pay less</h3>
        {levers.size ? (
          <ul className="costing-options">{[...levers].map((label) => <li key={label}>{label}</li>)}</ul>
        ) : <p className="muted">Pay as you go only: no reservation, savings plan or discount is sold for this service.</p>}
      </section>
    );
  }

  return (
    <details className="costing">
      <summary>How {guide?.title ?? name} is billed</summary>
      {service ? (
        <>
          <ul className="costing-facts">
            {service.summary.map((line) => <li key={line}>{line}</li>)}
          </ul>
          <p className="muted costing-source">
            From Microsoft&apos;s price list: {service.meterCount.toLocaleString(settings.locale)} meters across {service.productCount.toLocaleString(settings.locale)} products, in East US and global meters.
          </p>
        </>
      ) : null}
      {guide ? <Guide guide={guide} /> : null}
      {detail.meters.length ? (
        <div className="costing-meters">
          <button type="button" className="text-btn" aria-expanded={showMeters} onClick={() => setShowMeters((open) => !open)}>
            {showMeters ? "Hide meters" : `Show all ${detail.meters.length}${detail.truncated ? "+" : ""} meters (USD, East US)`}
          </button>
          {showMeters ? (
            <div className="estimate-table-wrap">
              <table className="estimate-table">
                <caption className="sr-only">Meters for {name}</caption>
                <thead>
                  <tr>
                    <SortTh table={meterTable} sortKey="product">Product · SKU</SortTh>
                    <SortTh table={meterTable} sortKey="meter">Meter</SortTh>
                    <SortTh table={meterTable} sortKey="type">Type</SortTh>
                    <SortTh table={meterTable} sortKey="from" numeric>From</SortTh>
                    <SortTh table={meterTable} sortKey="usd" numeric>USD</SortTh>
                  </tr>
                </thead>
                <tbody>
                  {meterTable.rows.map((meter, index) => (
                    <tr key={index}>
                      <td>{meter.product}<div className="muted">{meter.sku}</div></td>
                      <td>{meterLabel(meter.sku, meter.meter)}<div className="muted">per {unitLabel(meter.unit)}{meter.region === "global" ? " · global" : ""}</div></td>
                      <td>{meterType(meter)}</td>
                      <td className="num">{meter.tierMin ? meter.tierMin.toLocaleString(settings.locale) : "—"}</td>
                      <td className="num">{rate(meter.usd, "USD", 6)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <Pager table={meterTable} label="meters" />
              {detail.truncated ? <p className="muted">Showing the first {detail.meters.length}.</p> : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </details>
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
