"use client";

import { meterLabel } from "@/lib/catalog-labels";
import type { CatalogRow } from "@/lib/azure/catalog-rows";
import { useState } from "react";
import { diskSizes, performanceLimits, DISK_SERIES_LABEL, type DiskSeries } from "@/lib/disks";
import { REGIONS } from "@/lib/azure/regions";
import { VmSkuSelect } from "./vm-sku-select";
import type { WorkDraft } from "@/lib/azure/resolve";
import { Field, Segmented, Tip } from "./ui";

const SERVICES = [
  ["vm", "Virtual Machines", "Size, OS, commitment, disks, and egress."],
  ["aks", "Azure Kubernetes Service", "Cluster tier plus a node pool and OS disks."],
  ["disk", "Managed Disks", "Premium SSD, Standard SSD, HDD, v2, and Ultra."],
  ["cassandra", "Managed Cassandra", "Node SKU, count, and data disks."],
  ["redis", "Azure Managed Redis", "Balanced, memory, compute, or flash tiers."],
  ["storage", "Storage account", "Blob tier, redundancy, and capacity."],
  ["bandwidth", "Data transfer", "Internet egress or inter-region transfer."],
  ["sql", "Azure SQL Database", "General Purpose vCore."],
  ["monitor", "Log Analytics", "Ingestion gigabytes."],
  ["meter", "Any Azure service", "Search the live retail catalog."],
] as const;

export function AddPanel({ region, currency, onAdd, busy }: { region: string; currency: string; onAdd: (drafts: WorkDraft[]) => void; busy: boolean }) {
  const [kind, setKind] = useState<(typeof SERVICES)[number][0] | null>(null);
  return (
    <aside className="card flat pad">
      <div className="panel-title">
        <h2>{kind ? "Configure" : "Choose a service"}</h2>
        {kind ? <button type="button" className="btn quiet" onClick={() => setKind(null)}>Back</button> : null}
      </div>
      {!kind ? (
        <div className="service-list">
          {SERVICES.map(([id, name, blurb]) => (
            <button key={id} type="button" onClick={() => setKind(id)}>
              {name}
              <small>{blurb}</small>
            </button>
          ))}
        </div>
      ) : (
        <Configurator kind={kind} region={region} currency={currency} busy={busy} onAdd={onAdd} />
      )}
    </aside>
  );
}

function Configurator({ kind, region, currency, busy, onAdd }: { kind: string; region: string; currency: string; busy: boolean; onAdd: (drafts: WorkDraft[]) => void }) {
  if (kind === "vm") return <VmForm region={region} busy={busy} onAdd={onAdd} />;
  if (kind === "aks") return <AksForm region={region} busy={busy} onAdd={onAdd} />;
  if (kind === "disk") return <DiskForm region={region} busy={busy} onAdd={onAdd} />;
  if (kind === "redis") return <RedisForm region={region} busy={busy} onAdd={onAdd} />;
  if (kind === "cassandra") return <CassandraForm region={region} busy={busy} onAdd={onAdd} />;
  if (kind === "storage") return <StorageForm region={region} busy={busy} onAdd={onAdd} />;
  if (kind === "bandwidth") return <BandwidthForm region={region} busy={busy} onAdd={onAdd} />;
  if (kind === "sql") return <SqlForm region={region} busy={busy} onAdd={onAdd} />;
  if (kind === "monitor") return <MonitorForm region={region} busy={busy} onAdd={onAdd} />;
  return <MeterForm region={region} currency={currency} busy={busy} onAdd={onAdd} />;
}

function VmForm({ region, busy, onAdd }: { region: string; busy: boolean; onAdd: (drafts: WorkDraft[]) => void }) {
  const [sku, setSku] = useState("Standard_D4s_v5");
  const [role, setRole] = useState("Application servers");
  const [os, setOs] = useState("linux");
  const [model, setModel] = useState("ri-3");
  const [billing, setBilling] = useState("monthly");
  const [quantity, setQuantity] = useState(2);
  const [hours, setHours] = useState(730);
  const [diskSize, setDiskSize] = useState("P20");
  const [diskCount, setDiskCount] = useState(0);
  const [egress, setEgress] = useState(0);
  const [recoveryRegion, setRecoveryRegion] = useState("");
  return (
    <form className="stack" onSubmit={(event) => { event.preventDefault(); onAdd([{
      kind: "vm", role, region, sku, os, model, riBilling: billing, quantity, hoursPerMonth: hours,
      disks: diskCount > 0 ? [{ series: diskSize.startsWith("E") ? "standard-ssd" : diskSize.startsWith("S") ? "standard-hdd" : "premium", size: diskSize, redundancy: "LRS", count: diskCount }] : [],
      egress: egress > 0 ? { mode: "internet", gb: egress } : undefined,
      siteRecovery: recoveryRegion ? { targetRegion: recoveryRegion } : undefined,
    }]); }}>
      <Field label="Workload role"><input className="text-input" value={role} onChange={(event) => setRole(event.target.value)} /></Field>
      <Field label="VM size" hint="Every Azure VM size in Microsoft's price list, grouped by series. Type in the filter to narrow it, e.g. D4s, A100 or 8 vcpu.">
        <VmSkuSelect value={sku} onChange={setSku} />
      </Field>
      <Field label="Operating system" hint="Windows with Hybrid Benefit uses the Linux compute rate. Dev/Test does the same removal once, not twice.">
        <select className="text-input" value={os} onChange={(event) => setOs(event.target.value)}>
          <option value="linux">Linux</option>
          <option value="windows">Windows license included</option>
          <option value="windows-ahb">Windows Hybrid Benefit</option>
          <option value="sql">SQL Server and Windows Hybrid Benefit</option>
        </select>
      </Field>
      <Field label="Commitment" hint="A reservation is size-and-region specific. A savings plan is an hourly spend commitment you can move across compute. Spot can be evicted.">
        <select className="text-input" value={model} onChange={(event) => setModel(event.target.value)}>
          <option value="payg">Pay as you go</option>
          <option value="ri-1">1 year reserved</option>
          <option value="ri-3">3 year reserved</option>
          <option value="sp-1">1 year savings plan</option>
          <option value="sp-3">3 year savings plan</option>
          <option value="spot">Spot</option>
          <option value="low">Low priority</option>
        </select>
      </Field>
      {model.startsWith("ri-") ? (
        <Field label="Reservation billing" hint="Monthly billing shows upfront $0 and an amortized monthly charge. All upfront pays the commitment now.">
          <Segmented value={billing} onChange={setBilling} label="Reservation billing" options={[{ value: "monthly", label: "Monthly" }, { value: "upfront", label: "All upfront" }]} />
        </Field>
      ) : null}
      <div className="stat-grid">
        <Field label="Quantity"><input className="text-input" type="number" min={0} max={100000} step={1} required value={Number.isFinite(quantity) ? quantity : ""} onChange={(event) => setQuantity(event.target.valueAsNumber)} /></Field>
        <Field label="Hours / month" hint="730 is 24 × 365 ÷ 12, the usual always-on month. Use 160 for a business-hours dev box.">
          <input className="text-input" type="number" min={0} max={744} step="any" required value={Number.isFinite(hours) ? hours : ""} onChange={(event) => setHours(event.target.valueAsNumber)} />
        </Field>
      </div>
      <div className="btn-row">
        {[160, 360, 730].map((preset) => <button type="button" className="btn quiet" key={preset} onClick={() => setHours(preset)}>{preset} h</button>)}
      </div>
      <div className="stat-grid">
        <Field label="Bundled disks"><input className="text-input" value={diskSize} onChange={(event) => setDiskSize(event.target.value.toUpperCase())} /></Field>
        <Field label="Disk count"><input className="text-input" type="number" min={0} value={diskCount} onChange={(event) => setDiskCount(Number(event.target.value))} /></Field>
      </div>
      <Field label="Outbound GB / month"><input className="text-input" type="number" min={0} value={egress} onChange={(event) => setEgress(Number(event.target.value))} /></Field>
      <Field label="Site Recovery" hint="Protect these VMs with Azure Site Recovery: a per-VM fee, replica disks in the target region, and replication of changed data (50 GB per VM a month, editable on the line).">
        <select className="text-input" value={recoveryRegion} onChange={(event) => setRecoveryRegion(event.target.value)}>
          <option value="">Off</option>
          {REGIONS.filter((item) => item.id !== region).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </Field>
      <button className="btn primary" disabled={busy} type="submit">{busy ? "Pricing…" : "Add to BOM"}</button>
    </form>
  );
}

function AksForm({ region, busy, onAdd }: { region: string; busy: boolean; onAdd: (drafts: WorkDraft[]) => void }) {
  const [role, setRole] = useState("AKS: Shared application workers");
  const [sku, setSku] = useState("Standard_D4s_v5");
  const [nodes, setNodes] = useState(3);
  const [tier, setTier] = useState("standard");
  const [fee, setFee] = useState(true);
  const [disk, setDisk] = useState("P20");
  return (
    <form className="stack" onSubmit={(event) => { event.preventDefault(); onAdd([{ kind: "aks", role, region, sku, nodes, clusters: 1, tier, includeClusterFee: fee, os: "linux", model: "ri-3", riBilling: "monthly", hoursPerMonth: 730, osDisk: { series: disk.startsWith("E") ? "standard-ssd" : "premium", size: disk, redundancy: "LRS", count: nodes } }]); }}>
      <Field label="Pool role"><input className="text-input" value={role} onChange={(event) => setRole(event.target.value)} /></Field>
      <Field label="Node SKU"><input className="text-input" value={sku} onChange={(event) => setSku(event.target.value)} /></Field>
      <Field label="Nodes"><input className="text-input" type="number" min={1} value={nodes} onChange={(event) => setNodes(Number(event.target.value))} /></Field>
      <Field label="Cluster tier" hint="Include the cluster fee once. Automatic also charges for each managed vCPU in every pool.">
        <select className="text-input" value={tier} onChange={(event) => setTier(event.target.value)}>
          <option value="free">Free</option>
          <option value="standard">Standard</option>
          <option value="automatic">Automatic</option>
        </select>
      </Field>
      <label className="field"><span className="field-label">Include cluster charge</span><input type="checkbox" checked={fee} onChange={(event) => setFee(event.target.checked)} /></label>
      <Field label="OS disk size"><input className="text-input" value={disk} onChange={(event) => setDisk(event.target.value.toUpperCase())} /></Field>
      <button className="btn primary" disabled={busy}>Add node pool</button>
    </form>
  );
}

function DiskForm({ region, busy, onAdd }: { region: string; busy: boolean; onAdd: (drafts: WorkDraft[]) => void }) {
  const [series, setSeries] = useState<DiskSeries>("premium");
  const [size, setSize] = useState("P20");
  const [count, setCount] = useState(4);
  const [redundancy, setRedundancy] = useState("LRS");
  const [operations, setOperations] = useState(0);
  const [iops, setIops] = useState(3000);
  const [mbps, setMbps] = useState(125);
  const sizes = diskSizes(series);
  const provisioned = series === "premium-v2" || series === "ultra";
  const metered = series === "standard-ssd" || series === "standard-hdd";
  const limits = performanceLimits(series, Number(size), iops);
  function chooseSeries(next: DiskSeries) {
    const gib = sizes.find(option => option.sku === size)?.gib ?? Number(size);
    const options = diskSizes(next);
    const defaults = performanceLimits(next, gib, 0);
    setSize(options.find(option => option.gib >= gib)?.sku ?? options.at(-1)?.sku ?? String(Math.max(defaults.minGiB, gib)));
    setIops(defaults.minIops);
    setMbps(defaults.minMbps);
    setRedundancy("LRS");
    setSeries(next);
  }
  return (
    <form className="stack" onSubmit={(event) => {
      event.preventDefault();
      onAdd([{ kind: "disk", role: `${DISK_SERIES_LABEL[series]} ${size}${provisioned ? " GiB" : ""}`,
        region, series, size, redundancy, count, operations: metered ? operations : 0, group: "Storage",
        ...(provisioned ? { iops, throughputMbps: mbps } : {}) }]);
    }}>
      <Field label="Series">
        <select className="text-input" value={series} onChange={(event) => chooseSeries(event.target.value as DiskSeries)}>
          {Object.entries(DISK_SERIES_LABEL).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </Field>
      {sizes.length ? (
        <Field label="Size">
          <select className="text-input" value={size} onChange={(event) => setSize(event.target.value)}>
            {sizes.map((item) => <option key={item.sku} value={item.sku}>{item.sku} · {item.gib.toLocaleString("en-US")} GiB</option>)}
          </select>
        </Field>
      ) : (
        <>
          <Field label="Capacity per disk (GiB)"><input className="text-input" type="number" required min={limits.minGiB} max={limits.maxGiB} value={size} onChange={(event) => setSize(event.target.value)} /></Field>
          <Field label="IOPS per disk" hint={`${limits.minIops} to ${limits.maxIops} for this capacity`}><input className="text-input" type="number" required min={limits.minIops} max={limits.maxIops} value={iops} onChange={(event) => setIops(Number(event.target.value))} /></Field>
          <Field label="Throughput per disk (MB/s)" hint={`${limits.minMbps} to ${limits.maxMbps} for this IOPS setting`}><input className="text-input" type="number" required min={limits.minMbps} max={limits.maxMbps} value={mbps} onChange={(event) => setMbps(Number(event.target.value))} /></Field>
        </>
      )}
      {provisioned || series === "standard-hdd" ? <p>Locally redundant storage (LRS)</p> :
        <Field label="Redundancy"><Segmented value={redundancy} onChange={setRedundancy} label="Redundancy" options={[{ value: "LRS", label: "LRS" }, { value: "ZRS", label: "ZRS" }]} /></Field>}
      <Field label="Count"><input className="text-input" type="number" min={1} required value={count} onChange={(event) => setCount(Number(event.target.value))} /></Field>
      {metered && <Field label="Operations / month" hint="Total across all disks, spread evenly over 730 hours."><input className="text-input" type="number" min={0} value={operations} onChange={(event) => setOperations(Number(event.target.value))} /></Field>}
      <button className="btn primary" disabled={busy}>Add disks</button>
    </form>
  );
}

function RedisForm({ region, busy, onAdd }: { region: string; busy: boolean; onAdd: (drafts: WorkDraft[]) => void }) {
  const [tier, setTier] = useState("Balanced");
  const [sku, setSku] = useState("B20");
  const [ha, setHa] = useState(true);
  const [model, setModel] = useState("ri-3");
  return (
    <form className="stack" onSubmit={(event) => { event.preventDefault(); onAdd([{ kind: "redis", role: `Redis ${sku}`, region, tier, sku, quantity: 1, ha, model, riBilling: "monthly", hoursPerMonth: 730, group: "Cache" }]); }}>
      <Field label="Tier">
        <select className="text-input" value={tier} onChange={(event) => setTier(event.target.value)}>
          {["Balanced", "Memory Optimized", "Compute Optimized", "Flash Optimized"].map((item) => <option key={item}>{item}</option>)}
        </select>
      </Field>
      <Field label="SKU" hint="Examples: B10, B20, B50, B100. Meridian reads the live meter for the SKU you type."><input className="text-input" value={sku} onChange={(event) => setSku(event.target.value.toUpperCase())} /></Field>
      <label className="field"><span className="field-label">High availability <Tip label="If Microsoft publishes a separate HA meter it is used. Otherwise the line is priced as a primary plus replica." /></span><input type="checkbox" checked={ha} onChange={(event) => setHa(event.target.checked)} /></label>
      <Field label="Commitment">
        <select className="text-input" value={model} onChange={(event) => setModel(event.target.value)}>
          <option value="payg">Pay as you go</option>
          <option value="ri-1">1 year reserved</option>
          <option value="ri-3">3 year reserved</option>
        </select>
      </Field>
      <button className="btn primary" disabled={busy}>Add Redis</button>
    </form>
  );
}

function CassandraForm({ region, busy, onAdd }: { region: string; busy: boolean; onAdd: (drafts: WorkDraft[]) => void }) {
  const [sku, setSku] = useState("Standard_D32s_v4");
  const [nodes, setNodes] = useState(3);
  return (
    <form className="stack" onSubmit={(event) => { event.preventDefault(); onAdd([{ kind: "cassandra", role: "Cassandra cluster", region, sku, quantity: nodes, hoursPerMonth: 730, disksPerNode: 2, diskGb: 1024, group: "Data" }]); }}>
      <Field label="Node SKU"><input className="text-input" value={sku} onChange={(event) => setSku(event.target.value)} /></Field>
      <Field label="Nodes"><input className="text-input" type="number" min={1} value={nodes} onChange={(event) => setNodes(Number(event.target.value))} /></Field>
      <p className="muted">Default 730 hours and two 1,024 GiB data disks on each node. Hours are editable on the line.</p>
      <button className="btn primary" disabled={busy}>Add Cassandra</button>
    </form>
  );
}

function StorageForm({ region, busy, onAdd }: { region: string; busy: boolean; onAdd: (drafts: WorkDraft[]) => void }) {
  const [access, setAccess] = useState("Hot");
  const [redundancy, setRedundancy] = useState("LRS");
  const [gb, setGb] = useState(1000);
  return (
    <form className="stack" onSubmit={(event) => { event.preventDefault(); onAdd([{ kind: "storage", role: `${access} blob`, region, access, redundancy, gb, group: "Storage" }]); }}>
      <Field label="Access tier"><select className="text-input" value={access} onChange={(event) => setAccess(event.target.value)}>{["Hot", "Cool", "Cold", "Archive"].map((item) => <option key={item}>{item}</option>)}</select></Field>
      <Field label="Redundancy"><select className="text-input" value={redundancy} onChange={(event) => setRedundancy(event.target.value)}>{["LRS", "ZRS", "GRS", "RA-GRS"].map((item) => <option key={item}>{item}</option>)}</select></Field>
      <Field label="Capacity GB"><input className="text-input" type="number" min={1} value={gb} onChange={(event) => setGb(Number(event.target.value))} /></Field>
      <button className="btn primary" disabled={busy}>Add storage</button>
    </form>
  );
}

function BandwidthForm({ region, busy, onAdd }: { region: string; busy: boolean; onAdd: (drafts: WorkDraft[]) => void }) {
  const [mode, setMode] = useState("internet");
  const [gb, setGb] = useState(1000);
  const [destination, setDestination] = useState(region === "eastasia" ? "East US" : "East Asia");
  return (
    <form className="stack" onSubmit={(event) => { event.preventDefault(); onAdd([{ kind: "bandwidth", role: mode === "internet" ? "Internet egress" : "Inter-region transfer", region, mode, gb, destination: mode === "inter-region" ? destination : "", group: "Network" }]); }}>
      <Field label="Path" hint="Internet egress uses the Microsoft global network. For transfers between Azure regions, the destination determines the rate.">
        <Segmented value={mode} onChange={setMode} label="Path" options={[{ value: "internet", label: "Internet" }, { value: "inter-region", label: "Inter-region" }]} />
      </Field>
      <Field label="Gigabytes / month"><input className="text-input" type="number" min={0} value={gb} onChange={(event) => setGb(Number(event.target.value))} /></Field>
      {mode === "inter-region" ? <Field label="Destination">
        <select className="text-input" value={destination} onChange={event => setDestination(event.target.value)}>
          {REGIONS.filter(r => r.id !== "global" && r.id !== region).map(r => <option key={r.id}>{r.name}</option>)}
        </select>
      </Field> : null}
      <button className="btn primary" disabled={busy}>Add transfer</button>
    </form>
  );
}

function SqlForm({ region, busy, onAdd }: { region: string; busy: boolean; onAdd: (drafts: WorkDraft[]) => void }) {
  const [cores, setCores] = useState("4 vCore");
  return (
    <form className="stack" onSubmit={(event) => { event.preventDefault(); onAdd([{ kind: "meter", role: `SQL ${cores}`, region, serviceName: "SQL Database", productIncludes: "General Purpose - Compute Gen5", skuEquals: cores, includeBaseCompute: / zone redundancy$/i.test(cores.trim()), serviceFamily: "Databases", hoursPerMonth: 730, quantity: 1, group: "Data" }]); }}>
      <Field label="SKU" hint="Use 2 vCore, 4 vCore or 4 vCore Zone Redundancy. Add SQL licensing, storage and backup meters separately."><input className="text-input" value={cores} onChange={(event) => setCores(event.target.value)} /></Field>
      <button className="btn primary" disabled={busy}>Add SQL</button>
    </form>
  );
}

function MonitorForm({ region, busy, onAdd }: { region: string; busy: boolean; onAdd: (drafts: WorkDraft[]) => void }) {
  const [gb, setGb] = useState(50);
  return (
    <form className="stack" onSubmit={(event) => { event.preventDefault(); onAdd([{ kind: "meter", role: "Log Analytics ingestion", region, serviceName: "Log Analytics", meterName: "Analytics Logs Data Ingestion", serviceFamily: "Management and Governance", usage: gb, quantity: 1, hoursPerMonth: 730, group: "Operations" }]); }}>
      <Field label="GB ingested" hint="The retail meter includes a free allowance. Meridian applies the published tiers."><input className="text-input" type="number" min={0} value={gb} onChange={(event) => setGb(Number(event.target.value))} /></Field>
      <button className="btn primary" disabled={busy}>Add ingestion</button>
    </form>
  );
}

function MeterForm({ region, currency, busy, onAdd }: { region: string; currency: string; busy: boolean; onAdd: (drafts: WorkDraft[]) => void }) {
  const [service, setService] = useState("");
  const [query, setQuery] = useState("");
  const [chosenRegion, setChosenRegion] = useState(region);
  const [items, setItems] = useState<CatalogRow[]>([]);
  const [error, setError] = useState("");
  async function search() {
    setError("");
    const params = new URLSearchParams({ currency, region: chosenRegion, q: query, service });
    const response = await fetch(`/api/prices/search?${params.toString()}`);
    const data = (await response.json()) as { items?: CatalogRow[]; error?: string };
    if (!response.ok) setError(data.error || "Search failed");
    setItems(data.items ?? []);
  }
  return (
    <div className="stack">
      <Field label="Service name"><input className="text-input" placeholder="Azure Database for PostgreSQL" value={service} onChange={(event) => setService(event.target.value)} /></Field>
      <Field label="Meter, product, or SKU"><input className="text-input" value={query} onChange={(event) => setQuery(event.target.value)} /></Field>
      <Field label="Region">
        <select className="text-input" value={chosenRegion} onChange={(event) => { setChosenRegion(event.target.value); setItems([]); }}>
          {REGIONS.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </Field>
      <button className="btn quiet" type="button" onClick={() => void search()}>Search live prices</button>
      {error ? <p className="warn">{error}</p> : null}
      <div className="service-list">
        {items.slice(0, 12).map((item) => (
          <button type="button" key={[item.serviceName, item.productName, item.armSkuName, item.skuName, item.meterName, item.unitOfMeasure].join("|")} disabled={busy} onClick={() => onAdd([{
            kind: "meter",
            role: [item.productName, item.skuName, meterLabel(item.skuName, item.meterName)].filter((part, index, parts) => part && parts.indexOf(part) === index).join(" · "),
            region: item.armRegionName || chosenRegion,
            serviceName: item.serviceName,
            productName: item.productName,
            meterName: item.meterName,
            skuEquals: item.skuName,
            usage: 1,
            quantity: 1,
            hoursPerMonth: 730,
          }])}>
            {meterLabel(item.skuName, item.meterName)}
            <small>{item.productName} · {item.skuName} · {item.currencyCode} {item.retailPrice} / {item.unitOfMeasure}{item.tiers ? " · tiered" : ""}</small>
          </button>
        ))}
      </div>
    </div>
  );
}
