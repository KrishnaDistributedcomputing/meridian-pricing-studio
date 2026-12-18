"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { ServiceCosting } from "./service-costing";
import { REGIONS, regionsByGeography } from "@/lib/azure/regions";
import { catalogLinkTarget, serviceCandidates, serviceOverview } from "@/lib/azure/service-match";
import { formatMoney } from "@/lib/format";
import { CURRENCIES } from "@/lib/pricing/types";
import { searchSpecs } from "@/lib/vm/specs";
import { api } from "./api";
import { SharedSizeLinks } from "./shared-sizes";

type Service = { serviceFamily: string; serviceName: string; seenCount: number };
type Progress = { pagesDone: number; itemsSeen: number; serviceCount: number; complete: boolean; error: string | null; updatedAt?: string | null };
type Rate = {
  productName: string;
  skuName: string;
  meterName: string;
  unitOfMeasure: string;
  retailPrice: number;
  currencyCode: string;
  armSkuName: string;
  serviceName: string;
};

const FAMILY_ORDER = [
  "Compute",
  "Networking",
  "Storage",
  "Databases",
  "Containers",
  "Analytics",
  "AI + Machine Learning",
  "Security",
  "Web",
  "Integration",
  "Internet of Things",
  "Management and Governance",
  "Identity",
  "Developer Tools",
  "Mixed Reality",
  "Other",
];

export function Catalog() {
  const params = useSearchParams();
  const [query, setQuery] = useState(params.get("q") ?? "");
  const [services, setServices] = useState<Service[]>([]);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [family, setFamily] = useState("All");
  const [region, setRegion] = useState("canadacentral");
  const [currency, setCurrency] = useState("USD");
  const [selected, setSelected] = useState("");
  const [linkedFamily, setLinkedFamily] = useState<string | null>(null);
  const [synced, setSynced] = useState(true);
  const [products, setProducts] = useState<string[]>([]);
  const [product, setProduct] = useState("");
  const [rates, setRates] = useState<Rate[]>([]);
  const [rateName, setRateName] = useState("");
  const [aliasIndex, setAliasIndex] = useState(0);
  const [loadingRates, setLoadingRates] = useState(false);
  const detailRef = useRef<HTMLElement | null>(null);
  const appliedLink = useRef("");
  const [running, setRunning] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const q = params.get("q") ?? "";
    setQuery(q);
    void fetch("/api/auth/session")
      .then((response) => (response.ok ? response.json() : null))
      .then((body: { user?: unknown } | null) => setSignedIn(Boolean(body?.user)))
      .catch(() => setSignedIn(false));
  }, [params]);

  useEffect(() => {
    const handle = window.setTimeout(() => {
      void api<{ services: Service[]; progress: Progress }>(`/api/catalog?q=${encodeURIComponent(query)}`)
        .then((data) => {
          setServices(data.services);
          setProgress(data.progress);
        })
        .catch((reason: Error) => setError(reason.message));
    }, query ? 250 : 0);
    return () => window.clearTimeout(handle);
  }, [query]);

  const linkKey = `${params.get("service") ?? ""}|${params.get("region") ?? ""}`;
  useEffect(() => {
    const requested = params.get("service");
    if (!requested?.trim()) return;
    const ready = progress != null || services.length > 0;
    const target = catalogLinkTarget(requested, params.get("region"), services);
    if (!target) return;
    const fresh = appliedLink.current !== linkKey;
    if (fresh && target.regionId) setRegion(target.regionId);
    if (target.synced) {
      setSelected(target.serviceName);
      setLinkedFamily(target.family);
      setSynced(true);
      if (appliedLink.current !== linkKey) {
        appliedLink.current = linkKey;
        setFamily("All");
        setProduct("");
        setQuery("");
      }
      return;
    }
    if (!ready) {
      setSelected(target.serviceName);
      setSynced(false);
      return;
    }
    setSelected(target.serviceName);
    setLinkedFamily(null);
    setSynced(false);
    if (appliedLink.current !== linkKey) {
      appliedLink.current = linkKey;
      setProduct("");
      setQuery(target.serviceName);
    }
  }, [linkKey, params, progress, services]);

  useEffect(() => {
    if (!params.get("service") || !selected) return;
    detailRef.current?.scrollIntoView({ block: "nearest" });
  }, [params, selected]);

  const rateNames = useMemo(() => (selected ? serviceCandidates(selected) : []), [selected]);
  useEffect(() => { setAliasIndex(0); }, [selected, region, currency, product]);

  useEffect(() => {
    if (!selected) return;
    let cancel = false;
    const name = rateNames[aliasIndex] ?? selected;
    setLoadingRates(true);
    setError("");
    const ratesUrl = `/api/catalog/rates?service=${encodeURIComponent(name)}&region=${encodeURIComponent(region)}&currency=${encodeURIComponent(currency)}${product ? `&product=${encodeURIComponent(product)}` : ""}`;
    void Promise.all([
      api<{ products: string[] }>(`/api/catalog/products?service=${encodeURIComponent(name)}`),
      api<{ items: Rate[] }>(ratesUrl),
    ])
      .then(([productData, rateData]) => {
        if (cancel) return;
        if (rateData.items.length === 0 && aliasIndex + 1 < rateNames.length) {
          setAliasIndex(aliasIndex + 1);
          return;
        }
        setProducts(productData.products);
        setRates(rateData.items);
        setRateName(name);
      })
      .catch((reason: Error) => {
        if (!cancel) setError(reason.message);
      })
      .finally(() => {
        if (!cancel) setLoadingRates(false);
      });
    return () => { cancel = true; };
  }, [aliasIndex, currency, product, rateNames, region, selected]);

  async function syncCatalog() {
    setRunning(true);
    setError("");
    try {
      let next: Progress | null = null;
      for (let step = 0; step < 40; step += 1) {
        next = await api<Progress>("/api/catalog/crawl", { method: "POST" });
        setProgress(next);
        if (next.complete) break;
      }
      const data = await api<{ services: Service[]; progress: Progress }>(`/api/catalog?q=${encodeURIComponent(query)}`);
      setServices(data.services);
      setProgress(data.progress);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Catalog sync stopped");
    } finally {
      setRunning(false);
    }
  }

  const families = useMemo(() => {
    const counts = new Map<string, number>();
    for (const service of services) counts.set(service.serviceFamily, (counts.get(service.serviceFamily) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => {
      const ai = FAMILY_ORDER.indexOf(a[0]);
      const bi = FAMILY_ORDER.indexOf(b[0]);
      return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi) || a[0].localeCompare(b[0]);
    });
  }, [services]);

  const visible = family === "All" ? services : services.filter((service) => service.serviceFamily === family);
  const selectedMeta = services.find((service) => service.serviceName === selected);
  const overview = selected ? serviceOverview(rateName || selected) : null;
  const familyName = selectedMeta?.serviceFamily ?? linkedFamily;
  const needle = query.trim().toLowerCase();
  const shownRates = needle
    ? rates.filter((rate) => `${rate.productName} ${rate.skuName} ${rate.meterName} ${rate.armSkuName}`.toLowerCase().includes(needle))
    : rates;
  const sizeHits = needle.length >= 2 ? searchSpecs(query, 4) : [];
  const regionName = REGIONS.find((item) => item.id === region)?.name ?? region;

  return (
    <div className="page catalog-page">
      <header className="page-head">
        <div>
          <div className="kicker">Retail Prices</div>
          <h1>Azure Service Catalog</h1>
          <p>Browse Azure service families, services, and products synced from the Microsoft Retail Prices API. Select any service to inspect SKUs and live retail rates.</p>
        </div>
      </header>

      <div className="catalog-toolbar">
        <label className="catalog-search">
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <circle cx="7" cy="7" r="4.25" fill="none" stroke="currentColor" strokeWidth="1.4" />
            <path d="M10.2 10.2L13.5 13.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          </svg>
          <input
            className="text-input"
            type="search"
            value={query}
            placeholder="Search services, products, or SKUs…"
            aria-label="Search services, products, or SKUs"
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <label className="catalog-select">
          <span>Region</span>
          <select className="text-input" aria-label="Region" value={region} onChange={(event) => setRegion(event.target.value)}>
            {regionsByGeography().map((group) => (
              <optgroup key={group.geography} label={group.geography}>
                {group.regions.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </optgroup>
            ))}
          </select>
        </label>
        <label className="catalog-select">
          <span>Currency</span>
          <select className="text-input" aria-label="Currency" value={currency} onChange={(event) => setCurrency(event.target.value)}>
            {CURRENCIES.map((code) => <option key={code}>{code}</option>)}
          </select>
        </label>
        {signedIn ? (
          <button type="button" className="btn quiet" disabled={running} onClick={() => void syncCatalog()}>
            {running ? "Syncing…" : "Sync catalog"}
          </button>
        ) : null}
      </div>

      <div className="catalog-pills" role="tablist" aria-label="Service families">
        <button type="button" role="tab" aria-selected={family === "All"} className={family === "All" ? "on" : ""} onClick={() => setFamily("All")}>
          All <span>{services.length}</span>
        </button>
        {families.map(([name, count]) => (
          <button type="button" role="tab" aria-selected={family === name} key={name} className={family === name ? "on" : ""} onClick={() => setFamily(name)}>
            {name} <span>{count}</span>
          </button>
        ))}
      </div>

      <p className="catalog-status">
        {progress
          ? `${Math.max(progress.serviceCount, services.length).toLocaleString("en-US")} Azure services from Microsoft's Retail Prices API${
              progress.complete && progress.updatedAt
                ? ` · updated ${new Date(progress.updatedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`
                : " · product details updating"
            }`
          : "Loading the catalog…"}
        {` · ${regionName} · ${currency}`}
      </p>
      {error ? <p className="warn">{error}</p> : null}
      {sizeHits.length ? (
        <div className="catalog-size-hits">
          <span>Matching sizes</span>
          {sizeHits.map((spec) => (
            <Link key={spec.sku} href={`/vm/${encodeURIComponent(spec.sku)}`}>{spec.sku.replace(/^Standard_/, "")}</Link>
          ))}
        </div>
      ) : null}

      <div className="catalog-layout">
        <section aria-label="Services">
          {visible.length ? (
            <div className="catalog-services">
              {visible.map((service) => (
                <button
                  type="button"
                  key={`${service.serviceFamily}:${service.serviceName}`}
                  className={selected === service.serviceName ? "on" : ""}
                  onClick={() => { setSelected(service.serviceName); setLinkedFamily(service.serviceFamily); setSynced(true); setProduct(""); }}
                >
                  <span>
                    <strong>{service.serviceName}</strong>
                    <em>{service.serviceFamily}</em>
                  </span>
                  <span className="catalog-inspect">{selected === service.serviceName ? "Selected" : "Inspect"}</span>
                </button>
              ))}
            </div>
          ) : (
            <p className="muted">{selected && !synced ? `${selected} is not in the synced catalog yet. Live rates are loaded beside this list.` : "No services match this search. Try another family, or open a VM size below."}</p>
          )}
        </section>

        <aside className="catalog-detail" id="catalog-service-detail" ref={detailRef} aria-live="polite">
          {selected && overview ? (
            <div className="catalog-summary">
              <div className="catalog-summary-title">
                <h2>{selected}</h2>
                {familyName ? <em>{familyName}</em> : <em>{synced ? "Service" : "Live rates"}</em>}
              </div>
              <p>{overview.summary}</p>
              <a href={overview.docsUrl} target="_blank" rel="noopener noreferrer">Microsoft pricing</a>
              {!synced ? <p className="muted">This service is not in the local catalog yet. Rates below come from the Retail Prices API{rateName && rateName !== selected ? ` as ${rateName}` : ""}.</p> : null}
              {rateName && rateName !== selected ? <p className="muted">Retail service name: {rateName}</p> : null}
            </div>
          ) : <h2>Products and rates</h2>}
          {selected ? <ServiceCosting name={rateName || selected} /> : null}
          {selected ? null : <p className="muted">Select a service to see its products, SKUs, and live retail rates.</p>}
          {selected ? (
            <div className="catalog-detail-filters">
              <label>
                Region
                <select className="text-input" aria-label="Service region" value={region} onChange={(event) => setRegion(event.target.value)}>
                  {regionsByGeography().map((group) => (
                    <optgroup key={group.geography} label={group.geography}>
                      {group.regions.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                    </optgroup>
                  ))}
                </select>
              </label>
              <label>
                Currency
                <select className="text-input" aria-label="Service currency" value={currency} onChange={(event) => setCurrency(event.target.value)}>
                  {CURRENCIES.map((code) => <option key={code}>{code}</option>)}
                </select>
              </label>
            </div>
          ) : null}
          {products.length ? (
            <div className="catalog-pills catalog-products" aria-label="Products">
              <button type="button" className={product ? "" : "on"} onClick={() => setProduct("")}>All products</button>
              {products.slice(0, 24).map((name) => (
                <button type="button" key={name} className={product === name ? "on" : ""} onClick={() => setProduct(name)}>{name}</button>
              ))}
            </div>
          ) : null}
          {loadingRates ? <p className="muted">Loading rates…</p> : null}
          {selected && !loadingRates && shownRates.length === 0 ? (
            <p className="muted">No retail meters came back for {rateName || selected} in {regionName}. Try another region.</p>
          ) : null}
          {shownRates.length ? (
            <div className="estimate-table-wrap">
              <table className="estimate-table catalog-rate-table">
                <thead><tr><th>Product</th><th>SKU</th><th>Meter</th><th className="num">Price</th><th></th></tr></thead>
                <tbody>
                  {shownRates.map((rate) => {
                    const href = rate.armSkuName ? `/vm/${encodeURIComponent(rate.armSkuName)}` : "/studio";
                    return (
                      <tr key={`${rate.productName}-${rate.skuName}-${rate.meterName}-${rate.unitOfMeasure}-${rate.retailPrice}`}>
                        <td>{rate.productName}</td>
                        <td>{rate.skuName}</td>
                        <td>{rate.meterName}</td>
                        <td className="num">{formatMoney(rate.retailPrice, rate.currencyCode || currency, rate.retailPrice < 1 ? 4 : 2)} <small>/ {rate.unitOfMeasure}</small></td>
                        <td><Link className="btn quiet" href={href}>{rate.armSkuName ? "Price in Studio" : "Add to sheet"}</Link></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : null}
        </aside>
      </div>

      <section className="catalog-vms">
        <h2>Popular VM sizes</h2>
        <p>Open a size for hourly rates, reservations, and hardware.</p>
        <SharedSizeLinks />
      </section>
    </div>
  );
}
