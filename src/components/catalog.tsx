"use client";

import { CATALOG_DESCRIPTION, CATALOG_TITLE, catalogSelection } from "@/lib/catalog-links";
import { ALL_REGIONS, CATALOG_REGION_KEY, catalogRatesPath, catalogRegion, catalogVmPath } from "@/lib/catalog-region";
import { layoutRates } from "@/lib/catalog-labels";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { ServiceCosting } from "./service-costing";
import { REGIONS, regionsByGeography } from "@/lib/azure/regions";
import { catalogLinkTarget, serviceCandidates, serviceOverview, serviceRetirement } from "@/lib/azure/service-match";
import { useDisplayFormat } from "@/lib/display-client";
import { CURRENCIES } from "@/lib/pricing/types";
import { searchSpecs } from "@/lib/vm/specs";
import { loadSession } from "@/lib/session-client";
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
  /** Present when Microsoft prices the meter in tiers; ordered by starting quantity. */
  tiers?: { from: number; price: number }[];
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

/** Services whose sizes can be requested as reserved capacity. */
const CAPACITY_SERVICES = new Set(["virtual machines"]);
const isVmSku = (sku: string) => /^Standard_[A-Za-z0-9_-]+$/.test(sku);

// Retirement dates are English calendar days, so pass an ISO day without a time zone.
function retirementDay(raw: string) {
  const [day, month, year] = raw.split(" ");
  const months = "January February March April May June July August September October November December".split(" ");
  const index = months.indexOf(month) + 1;
  if (!index || !year) return raw;
  return [year, String(index).padStart(2, "0"), day.padStart(2, "0")].join("-");
}

export function Catalog() {
  return (
    <div className="page catalog-page">
      <header className="page-head">
        <div>
          <h1>{CATALOG_TITLE}</h1>
          <p>{CATALOG_DESCRIPTION}</p>
        </div>
      </header>
      <Suspense fallback={<a href="/guide">How Azure pricing works</a>}>
        <CatalogBrowser />
      </Suspense>
    </div>
  );
}

function CatalogBrowser() {
  const pathname = usePathname();
  const { date, dateTime, rate: unitPrice, settings } = useDisplayFormat();
  const params = useSearchParams();
  const router = useRouter();
  const [query, setQuery] = useState(params.get("q") ?? "");
  const [services, setServices] = useState<Service[]>([]);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [family, setFamily] = useState("All");
  const [preferred, setPreferred] = useState<string | null>(null);
  const { id: region, invalid: invalidRegion } = catalogRegion(params.get("region"), preferred);
  const requestedCurrency = params.get("currency")?.toUpperCase() ?? settings.currency;
  const currency = CURRENCIES.find(code => code === requestedCurrency) ?? "";
  const browsing = region === ALL_REGIONS;
  const [selected, setSelected] = useState(() => catalogLinkTarget(params.get("service"), region, [])?.serviceName ?? "");
  const [matches, setMatches] = useState<{ query: string; services: Service[] } | null>(null);
  const [revision, setRevision] = useState(0);
  const [searchError, setSearchError] = useState("");
  const search = query.trim();
  const searching = Boolean(search) && matches?.query !== search && !searchError;
  const [loadedProducts, setProducts] = useState<string[]>([]);
  const [product, setProduct] = useState("");
  const [rateFilter, setRateFilter] = useState("");
  const [loadedRates, setRates] = useState<Rate[]>([]);
  const [ratesAge, setRatesAge] = useState<{ fetchedAt: string | null; source: string } | null>(null);
  const [loadedName, setRateName] = useState("");
  // Tie the results to the full query so a market switch never relabels older prices.
  const [loadedFor, setLoadedFor] = useState("");
  const [aliasIndex, setAliasIndex] = useState(0);
  const [loadingRates, setLoadingRates] = useState(false);
  const [slowRates, setSlowRates] = useState(false);
  const [ratesError, setRatesError] = useState("");
  const [retryKey, setRetryKey] = useState(0);
  const [elsewhere, setElsewhere] = useState<{ regions: string[]; global: boolean } | null>(null);
  const detailRef = useRef<HTMLElement | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const regionRef = useRef<HTMLSelectElement>(null);
  const lastService = useRef("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    try { setPreferred(window.localStorage.getItem(CATALOG_REGION_KEY)); } catch { /* Storage is optional. */ }
  }, []);

  useEffect(() => {
    void loadSession().then((user) => setSignedIn(Boolean(user)));
  }, []);

  // Resolve shared links against the full directory. Searching for a different
  // product must never change the active service or its pricing request.
  useEffect(() => {
    const controller = new AbortController();
    void api<{ services: Service[]; progress: Progress }>("/api/catalog", { signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted) return;
        setServices(data.services);
        setProgress(data.progress);
      })
      .catch((reason: Error) => { if (!controller.signal.aborted) setError(reason.message); });
    return () => controller.abort();
  }, [revision]);

  useEffect(() => {
    setSearchError("");
    if (!search) return;
    const controller = new AbortController();
    const handle = window.setTimeout(() => {
      void api<{ services: Service[] }>(`/api/catalog?q=${encodeURIComponent(search)}`, { signal: controller.signal })
        .then((data) => {
          if (!controller.signal.aborted) setMatches({ query: search, services: data.services });
        })
        .catch((reason: Error) => { if (!controller.signal.aborted) setSearchError(reason.message); });
    }, 200);
    return () => { window.clearTimeout(handle); controller.abort(); };
  }, [search, revision]);

  const serviceParam = params.get("service");
  const queryParam = params.get("q") ?? "";
  useEffect(() => { setQuery(queryParam); }, [queryParam]);
  useEffect(() => {
    const target = catalogLinkTarget(serviceParam, null, services);
    const name = target?.serviceName ?? "";
    setSelected(name);
    if (name && target?.family) setExpanded(target.family);
    if (name !== lastService.current) {
      setFamily("All");
      setProduct("");
      setRateFilter("");
      lastService.current = name;
    }
  }, [serviceParam, services]);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    list.scrollTop = 0;
    if (search || family !== "All") return;
    const active = list.querySelector<HTMLElement>('[aria-current="true"]');
    if (active) list.scrollTop = Math.max(0, active.offsetTop - list.clientHeight / 2);
  }, [selected, services, family, search]);

  const rateNames = useMemo(() => (selected ? serviceCandidates(selected) : []), [selected]);
  useEffect(() => { setAliasIndex(0); }, [selected, region, currency, product]);

  const ratesKey = JSON.stringify([selected, region, currency, product]);
  useEffect(() => {
    const name = rateNames[aliasIndex] ?? selected;
    const ratesUrl = catalogRatesPath(name, region, currency, product);
    if (!ratesUrl) return;
    let cancel = false;
    const controller = new AbortController();
    setLoadingRates(true);
    setSlowRates(false);
    setRatesError("");
    setElsewhere(null);
    // Cold lookups go to Microsoft's price list and can take a while; say so, then give up cleanly.
    const slow = setTimeout(() => setSlowRates(true), 5000);
    const limit = setTimeout(() => controller.abort(), 45000);
    void Promise.all([
      api<{ products: string[] }>(`/api/catalog/products?service=${encodeURIComponent(name)}`, { signal: controller.signal }),
      api<{ items: Rate[]; regions?: string[]; global?: boolean; fetchedAt?: string | null; source?: string }>(ratesUrl, { signal: controller.signal }),
    ])
      .then(([productData, rateData]) => {
        if (cancel) return;
        if (rateData.items.length === 0 && aliasIndex + 1 < rateNames.length && !rateData.regions?.length && !rateData.global) {
          setAliasIndex(aliasIndex + 1);
          return;
        }
        setProducts(previous => [...new Set([
          ...(product ? previous : []), ...productData.products, ...rateData.items.map(rate => rate.productName),
        ])].sort());
        setRates(rateData.items);
        setRatesAge(rateData.fetchedAt ? { fetchedAt: rateData.fetchedAt, source: rateData.source ?? "" } : null);
        setRateName(name);
        setLoadedFor(ratesKey);
        setElsewhere(rateData.items.length ? null : { regions: rateData.regions ?? [], global: Boolean(rateData.global) });
        setLoadingRates(false);
      })
      .catch((reason: Error) => {
        if (cancel) return;
        setRates([]);
        setProducts([]);
        setRateName("");
        setRatesAge(null);
        setLoadedFor(ratesKey);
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
  }, [aliasIndex, currency, product, rateNames, ratesKey, region, selected, retryKey]);

  function urlFor(service: string) {
    return catalogSelection(pathname, query, service, region, currency);
  }

  function changeMarket(nextRegion: string, nextCurrency: string) {
    // Preserve the product and avoid firing a second request in the old currency.
    setRateFilter("");
    router.push(catalogSelection(pathname, query, selected, nextRegion, nextCurrency), { scroll: false });
  }

  function chooseRegion(id: string) {
    setPreferred(id);
    try { window.localStorage.setItem(CATALOG_REGION_KEY, id); } catch { /* URL still tracks the choice. */ }
    changeMarket(id, currency);
    if (regionRef.current && document.activeElement !== regionRef.current) {
      regionRef.current.focus({ preventScroll: true });
      regionRef.current.scrollIntoView({ block: "nearest" });
    }
  }

  function choose(service: Service) {
    // Each service gets its own address, so a link can be shared and Back returns to the last one.
    lastService.current = service.serviceName;
    setSelected(service.serviceName);
    setExpanded(service.serviceFamily);
    setProduct("");
    setRateFilter("");
    router.push(urlFor(service.serviceName), { scroll: false });
    requestAnimationFrame(() => {
      const detail = detailRef.current;
      detail?.focus({ preventScroll: true });
      if (detail && (detail.getBoundingClientRect().top < 60 || window.matchMedia("(max-width: 900px)").matches)) {
        detail.scrollIntoView({ block: "start" });
      }
    });
  }

  function closeDetail() {
    lastService.current = "";
    setSelected("");
    router.push(urlFor(""), { scroll: false });
    requestAnimationFrame(() => searchRef.current?.focus());
  }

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
      setMatches(null);
      setRevision((value) => value + 1);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Catalog sync stopped.");
    } finally {
      setRunning(false);
    }
  }

  const familyRank = (name: string) => {
    const index = FAMILY_ORDER.indexOf(name);
    return index === -1 ? 99 : index;
  };
  const families = useMemo(() => {
    const counts = new Map<string, number>();
    for (const service of services) counts.set(service.serviceFamily, (counts.get(service.serviceFamily) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => familyRank(a[0]) - familyRank(b[0]) || a[0].localeCompare(b[0]));
  }, [services]);
  const groups = useMemo(() => {
    const results = !search ? services : matches?.query === search ? matches.services : [];
    const shown = family === "All" ? results : results.filter((service) => service.serviceFamily === family);
    const byFamily = new Map<string, Service[]>();
    for (const service of shown) byFamily.set(service.serviceFamily, [...(byFamily.get(service.serviceFamily) ?? []), service]);
    return [...byFamily.entries()]
      .sort((a, b) => familyRank(a[0]) - familyRank(b[0]) || a[0].localeCompare(b[0]))
      .map(([name, items]) => ({ name, items: items.sort((a, b) => a.serviceName.localeCompare(b.serviceName)) }));
  }, [services, family, search, matches]);
  const shownCount = groups.reduce((sum, group) => sum + group.items.length, 0);

  const selectedMeta = services.find((service) => service.serviceName === selected);
  const current = Boolean(selected) && loadedFor === ratesKey;
  const rates = current ? loadedRates : [];
  const products = current ? loadedProducts : [];
  const rateName = current ? loadedName : "";
  const busy = Boolean(selected) && (loadingRates || !current);
  const overview = selected ? serviceOverview(rateName || selected) : null;
  const retirement = selected ? serviceRetirement(rateName || selected) ?? serviceRetirement(selected) : null;
  const productOptions = product ? [...new Set([...loadedProducts, product])] : products;
  const familyName = selectedMeta?.serviceFamily;
  const needle = rateFilter.trim().toLowerCase();
  const shownRates = needle
    ? rates.filter((rate) => `${rate.productName} ${rate.skuName} ${rate.meterName} ${rate.armSkuName}`.toLowerCase().includes(needle))
    : rates;
  const rateGroups = useMemo(() => {
    const byProduct = new Map<string, Rate[]>();
    for (const rate of shownRates) byProduct.set(rate.productName, [...(byProduct.get(rate.productName) ?? []), rate]);
    const bySku = (a: Rate, b: Rate) => a.skuName.localeCompare(b.skuName, undefined, { numeric: true }) || a.meterName.localeCompare(b.meterName);
    return [...byProduct.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([name, items]) => [name, items.slice().sort(bySku)] as const);
  }, [shownRates]);
  const sizeHits = query.trim().length >= 2 ? searchSpecs(query, 4) : [];
  const location = REGIONS.find((item) => item.id === region);
  const regionName = browsing ? "All Azure regions" : location?.name ?? region;
  const capacityService = selected ? CAPACITY_SERVICES.has((rateName || selected).toLowerCase()) : false;

  const market = (
    <>
      <div className="catalog-market">
        <label className="catalog-select">
          <span>Region</span>
          <select className="text-input" aria-describedby="catalog-market-help" ref={regionRef} value={region} onChange={(event) => chooseRegion(event.target.value)}>
            <option value={ALL_REGIONS}>All Azure regions</option>
            {regionsByGeography().map((group) => (
              <optgroup key={group.geography} label={group.geography}>
                {group.regions.map((item) => <option key={item.id} value={item.id}>{item.name}{item.access ? " · " + item.access : ""}</option>)}
              </optgroup>
            ))}
          </select>
        </label>
        <label className="catalog-select narrow">
          <span>Currency</span>
          <select className="text-input" aria-describedby="catalog-market-help" value={currency} onChange={(event) => changeMarket(region, event.target.value)}>
            {!currency && <option value="" disabled>Choose currency</option>}
            {CURRENCIES.map((code) => <option key={code}>{code}</option>)}
          </select>
        </label>
      </div>
      <p id="catalog-market-help" className="muted small">Choose a specific region and a price currency. For example, Canada Central and CAD show Canadian dollar rates for that region. Global covers region-independent meters.</p>
      {invalidRegion && <p className="warn" role="alert">This link specifies an unknown Azure region. Choose a listed location to view prices.</p>}
      {location?.access && <p className="muted" role="note">{regionName} has {location.access} access. Check your subscription and service availability before you plan a deployment.</p>}
      {!currency && <p className="warn" role="alert">Choose a supported currency to view prices.</p>}
    </>
  );

  return (
    <div className={`catalog-layout${selected ? " has-selection" : ""}`}>
      <nav className="catalog-list" aria-label="Azure services">
        <div className="catalog-toolbar">
          <label className="catalog-select catalog-search-field">
            <span>Service</span>
            <span className="catalog-search">
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <circle cx="7" cy="7" r="4.25" fill="none" stroke="currentColor" strokeWidth="1.4" />
                <path d="M10.2 10.2L13.5 13.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
              </svg>
              <input
                className="text-input"
                type="search"
                ref={searchRef}
                value={query}
                placeholder="Search names, products or SKUs"
                aria-label="Find a service"
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.nativeEvent.isComposing && shownCount === 1) choose(groups[0].items[0]);
                }}
              />
            </span>
          </label>
          <label className="catalog-select">
            <span>Family</span>
            <select className="text-input" value={family} onChange={(event) => setFamily(event.target.value)}>
              <option value="All">All families ({services.length})</option>
              {families.map(([name, count]) => <option key={name} value={name}>{name} ({count})</option>)}
            </select>
          </label>
        </div>
        <div className="catalog-info">
          <span className="catalog-status" role="status">
            {searching ? "Searching…" : progress ? `${shownCount.toLocaleString(settings.locale)} of ${Math.max(progress.serviceCount, services.length).toLocaleString(settings.locale)} services` : error ? "Directory unavailable" : "Loading services…"}
          </span>
          {search || family !== "All" ? (
            <button type="button" className="text-btn" onClick={() => {
              setQuery("");
              setFamily("All");
              setExpanded(familyName ?? null);
              searchRef.current?.focus();
            }}>Clear filters</button>
          ) : signedIn ? (
            <button type="button" className="text-btn" disabled={running} onClick={() => void syncCatalog()}>
              {running ? "Syncing…" : "Sync catalog"}
            </button>
          ) : null}
        </div>
        <div className="catalog-directory" ref={listRef} aria-busy={searching}>
          {error || searchError ? <p className="warn" role="alert">{error || searchError} <button type="button" className="text-btn" onClick={() => {
            setError("");
            setRevision((value) => value + 1);
          }}>Try again</button></p> : null}
          {sizeHits.length ? (
            <div className="catalog-size-hits">
              <span>VM sizes</span>
              {sizeHits.map((spec) => (
                <Link key={spec.sku} href={catalogVmPath(spec.sku, region, currency)}>{spec.sku.replace(/^Standard_/, "")}</Link>
              ))}
            </div>
          ) : null}

          {groups.length ? groups.map((group) => (
            <details key={JSON.stringify([group.name, search, family])} className="catalog-group" style={{ "--family": familyColor(group.name) } as React.CSSProperties}
              open={Boolean(search) || family !== "All" || expanded === group.name}>
              <summary onClick={(event) => {
                if (search || family !== "All") return;
                event.preventDefault();
                const summary = event.currentTarget;
                setExpanded(expanded === group.name ? null : group.name);
                requestAnimationFrame(() => {
                  const list = listRef.current;
                  if (list && summary.parentElement?.hasAttribute("open")) list.scrollTop = summary.parentElement.offsetTop;
                });
              }}>{group.name} <span>{group.items.length}</span></summary>
              <ul>
                {group.items.map((service) => {
                  const retired = serviceRetirement(service.serviceName);
                  const on = selected === service.serviceName;
                  return (
                    <li key={`${service.serviceFamily}:${service.serviceName}`}>
                      <button type="button" className={on ? "on" : ""} aria-current={on ? "true" : undefined} onClick={() => choose(service)}>
                        <span>{service.serviceName}</span>
                        {retired ? <em className={retired.status}>{retired.status === "retired" ? "Retired" : "Retiring"}</em> : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </details>
          )) : progress && !searching && !searchError ? (
            <p className="muted">No matching services. Try a shorter name or clear the filters.</p>
          ) : null}
        </div>
      </nav>

      <article className="catalog-detail" id="catalog-service-detail" ref={detailRef} tabIndex={-1} aria-label={selected || "Service details"}>
          {!selected ? (
            <div className="catalog-empty">
              <h2>Choose a service</h2>
              {market}
              <p className="muted">{browsing
                ? "Choose a service, then narrow the region to see available rates."
                : "See Microsoft’s list prices in " + regionName + " and compare available purchase options."}</p>
              <div className="catalog-quick">
                {["Virtual Machines", "SQL Database", "Azure Kubernetes Service", "Foundry Models", "Storage", "Azure Firewall"].map((name) => {
                  const service = groups.flatMap(group => group.items).find((item) => item.serviceName === name);
                  return service ? <button type="button" key={name} onClick={() => choose(service)}>{name}</button> : null;
                })}
              </div>
            </div>
          ) : (
            <>
              <button type="button" className="text-btn catalog-back" onClick={closeDetail}>← Change service</button>
              <header className="catalog-detail-head">
                <div>
                  <h2>{selected}</h2>
                  <p className="muted">
                    {familyName ?? "Azure service"}
                    {rateName && rateName.toLowerCase() !== selected.toLowerCase() ? ` · priced as ${rateName}` : ""}
                    {` · ${regionName} · ${currency}`}
                  </p>
                </div>
                <div className="btn-row">
                  {capacityService && !browsing && region !== "global" ? <Link className="btn primary" href={`/capacity?new=1&region=${encodeURIComponent(region)}`}>Request capacity</Link> : null}
                  <Link className={`btn${capacityService && !browsing && region !== "global" ? "" : " primary"}`} href={"/studio?" + new URLSearchParams({ ...(browsing || region === "global" ? {} : { region }), currency })}>Estimate in Studio</Link>
                  {overview ? <a className="btn quiet" href={overview.docsUrl} target="_blank" rel="noopener noreferrer">Microsoft pricing<span className="sr-only"> (opens in a new tab)</span></a> : null}
                </div>
              </header>
              {retirement ? (
                <p className="warn" role="note">
                  {retirement.status === "retired" ? "Retired" : "Retiring"} on {date(retirementDay(retirement.date))}. Plan on {retirement.replacement} instead. Any meters below are left over in Microsoft&apos;s price list.
                </p>
              ) : null}
              {overview && !overview.summary.includes("is priced from the Microsoft Retail Prices API") ? <p className="catalog-summary">{overview.summary}</p> : null}

              {market}
              {capacityService ? <p className="muted">Looking for one size? Use the service search, for example “D4s v5”, to open its specs and prices.</p> : null}

              {browsing ? (
                <RegionBrowser key={selected} choose={chooseRegion} />
              ) : currency ? <section className="catalog-rates-section" aria-labelledby="catalog-rates-title">
                <div className="catalog-rates-head">
                  <h3 id="catalog-rates-title">Pay-as-you-go list prices</h3>
                  {rates.length > 6 || rateFilter ? (
                    <input className="text-input" type="search" value={rateFilter} placeholder="Filter SKU or meter" aria-label="Filter rates" onChange={(event) => setRateFilter(event.target.value)} />
                  ) : null}
                </div>
                {productOptions.length > 1 || product ? (
                  <label className="catalog-select catalog-products">
                    <span>Product</span>
                    <select className="text-input" value={product} onChange={(event) => {
                      setRateFilter("");
                      setProduct(event.target.value);
                    }}>
                      <option value="">All products</option>
                      {productOptions.map((name) => <option key={name}>{name}</option>)}
                    </select>
                  </label>
                ) : null}
                {busy ? (
                  <p className="muted" role="status">
                    {slowRates ? `Still waiting on Microsoft's Retail Prices API for ${selected} in ${regionName}. A first lookup can take up to half a minute.` : "Loading prices…"}
                  </p>
                ) : null}
                {ratesError && !busy ? (
                  <p className="warn" role="alert">
                    {ratesError} <button type="button" className="text-btn" onClick={() => setRetryKey((key) => key + 1)}>Try again</button>
                  </p>
                ) : null}
                {!busy && !ratesError && rates.length === 0 ? (
                  <div className="catalog-elsewhere">
                    <p className="muted">
                      {`No list prices for ${rateName || selected} in ${regionName}.`}
                      {elsewhere?.regions.length ? " It is priced in:" : " Try another location."}
                    </p>
                    {elsewhere?.global && region !== "global" && !elsewhere.regions.includes("global") ? (
                      <button type="button" className="btn primary" onClick={() => chooseRegion("global")}>View Global prices</button>
                    ) : null}
                    {elsewhere?.regions.length ? (
                      <div className="catalog-pills wrap">
                        {elsewhere.regions.map((id) => (
                          <button type="button" key={id} onClick={() => chooseRegion(id)}>{REGIONS.find((item) => item.id === id)?.name ?? id}</button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ) : null}
                {!busy && rates.length > 0 && shownRates.length === 0 ? <p className="muted">No prices match “{rateFilter}”. <button type="button" className="text-btn" onClick={() => setRateFilter("")}>Clear filter</button></p> : null}
                {!busy && rateGroups.length ? (
                  <div className="catalog-rate-groups">
                    {rateGroups.map(([productName, items]) => (
                      <section key={productName}>
                        {rateGroups.length > 1 || productName.toLowerCase() !== (rateName || selected).toLowerCase() ? <h4>{productName}</h4> : null}
                        <ul className="catalog-rate-list">
                          {layoutRates(items).map((row) => row.kind === "heading" ? (
                            <li key={`sku-${row.sku}`} className="catalog-rate-sku">{row.sku}</li>
                          ) : ((rate) => (
                            <li key={`${rate.skuName}-${rate.meterName}-${rate.unitOfMeasure}`}>
                              <span className="catalog-rate-name">
                                <b>{row.title}</b>
                                {row.detail ? <small>{row.detail}</small> : null}
                              </span>
                              <span className="catalog-rate-price">
                                {rate.tiers ? <small>from</small> : null}
                                {rate.retailPrice === 0 ? "No charge" : unitPrice(rate.retailPrice, rate.currencyCode || currency, rate.retailPrice < 1 ? 4 : 2)}
                                <small>per {rate.unitOfMeasure.replace(/^1 /, "").replace(/^1\//, "")}</small>
                              </span>
                              {rate.tiers ? <TierLadder tiers={rate.tiers} unit={rate.unitOfMeasure} currency={rate.currencyCode || currency} /> : null}
                              {isVmSku(rate.armSkuName) ? (
                                <span className="catalog-rate-actions">
                                  <Link href={catalogVmPath(rate.armSkuName, region, currency)}>Compare</Link>
                                  {region === "global" || /spot|low priority/i.test(`${rate.skuName} ${rate.meterName}`) ? null : (
                                    <Link href={`/capacity?new=1&sku=${encodeURIComponent(rate.armSkuName)}&region=${encodeURIComponent(region)}`}>Request capacity</Link>
                                  )}
                                </span>
                              ) : null}
                            </li>
                          ))(row.rate))}
                        </ul>
                      </section>
                    ))}
                    {rates.length >= 60 ? <p className="muted">Showing the first 60 prices. Pick a product or filter to narrow them.</p> : null}
                  </div>
                ) : null}
                {!busy && ratesAge?.fetchedAt && rates.length ? (
                  <p className="catalog-rates-age muted">
                    Prices from Microsoft&apos;s Retail Prices API, fetched{" "}
                    <time dateTime={ratesAge.fetchedAt}>{dateTime(ratesAge.fetchedAt)}</time>
                    {ratesAge.source === "stale" ? ". Microsoft didn't answer just now, so this is the last saved copy." : ". Meridian keeps a copy for a day before asking again."}
                  </p>
                ) : null}
              </section> : null}

              <ServiceCosting name={rateName || selected} part="levers" />
              <ServiceCosting name={rateName || selected} part="guide" />
            </>
          )}
      </article>
    </div>
  );
}

function RegionBrowser({ choose }: { choose: (id: string) => void }) {
  const [filter, setFilter] = useState("");
  const normalize = (text: string) => text.toLowerCase().replace(/[\s_-]/g, "");
  const needle = normalize(filter);
  const groups = regionsByGeography().filter(group => group.geography !== "Global").map(({ geography, regions }) => ({
    geography,
    regions: regions.filter(item => [item.name, item.id, geography].some(text => normalize(text).includes(needle))),
  })).filter(group => group.regions.length);
  const results = groups.flatMap(group => group.regions);
  const globalMatch = "global".includes(needle);

  return (
    <section className="catalog-rates-section" aria-labelledby="catalog-choose-region">
      <div className="catalog-rates-head">
        <h3 id="catalog-choose-region">Choose a region to see prices</h3>
      </div>
      <input className="text-input catalog-region-search" type="search" aria-label="Find a region"
        placeholder="Search by region, geography or code" value={filter}
        onChange={event => setFilter(event.target.value)}
        onKeyDown={event => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
          const exact = results.find(item => normalize(item.id) === needle || normalize(item.name) === needle);
          if (exact) choose(exact.id);
          else if (results.length + Number(globalMatch) === 1) choose(globalMatch ? "global" : results[0].id);
        }} />
      {globalMatch && <div className="catalog-global">
        <span>Global covers meters billed independently of region.</span>
        <button type="button" className="btn" onClick={() => choose("global")}>View Global prices</button>
      </div>}
      {needle && <p className="catalog-location-count" role="status">
        {results.length || globalMatch ? `${results.length + Number(globalMatch)} matching location${results.length + Number(globalMatch) === 1 ? "" : "s"}` : "No matching regions."}
        {" "}<button type="button" className="text-btn" onClick={() => setFilter("")}>Show all regions</button>
      </p>}
      {groups.map(({ geography, regions }) => (
        <details key={geography + needle} className="catalog-geography" open={Boolean(needle)}>
          <summary>{geography}<span>{regions.length}</span></summary>
          <div className="catalog-locations">
            {regions.map(item => <button type="button" key={item.id} onClick={() => choose(item.id)}>{item.name}{item.access ? " · " + item.access : ""}</button>)}
          </div>
        </details>
      ))}
      <p className="muted catalog-region-note">Prices and availability vary by service and region.</p>
    </section>
  );
}

/** Tiered meters, e.g. data transfer: "First 5 GB free · 5 GB–10 TB $0.087 · …". */
function TierLadder({ tiers, unit, currency }: { tiers: { from: number; price: number }[]; unit: string; currency: string }) {
  const { rate: unitPrice, settings } = useDisplayFormat();
  const base = unit.replace(/^1\s*/, "").replace(/^\//, "");
  // "1/Month" prices a count each month (e.g. activity runs), so the tiers are counts, not months.
  const perPeriod = /^1\s*\/\s*(hour|day|month)$/i.exec(unit.trim());
  const amount = (value: number) => {
    if (perPeriod) return value.toLocaleString(settings.locale);
    if (/^GB$/i.test(base) && value >= 1024) return `${(value / 1024).toLocaleString(settings.locale, { maximumFractionDigits: 1 })} TB`;
    return `${value.toLocaleString(settings.locale)} ${base}`;
  };
  return (
    <ol className="catalog-tiers" aria-label="Price tiers">
      {tiers.map((tier, index) => {
        const next = tiers[index + 1];
        const span = next ? (tier.from === 0 ? `First ${amount(next.from)}` : `${amount(tier.from)} to ${amount(next.from)}`) : `Over ${amount(tier.from)}`;
        const range = perPeriod ? `${span} a ${perPeriod[1].toLowerCase()}` : span;
        return (
          <li key={tier.from}>
            <span>{range}</span>
            <b>{tier.price === 0 ? "Free" : unitPrice(tier.price, currency, tier.price < 1 ? 4 : 2)}</b>
          </li>
        );
      })}
    </ol>
  );
}

/** A steady colour per service family, so families are easy to tell apart in the list. */
const FAMILY_COLORS = ["#0078d4", "#8764b8", "#038387", "#ca5010", "#107c10", "#c239b3", "#4f6bed", "#986f0b", "#e3008c", "#00b7c3"];
function familyColor(name: string): string {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return FAMILY_COLORS[hash % FAMILY_COLORS.length];
}
