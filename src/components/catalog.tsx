"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { ServiceCosting } from "./service-costing";
import { REGIONS, regionsByGeography } from "@/lib/azure/regions";
import { catalogLinkTarget, serviceCandidates, serviceOverview, serviceRetirement } from "@/lib/azure/service-match";
import { formatMoney } from "@/lib/format";
import { CURRENCIES } from "@/lib/pricing/types";
import { searchSpecs } from "@/lib/vm/specs";
import { api } from "./api";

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
  const [loadedProducts, setProducts] = useState<string[]>([]);
  const [product, setProduct] = useState("");
  const [loadedRates, setRates] = useState<Rate[]>([]);
  const [loadedName, setRateName] = useState("");
  // The service the loaded rates belong to, so nothing from the previous service is ever shown.
  const [loadedFor, setLoadedFor] = useState("");
  const [aliasIndex, setAliasIndex] = useState(0);
  const [loadingRates, setLoadingRates] = useState(false);
  const [slowRates, setSlowRates] = useState(false);
  const [ratesError, setRatesError] = useState("");
  const [retryKey, setRetryKey] = useState(0);
  const [elsewhere, setElsewhere] = useState<{ regions: string[]; global: boolean } | null>(null);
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
    const controller = new AbortController();
    const name = rateNames[aliasIndex] ?? selected;
    setLoadingRates(true);
    setSlowRates(false);
    setRatesError("");
    setElsewhere(null);
    // Cold lookups go to Microsoft's price list and can take a while; say so, then give up cleanly.
    const slow = setTimeout(() => setSlowRates(true), 5000);
    const limit = setTimeout(() => controller.abort(), 45000);
    const ratesUrl = `/api/catalog/rates?service=${encodeURIComponent(name)}&region=${encodeURIComponent(region)}&currency=${encodeURIComponent(currency)}${product ? `&product=${encodeURIComponent(product)}` : ""}`;
    void Promise.all([
      api<{ products: string[] }>(`/api/catalog/products?service=${encodeURIComponent(name)}`, { signal: controller.signal }),
      api<{ items: Rate[]; regions?: string[]; global?: boolean }>(ratesUrl, { signal: controller.signal }),
    ])
      .then(([productData, rateData]) => {
        if (cancel) return;
        if (rateData.items.length === 0 && aliasIndex + 1 < rateNames.length && !rateData.regions?.length) {
          setAliasIndex(aliasIndex + 1);
          return;
        }
        setProducts(productData.products);
        setRates(rateData.items);
        setRateName(name);
        setLoadedFor(selected);
        setElsewhere(rateData.items.length ? null : { regions: rateData.regions ?? [], global: Boolean(rateData.global) });
        setLoadingRates(false);
      })
      .catch((reason: Error) => {
        if (cancel) return;
        setRates([]);
        setLoadedFor(selected);
        setRatesError(controller.signal.aborted
          ? "Microsoft's Retail Prices API did not answer in time. It is often slow on a first lookup; try again."
          : reason.message);
        setLoadingRates(false);
      })
      .finally(() => {
        clearTimeout(slow);
        clearTimeout(limit);
      });
    return () => {
      cancel = true;
      clearTimeout(slow);
      clearTimeout(limit);
      controller.abort();
    };
  }, [aliasIndex, currency, product, rateNames, region, selected, retryKey]);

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
  const current = Boolean(selected) && loadedFor === selected;
  const rates = current ? loadedRates : [];
  const products = current ? loadedProducts : [];
  const rateName = current ? loadedName : "";
  const busy = Boolean(selected) && (loadingRates || !current);
  const overview = selected ? serviceOverview(rateName || selected) : null;
  const retirement = selected ? serviceRetirement(rateName || selected) ?? serviceRetirement(selected) : null;
  // The synced catalog has no products for some services; fall back to the products in the rates.
  const productList = products.length ? products : [...new Set(rates.map((rate) => rate.productName))].sort();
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
            <p className="muted">{selected && !synced ? `${selected} is not in the synced catalog yet. Live rates are loaded beside this list.` : "No services match this search. Try another name or family."}</p>
          )}
        </section>

        <aside className="catalog-detail" id="catalog-service-detail" ref={detailRef} aria-live="polite">
          {selected && overview ? (
            <div className="catalog-summary">
              <div className="catalog-summary-title">
                <h2>{selected}</h2>
                {familyName ? <em>{familyName}</em> : <em>{synced ? "Service" : "Live rates"}</em>}
              </div>
              {retirement ? (
                <p className="warn" role="note">
                  {retirement.status === "retired" ? `Retired on ${retirement.date}.` : `Retiring on ${retirement.date}.`} Microsoft {retirement.status === "retired" ? "no longer offers" : "is retiring"} this service; plan on {retirement.replacement} instead. Any meters below are left over in the price list.
                </p>
              ) : null}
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
          {productList.length > 1 || product ? (
            <div className="catalog-pills catalog-products" aria-label="Products">
              <button type="button" className={product ? "" : "on"} onClick={() => setProduct("")}>All products</button>
              {productList.slice(0, 24).map((name) => (
                <button type="button" key={name} className={product === name ? "on" : ""} onClick={() => setProduct(name)}>{name}</button>
              ))}
            </div>
          ) : null}
          {busy ? (
            <p className="muted" role="status">
              {slowRates ? `Still waiting on Microsoft's Retail Prices API for ${selected} in ${regionName}. A first lookup can take up to half a minute.` : "Loading rates…"}
            </p>
          ) : null}
          {ratesError && !busy ? (
            <p className="warn" role="alert">
              {ratesError} <button type="button" className="text-btn" onClick={() => setRetryKey((key) => key + 1)}>Try again</button>
            </p>
          ) : null}
          {selected && !busy && !ratesError && rates.length === 0 ? (
            <div className="catalog-elsewhere">
              <p className="muted">
                {`No retail meters came back for ${rateName || selected} in ${regionName}.`}
                {elsewhere?.regions.length ? " It is priced in these regions:" : elsewhere?.global ? " Its meters are not tied to a region; choose any region or check the Microsoft pricing page." : " Try another region."}
              </p>
              {elsewhere?.regions.length ? (
                <div className="catalog-pills">
                  {elsewhere.regions.map((id) => (
                    <button type="button" key={id} onClick={() => setRegion(id)}>{REGIONS.find((item) => item.id === id)?.name ?? id}</button>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
          {selected && !busy && rates.length > 0 && shownRates.length === 0 ? (
            <p className="muted">No rates match the search “{query}”.</p>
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
    </div>
  );
}
