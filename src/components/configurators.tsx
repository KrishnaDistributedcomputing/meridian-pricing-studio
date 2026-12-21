"use client";

import { meterLabel } from "@/lib/catalog-labels";
import type { CatalogRow } from "@/lib/azure/catalog-rows";
import { useState } from "react";
import { diskSizes, performanceLimits, DISK_SERIES_LABEL, type DiskSeries } from "@/lib/disks";
import { REGIONS } from "@/lib/azure/regions";
import { VmSkuSelect } from "./vm-sku-select";
import type { WorkDraft } from "@/lib/azure/resolve";
import { CostField, CostHelpToggle, type CostPreset } from "./cost-field";
import { aksPoolDraft, billing as billingHelp, cassandraSizes, commitment, counts, diskChoices, recovery, redisSizes, schedules, sqlSizes, volumes } from "./editor/field-guide";

function Amount({ label, value, set, min = 0, max, step = 1, presets, help, example }: {
  label: string; value: number; set: (next: number) => void; min?: number; max?: number; step?: number | "any";
  presets: readonly CostPreset[]; help: string; example: string;
}) {
  return <CostField label={label} help={help} example={example} presets={presets} onPick={raw => set(Number(raw))}>
    <input className="text-input" type="number" min={min} max={max} step={step} required
      value={Number.isFinite(value) ? value : ""} onChange={event => set(event.target.valueAsNumber)} />
  </CostField>;
}

const vmDisks = diskChoices(["premium", "standard-ssd", "standard-hdd"]);
const aksDisks = diskChoices(["premium", "standard-ssd"]);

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
    <aside className="card flat pad" data-cost-section="">
      <div className="panel-title">
        <h2>{kind ? SERVICES.find(([id]) => id === kind)?.[1] : "Choose a service"}</h2>
        {kind ? <button type="button" className="btn quiet" onClick={() => setKind(null)}>Back</button> : null}
      </div>
      {kind && <CostHelpToggle />}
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
      <CostField label="Workload role" help="Name the job these virtual machines do." example="Use ‘Application servers’ for the web tier."><input className="text-input" value={role} onChange={(event) => setRole(event.target.value)} /></CostField>
      <CostField label="VM size" help="Filter by processor, memory or family. Check availability in your region." example="Search D4s to find D4s v5 with 4 vCPUs and 16 GiB of memory.">
        <VmSkuSelect value={sku} onChange={setSku} />
      </CostField>
      <CostField label="Operating system" help="Choose which licences Azure should include. Confirm eligibility before applying Hybrid Benefit." example="For a Windows VM without existing licence rights, choose Windows license included.">
        <select className="text-input" value={os} onChange={(event) => setOs(event.target.value)}>
          <option value="linux">Linux</option>
          <option value="windows">Windows license included</option>
          <option value="windows-ahb">Windows Hybrid Benefit</option>
          <option value="sql">SQL Server and Windows Hybrid Benefit</option>
        </select>
      </CostField>
      <CostField label="Commitment" {...commitment}>
        <select className="text-input" value={model} onChange={(event) => setModel(event.target.value)}>
          <option value="payg">Pay as you go</option>
          <option value="ri-1">1 year reserved</option>
          <option value="ri-3">3 year reserved</option>
          <option value="sp-1">1 year savings plan</option>
          <option value="sp-3">3 year savings plan</option>
          <option value="spot">Spot</option>
          <option value="low">Low priority</option>
        </select>
      </CostField>
      {model.startsWith("ri-") ? (
        <CostField label="Reservation billing" {...billingHelp}>
          <select className="text-input" value={billing} onChange={event => setBilling(event.target.value)}>
            <option value="monthly">Monthly</option>
            <option value="upfront">All upfront</option>
          </select>
        </CostField>
      ) : null}
      <div className="stat-grid">
        <Amount label="Quantity" value={quantity} set={setQuantity} max={100000} presets={counts}
          help="Count identical VMs." example="A primary and a standby VM total 2." />
        <Amount label="Hours / month" value={hours} set={setHours} max={744} step="any" presets={schedules}
          help="Runtime of one VM. A reservation still covers the full term." example="8 hours × 22 days = 176 hours." />
      </div>
      <div className="stat-grid">
        <CostField label="Bundled disks" help="Disk type and size for this line." example="P20 is a 512 GiB Premium SSD."
          presets={vmDisks} onPick={setDiskSize}>
          <input className="text-input" required={diskCount > 0} value={diskSize} onChange={event => setDiskSize(event.target.value.toUpperCase())} />
        </CostField>
        <Amount label="Disk count" value={diskCount} set={setDiskCount} presets={counts}
          help="Total disks across all VMs. Choose 0 to omit them." example="Two VMs with two disks each need 4." />
      </div>
      <Amount label="Outbound GB / month" value={egress} set={setEgress} presets={volumes}
        help="Total internet traffic sent by this group each month." example="Two VMs sending 50 GB each total 100 GB." />
      <CostField label="Site Recovery" {...recovery}>
        <select className="text-input" value={recoveryRegion} onChange={(event) => setRecoveryRegion(event.target.value)}>
          <option value="">Off</option>
          {REGIONS.filter((item) => item.id !== region && item.id !== "global").map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </CostField>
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
    <form className="stack" onSubmit={(event) => { event.preventDefault(); onAdd([aksPoolDraft({ role, region, sku, nodes, tier, fee, disk })]); }}>
      <CostField label="Pool role" help="Name the workloads placed on this set of workers." example="Use ‘Checkout workers’ to identify nodes serving the checkout app."><input className="text-input" value={role} onChange={(event) => setRole(event.target.value)} /></CostField>
      <CostField label="Node SKU" help="Select the VM size for each Linux worker. Check regional availability." example="Standard_D4s_v5 gives each worker 4 vCPUs."
        presets={["Standard_D2s_v5", "Standard_D4s_v5", "Standard_D8s_v5", "Standard_D16s_v5", "Standard_E4s_v5", "Standard_E8s_v5"]} onPick={setSku}>
        <input className="text-input" required value={sku} onChange={event => setSku(event.target.value)} />
      </CostField>
      <Amount label="Nodes" min={1} max={100000} value={nodes} set={setNodes} presets={counts}
        help="Worker VMs in this pool. Each gets one OS disk." example="Three workers use three OS disks." />
      <CostField label="Cluster tier" help="Select control plane pricing. Automatic also charges for managed vCPUs in each pool." example="Choose Premium when your deployment requires long-term support.">
        <select className="text-input" value={tier} onChange={(event) => setTier(event.target.value)}>
          <option value="free">Free</option>
          <option value="standard">Standard</option>
          <option value="premium">Premium · long-term support</option>
          <option value="automatic">Automatic</option>
        </select>
      </CostField>
      {tier !== "free" && <CostField label="Include cluster charge" help="Charge the control plane once per cluster." example="For two pools sharing one cluster, check only the first.">
        <input type="checkbox" checked={fee} onChange={event => setFee(event.target.checked)} />
      </CostField>}
      <CostField label="OS disk size" help="A locally redundant disk for each worker." example="E10 provides 128 GiB of Standard SSD storage per node." presets={aksDisks} onPick={setDisk}>
        <input className="text-input" required value={disk} onChange={event => setDisk(event.target.value.toUpperCase())} />
      </CostField>
      <p className="muted small">This pool starts at 730 hours per month with a three-year reservation billed monthly. Edit the added line to change the commitment or runtime.</p>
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
      <CostField label="Series" help="Choose how disk capacity and performance are billed." example="Premium SSD has fixed sizes. Premium SSD v2 lets you specify performance.">
        <select className="text-input" value={series} onChange={(event) => chooseSeries(event.target.value as DiskSeries)}>
          {Object.entries(DISK_SERIES_LABEL).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </CostField>
      {sizes.length ? (
        <CostField label="Size" help="Choose a capacity tier for each disk." example="For 500 GiB, choose a 512 GiB disk.">
          <select className="text-input" value={size} onChange={(event) => setSize(event.target.value)}>
            {sizes.map((item) => <option key={item.sku} value={item.sku}>{item.sku} · {item.gib.toLocaleString("en-US")} GiB</option>)}
          </select>
        </CostField>
      ) : (
        <>
          <CostField label="Capacity per disk (GiB)" help="Provisioned storage on each disk. Capacity affects available performance."
            example="Two 512 GiB disks provide 1,024 GiB before formatting." presets={[limits.minGiB, 32, 64, 128, 256, 512, 1024, 2048, 4096, 8192, limits.maxGiB]} onPick={setSize}>
            <input className="text-input" type="number" required min={limits.minGiB} max={limits.maxGiB} value={size} onChange={event => setSize(event.target.value)} />
          </CostField>
          <Amount label="IOPS per disk" min={limits.minIops} max={limits.maxIops} value={iops} set={setIops}
            presets={[limits.minIops, 1000, 3000, 5000, 10000, 20000, 40000, limits.maxIops]}
            help="Operations per second required by one disk. Check the capacity limit." example="2,000 reads and 1,000 writes each second need 3,000 IOPS." />
          <Amount label="Throughput per disk (MB/s)" min={limits.minMbps} max={limits.maxMbps} value={mbps} set={setMbps}
            presets={[limits.minMbps, 50, 125, 250, 500, 1000, 2000, limits.maxMbps]}
            help="Data transferred per second on one disk. The IOPS setting limits this rate." example="Reading 1,000 MB in 8 seconds requires 125 MB/s." />
        </>
      )}
      {provisioned || series === "standard-hdd" ? <p>Locally redundant storage (LRS)</p> :
        <CostField label="Redundancy" help="LRS keeps local copies. ZRS spreads them across availability zones." example="For a disk that needs zone redundancy, check ZRS availability.">
          <select className="text-input" value={redundancy} onChange={event => setRedundancy(event.target.value)}>
            <option>LRS</option><option>ZRS</option>
          </select>
        </CostField>}
      <Amount label="Count" min={1} max={100000} value={count} set={setCount} presets={counts}
        help="Number of matching disks to provision." example="Two data disks on each of three hosts total 6." />
      {metered && <Amount label="Operations / month" value={operations} set={setOperations} presets={[0, 10000, 100000, 1000000, 10000000, 100000000]}
        help="Transactions across all disks, spread evenly over 730 hours." example="Four disks with 25,000 transactions each total 100,000." />}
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
      <CostField label="Tier" help="Choose a cache family by the limiting resource. A tier change also selects an initial size."
        example="Choose Memory Optimized for a larger in-memory dataset.">
        <select className="text-input" value={tier} onChange={event => {
          const next = event.target.value;
          setTier(next);
          setSku(redisSizes[next].find(item => item.slice(1) === sku.slice(1)) ?? redisSizes[next][0]);
        }}>
          {Object.keys(redisSizes).map(item => <option key={item}>{item}</option>)}
        </select>
      </CostField>
      <CostField key={tier} label="SKU" help="Select a size in this family. The regional meter determines whether a price is available."
        example={`Compare ${redisSizes[tier][1]} and ${redisSizes[tier][2]} in separate estimates.`} presets={redisSizes[tier]} onPick={setSku}>
        <input className="text-input" required value={sku} onChange={event => setSku(event.target.value.toUpperCase())} />
      </CostField>
      <CostField label="High availability" help="Uses a dedicated high availability price if available. Otherwise the estimate counts a primary and a replica."
        example="For one replicated cache, enable this option and keep the instance count at 1.">
        <input type="checkbox" checked={ha} onChange={event => setHa(event.target.checked)} />
      </CostField>
      <CostField label="Commitment" help="Compare hourly usage with reserved capacity where offered." example="Try pay as you go for a short pilot.">
        <select className="text-input" value={model} onChange={(event) => setModel(event.target.value)}>
          <option value="payg">Pay as you go</option>
          <option value="ri-1">1 year reserved</option>
          <option value="ri-3">3 year reserved</option>
        </select>
      </CostField>
      <button className="btn primary" disabled={busy}>Add Redis</button>
    </form>
  );
}

function CassandraForm({ region, busy, onAdd }: { region: string; busy: boolean; onAdd: (drafts: WorkDraft[]) => void }) {
  const [sku, setSku] = useState("Standard_D32s_v4");
  const [nodes, setNodes] = useState(3);
  return (
    <form className="stack" onSubmit={(event) => { event.preventDefault(); onAdd([{ kind: "cassandra", role: "Cassandra cluster", region, sku, quantity: nodes, hoursPerMonth: 730, disksPerNode: 2, diskGb: 1024, group: "Data" }]); }}>
      <CostField label="Node SKU" help="The VM size for every database node. Check availability for your region."
        example="Compare D32s v4 with E32s v4 for different memory needs." presets={cassandraSizes} onPick={setSku}>
        <input className="text-input" required value={sku} onChange={event => setSku(event.target.value)} />
      </CostField>
      <Amount label="Nodes" min={1} max={100000} value={nodes} set={setNodes} presets={[3, 6, 9, 12, 15, 18, 24, 30]}
        help="Total database nodes in this cluster." example="Three nodes with two data disks each use six disks." />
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
      <CostField label="Access tier" help="Select how often you expect to read the data. Add retrieval and operation charges separately." example="Use Hot for daily reads or compare Cool for backups."><select className="text-input" value={access} onChange={(event) => setAccess(event.target.value)}>{["Hot", "Cool", "Cold", "Archive"].map((item) => <option key={item}>{item}</option>)}</select></CostField>
      <CostField label="Redundancy" help="Choose local, zone or geographic replication. RA-GRS also offers secondary reads." example="Compare LRS and GRS to budget for a second region."><select className="text-input" value={redundancy} onChange={(event) => setRedundancy(event.target.value)}>{["LRS", "ZRS", "GRS", "RA-GRS"].map((item) => <option key={item}>{item}</option>)}</select></CostField>
      <Amount label="Capacity GB" min={1} value={gb} set={setGb} presets={volumes}
        help="Average data stored over the month. The chosen redundancy rate includes replication."
        example="Two datasets averaging 500 GB each need 1,000 GB." />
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
      <CostField label="Path" help="Choose public internet egress or traffic between Azure regions." example="Use Inter-region when replicating data to another region.">
        <select className="text-input" value={mode} onChange={event => setMode(event.target.value)}>
          <option value="internet">Internet</option>
          <option value="inter-region">Inter-region</option>
        </select>
      </CostField>
      <Amount label="Gigabytes / month" value={gb} set={setGb} presets={volumes}
        help="Outbound data for this route. Count the opposite direction separately." example="50 GB a day × 30 days = 1,500 GB." />
      {mode === "inter-region" ? <CostField label="Destination" help="Select the receiving region. The route affects the price."
        example={`For a replica in ${region === "eastasia" ? "East US" : "East Asia"}, choose that location here.`}>
        <select className="text-input" value={destination} onChange={event => setDestination(event.target.value)}>
          {REGIONS.filter(r => r.id !== "global" && r.id !== region).map(r => <option key={r.id}>{r.name}</option>)}
        </select>
      </CostField> : null}
      <button className="btn primary" disabled={busy}>Add transfer</button>
    </form>
  );
}

function SqlForm({ region, busy, onAdd }: { region: string; busy: boolean; onAdd: (drafts: WorkDraft[]) => void }) {
  const [cores, setCores] = useState("4 vCore");
  return (
    <form className="stack" onSubmit={(event) => { event.preventDefault(); onAdd([{ kind: "meter", role: `SQL ${cores}`, region, serviceName: "SQL Database", productIncludes: "General Purpose - Compute Gen5", skuEquals: cores, includeBaseCompute: / zone redundancy$/i.test(cores.trim()), serviceFamily: "Databases", hoursPerMonth: 730, quantity: 1, group: "Data" }]); }}>
      <CostField label="SKU" help="General Purpose Gen5 compute for 730 hours. Add SQL licences, storage and backups separately."
        example="4 vCore Zone Redundancy includes both the 4 vCore base and its zone surcharge." presets={sqlSizes} onPick={setCores}>
        <input className="text-input" required value={cores} onChange={event => setCores(event.target.value)} />
      </CostField>
      <button className="btn primary" disabled={busy}>Add SQL</button>
    </form>
  );
}

function MonitorForm({ region, busy, onAdd }: { region: string; busy: boolean; onAdd: (drafts: WorkDraft[]) => void }) {
  const [gb, setGb] = useState(50);
  return (
    <form className="stack" onSubmit={(event) => { event.preventDefault(); onAdd([{ kind: "meter", role: "Log Analytics ingestion", region, serviceName: "Log Analytics", meterName: "Analytics Logs Data Ingestion", serviceFamily: "Management and Governance", usage: gb, quantity: 1, hoursPerMonth: 730, group: "Operations" }]); }}>
      <Amount label="GB ingested" value={gb} set={setGb} presets={volumes}
        help="Monthly log ingestion before published tier allowances." example="5 GB a day × 30 days = 150 GB." />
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
      <CostField label="Service name" help="Filter by the service name in the Azure price list." example="Choose Storage to search for Blob or managed disk meters."
        presets={["Storage", "SQL Database", "Virtual Machines", "Azure Database for PostgreSQL", "Log Analytics", "Azure Kubernetes Service", "Microsoft Fabric"]}
        onPick={value => { setService(value); setItems([]); }} alwaysInput>
        <input className="text-input" placeholder="Azure Database for PostgreSQL" value={service} onChange={event => { setService(event.target.value); setItems([]); }} />
      </CostField>
      <CostField label="Meter, product, or SKU" help="Use a search term to narrow the results. Check the billing unit before adding a meter."
        example="Search P20 for a Premium SSD disk rate.">
        <input className="text-input" value={query} onChange={event => { setQuery(event.target.value); setItems([]); }} />
      </CostField>
      <CostField label="Region" help="Use the billing location for this service." example="Choose Global for meters priced independently of a region.">
        <select className="text-input" value={chosenRegion} onChange={(event) => { setChosenRegion(event.target.value); setItems([]); }}>
          {REGIONS.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </CostField>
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
