"use client";

import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { regionLabel } from "@/lib/azure/regions";
import { fabricAccess, PLANS, validFabricInput, type FabricInput } from "@/lib/fabric/engine";
import { fabricRegionReview } from "@/lib/fabric/regions";
import { useDisplayFormat } from "@/lib/display-client";
import { chargeLabel } from "@/lib/architecture/charge-label";
import { FlowArrow, useFlowMotion } from "./flow-motion";
import styles from "./fabric-diagram.module.css";

type FabricDiagramProps = {
  input?: FabricInput;
  before?: FabricInput;
  scenario?: string;
  currency?: string;
  sku: string;
  region: string;
  monthly: number | null;
  /** Capacity subtotal includes any separately metered Spark autoscale. */
  capacity: number | null;
  spark?: number | null;
  storage: number | null;
  licenses: number | null;
  unpricedSeats?: number;
  dr: number | null;
  extra: number | null;
};

const icons = {
  sources: <g>
    <ellipse cx="-6" cy="-11" rx="10" ry="4" />
    <path d="M-16-11V9c0 4 8 5 13 4M4-11v5M-16-4c0 3 7 5 12 4M-16 3c0 3 7 5 12 4" />
    <path d="M2-3h6l3 4h6v13H2zM2 5h15" />
  </g>,
  factory: <path d="M-17 14V-6l11 6v-7L5-1l2-14h7l3 29zM-10 6v2m7-2v2m7-2v2m6-2v2" />,
  spark: <path d="M-6-15 3-7l12-4L9 1l6 10L2 8l-8 8 1-12-12-6 12-2zM-15 9l5-3m-2 8 3-3" />,
  capacity: <g>
    <rect x="-12" y="-12" width="24" height="24" rx="4" />
    <rect x="-5" y="-5" width="10" height="10" rx="1" />
    <path d="M-6-16v4m6-4v4m6-4v4M-6 12v4m6-4v4m6-4v4M-16-6h4m-4 6h4m-4 6h4M12-6h4m-4 6h4m-4 6h4" />
  </g>,
  lake: <path d="M-17-6 0-15 17-6 0 3zM-17 1l17 9 17-9M-17 8l17 9 17-9" />,
  warehouse: <path d="M-17 14V-6L0-16 17-6v20zM-10 14V-3h20v17M-10 3h20M-10 9h20" />,
  bi: <g fill="#ffda63" stroke="none">
    <rect x="-15" y="0" width="8" height="15" rx="1.6" />
    <rect x="-4" y="-8" width="8" height="23" rx="1.6" />
    <rect x="7" y="-16" width="8" height="31" rx="1.6" />
  </g>,
  model: <g>
    <rect x="-6" y="-15" width="12" height="10" rx="2" />
    <path d="M0-5v6M-11 6V1h22v5" />
    <rect x="-16" y="6" width="10" height="9" rx="2" />
    <rect x="6" y="6" width="10" height="9" rx="2" />
  </g>,
  governance: <path d="M0-16c5 4 10 6 15 6V0c0 7-8 14-15 17C-7 14-15 7-15 0v-10c5 0 10-2 15-6zM-6 0l4 4 9-10" />,
};

type NodeKey = keyof typeof icons;

// OneLake receives the original batch and the validated Spark output. Both
// visits share a storage budget. Governance and capacity are control paths.
const dataSteps: Partial<Record<NodeKey, string>> = {
  sources: "1 · Start", factory: "2", lake: "3 / 5", spark: "4", warehouse: "6", model: "7", bi: "8 · End",
};

export function PlatformArt({ icon }: { icon: NodeKey }) {
  return (
    <g strokeLinejoin="round">
      <path d="m-55 1 55-25L55 1v11L0 37l-55-25z" fill="#061733" stroke="currentColor" opacity=".8" />
      <path d="M-55 6 0 31 55 6" fill="none" stroke="currentColor" opacity=".7" />
      <path d="M-55 1 0-24 55 1 0 26Z" fill="#173354" stroke="currentColor" strokeWidth="1.6" />
      <path d="M-45 1 0-19 45 1 0 21Z" fill="currentColor" fillOpacity=".21" />
      <path d="M-29-32 0-47 29-32V1L0 16-29 1Z" fill="#0b254b" />
      <path d="M-29-32 0-47 29-32V1L0 16-29 1Z" fill="currentColor" fillOpacity=".35" stroke="currentColor" strokeOpacity=".6" />
      <path d="M-29-32 0-47 29-32 0-17Z" fill="currentColor" opacity=".5" />
      <path d="M0-17 29-32V1L0 16Z" fill="#071638" opacity=".36" />
      <g transform="translate(0 -14)" fill="none" stroke="white" strokeWidth="2.8" strokeLinecap="round">{icons[icon]}</g>
    </g>
  );
}

function Platform({ icon }: { icon: NodeKey }) {
  return (
    <svg className={styles.platform} viewBox="-60 -53 120 92" aria-hidden="true">
      <PlatformArt icon={icon} />
    </svg>
  );
}

// A single linked illustration on the home page. The medallion layers denote
// stages of data refinement, not separately billed Fabric capacities.
const previewNodes: [NodeKey, string, string, number, number][] = [
  ["factory", "Data Factory", "#72c4ff", 103, 85],
  ["spark", "Spark", "#ffa579", 103, 245],
  ["warehouse", "Warehouse", "#b0a2ff", 537, 85],
  ["bi", "Power BI", "#ffdb70", 537, 245],
];
const previewRoutes = [
  ["factory", "lake", "M147 103L230 138", "#72c4ff"],
  ["lake", "spark", "M225 188L162 217", "#ffa579"],
  ["spark", "lake", "M157 241L242 211", "#53f0cf"],
  ["lake", "warehouse", "M401 142L481 109", "#b0a2ff"],
  ["warehouse", "bi", "M578 104L614 120V210L589 221", "#ffdb70"],
] as const;

export function FabricPreview() {
  const [playing] = useFlowMotion();
  return (
    <div className={styles.preview} aria-hidden="true">
      <svg viewBox="0 0 640 360" focusable="false" textAnchor="middle" fill="#fff" fontWeight="600" fontSize="20">
        <g fill="none" stroke="#6cdeef" strokeLinejoin="round">
          <path d="M14 165 320 31 626 165 320 299Z" strokeOpacity=".15" />
          <path d="M319 15 631 154M9 176l312 139" strokeOpacity=".23" strokeDasharray="4 7" />
          <ellipse cx="320" cy="185" rx="134" ry="63" strokeOpacity=".4" strokeDasharray="4 6" />
        </g>
        {previewRoutes.map(([from, to, d, color], i) => (
          <g key={d} data-flow-from={from} data-flow-to={to}>
            <path d={d} fill="none" stroke={color} strokeOpacity=".13" strokeWidth="10" />
            <FlowArrow d={d} color={color} dotColor="white" index={i} playing={playing}
              radius={3.8} duration={2.6} strokeWidth={2} arrowSize={14} />
          </g>
        ))}
        {previewNodes.map(([icon, label, color, x, y]) => (
          <g key={icon} transform={`translate(${x} ${y})`} color={color}>
            <g transform="scale(1.12)" className={styles.glow}><PlatformArt icon={icon} /></g>
            <text y="66">{label}</text>
          </g>
        ))}
        <g transform="translate(320 184)" strokeLinejoin="round" className={styles.glow} color="#42e8ce">
          {["#ec9460", "#bbcde9", "#ffd069", "#52f2cd"].map((color, index) => (
            <g key={color} transform={`translate(0 ${-index * 20})`} fill="#082b46" stroke={color} strokeWidth="1.8">
              <path d="M-96 0 0 42 96 0v12L0 54l-96-42Z" />
              <path d="M-96 0 0 42v12l-96-42Z" fill={color} stroke="none" opacity=".46" />
              <path d="M-96 0 0-42 96 0 0 42Z" />
              <path d="M-85 0 0-37 85 0 0 37Z" fill={color} opacity=".36" />
            </g>
          ))}
          <g transform="translate(0 -61) scale(1.86 1.4)" strokeLinecap="round" fill="none" stroke="white" strokeWidth="2.8">{icons.lake}</g>
        </g>
        <text x="320" y="272" fill="#79ffe0" fontSize="24">OneLake</text>
      </svg>
    </div>
  );
}

// Align the connector ports and platforms, leaving room for a stage badge.
const platformCenter = .39;

// Route vertical links through the gutters between the labels. Pixel coordinates
// keep the packets circular even when a phone needs much taller rows.
function connectors(width: number, height: number) {
  const col = width / 3;
  const row = height / 3;
  const x = (column: number) => (column + .5) * col;
  const y = (level: number) => (level + platformCenter) * row;
  // Ports sit just outside the plinth. Keep the two Spark lanes distinct
  // so a read from OneLake cannot be mistaken for the write back.
  const port = Math.min(col * .34, Math.min(118, Math.max(63, width*.175)) / 2);
  function bend(start: number, level: number, end: number, step: number, lane: number, offset = 0, exit = offset) {
    const mid = col * lane;
    const from = y(level) + exit * row;
    const to = y(level + step) + offset * row;
    const begin = x(start) + Math.sign(mid - x(start)) * port;
    const finish = x(end) + Math.sign(mid - x(end)) * port;
    return `M${begin} ${from} C${mid} ${from} ${mid} ${from} ${mid} ${(from + to) / 2} S${mid} ${to} ${finish} ${to}`;
  }
  const flat = (column: number, level: number, step: number, offset = 0) =>
    `M${x(column) + port * step} ${y(level) + offset*row}H${x(column + step) - port * step}`;
  const links: [NodeKey, NodeKey, string, boolean?][] = [
    ["capacity", "factory", bend(0, 1, 1, -1, .91, .01, -.03), true],
    ["capacity", "model", bend(0, 1, 1, 1, .91, -.08, .03), true],
    ["governance", "warehouse", bend(2, 2, 2, -1, 2.94), true],
    ["governance", "model", flat(2, 2, -1, -.045), true],
    ["sources", "factory", flat(0, 0, 1, -.09)],
    ["factory", "lake", bend(1, 0, 1, 1, 1.08, 0, .11)],
    ["lake", "spark", bend(1, 1, 2, -1, 1.94, -.08, -.13)],
    ["spark", "lake", bend(2, 0, 1, 1, 2.06, -.04, .03)],
    ["lake", "warehouse", flat(1, 1, 1, .055)],
    ["warehouse", "model", bend(2, 1, 1, 1, 2, .06, .14)],
    ["model", "bi", flat(1, 2, -1)],
  ];
  return links;
}

const tiers = ["hot", "cool", "cold", "cache"] as const;
const tierNames = { hot: "Hot", cool: "Cool", cold: "Cold", cache: "KQL cache" };
const protectedVolume = (i: FabricInput) => i.hot + i.cool + i.cold;
type Metric = { current: string; previous?: string; detail: string };

function workloadMetrics(input: FabricInput, before: FabricInput | undefined, locale: string, money: (value: number) => string) {
  const n = (v: number) => v.toLocaleString(locale);
  const metrics: Partial<Record<NodeKey, Metric>> = {};
  function record(node: NodeKey, summary: (i: FabricInput) => string, detail: (i: FabricInput) => string) {
    const current = summary(input);
    const after = detail(input);
    const prior = before && detail(before);
    const changed = !!prior && prior !== after;
    metrics[node] = {
      current,
      previous: changed && before ? summary(before) : undefined,
      detail: changed ? prior + " → " + after : after,
    };
  }
  record("capacity", i => before && before.cu !== input.cu ? "F" + i.cu : n(i.hours) + " h",
    i => "F" + i.cu + " · " + n(i.hours) + " h/month · " + PLANS[i.plan]);
  record("lake", i => n(protectedVolume(i) + i.cache) + " GB", i => [
    ...tiers.filter(t => i[t]).map(t => tierNames[t] + " " + n(i[t]) + " GB"),
    i.bcdr ? "Recovery on" : "Recovery off",
  ].join(" · "));
  record("bi", i => n(fabricAccess(i).seats) + " Pro", i =>
    n(i.authors) + " publishers · " + n(i.viewers) + " viewers · " + n(fabricAccess(i).seats) + " new Pro seats" +
    (before && before.pro !== input.pro ? " · " + money(i.pro) + " per seat" : ""));
  if (before && before.extra !== input.extra) {
    record("sources", i => i.extra ? "Budgeted" : "Excluded", i => "External services · " + money(i.extra));
  }
  if (input.spark || before?.spark) {
    record("spark", i => n(i.spark) + " CU-h", i => n(i.spark) + " autoscale CU-hours");
  }
  return metrics;
}

export function FabricDiagram({ sku, region, monthly, capacity, spark, storage, licenses, unpricedSeats = 0, dr, extra,
  input, before, scenario, currency = "USD" }: FabricDiagramProps) {
  const { money: formatMoney, settings } = useDisplayFormat();
  const money = (value: number | null, empty?: string) => value === null ? formatMoney(null, currency) : chargeLabel(value, currency, formatMoney, empty);
  const current = validFabricInput(input) ? input : undefined;
  const baseline = validFabricInput(before) ? before : undefined;
  const metrics: Partial<Record<NodeKey, Metric>> = current ? workloadMetrics(current, baseline, settings.locale, value => formatMoney(value, currency)) : {};
  const changes = (Object.keys(metrics) as NodeKey[]).filter(key => metrics[key]?.previous !== undefined);
  const recovery = current?.bcdr && protectedVolume(current) > 0 ? fabricRegionReview(current.region) : undefined;
  const destination = recovery?.pairedWorkloads && recovery.pair ? regionLabel(recovery.pair) : undefined;
  const [playing, toggle] = useFlowMotion();
  const [selected, select] = useState<NodeKey | null>(null);
  const panelId = useId();
  const board = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 660, height: 480 });
  useEffect(() => {
    const observer = new ResizeObserver(([{ contentRect: { width, height } }]) => {
      if (width && height) setSize({ width, height });
    });
    observer.observe(board.current!);
    return () => observer.disconnect();
  }, []);

  const pool = capacity == null ? null : capacity - (spark ?? 0);
  const lake = storage == null || dr == null ? null : storage + dr;
  const nodes: Record<NodeKey, { label: string; color: string; cost: string; role: string; billing: string }> = {
    sources: {
      label: "Data sources", color: "#5cdef5", cost: extra === 0 ? "Excluded" : money(extra),
      role: "Read only the required SQL tables and ADLS paths. For private sources, plan a gateway and verify connectivity before the first load.",
      billing: "The external services budget covers your estimate for sources, gateways and network traffic.",
    },
    factory: {
      label: "Data Factory", color: "#7bc2ff", cost: "Shared CUs",
      role: "Schedule incremental copies into the bronze layer. Track the last successful watermark and retry failed batches without duplicating records.",
      billing: "Fabric pipeline activity consumes the shared capacity. Source charges and network traffic can cost extra.",
    },
    spark: {
      label: "Spark", color: "#ffad80", cost: spark === null ? money(null) : spark ? money(spark) : "Shared CUs",
      role: "Read bronze data, validate the schema and remove duplicates. Write clean silver Delta tables back to OneLake for the warehouse load.",
      billing: spark
        ? "This amount only covers Spark autoscale CU-hours. Jobs on the shared pool use the capacity budget."
        : "Spark jobs draw from shared capacity. Any additional autoscale CU-hours are metered separately.",
    },
    capacity: {
      label: sku + " capacity", color: "#b5a7ff", cost: money(pool, "Paused"),
      role: "Assign workspaces to the capacity and review concurrent pipeline, notebook, SQL and report activity in the Capacity Metrics app.",
      billing: "The estimate counts the pool of capacity units (CUs) once. Each shared workload draws from that pool.",
    },
    lake: {
      label: "OneLake", color: "#58e5cd", cost: money(lake, "No storage"),
      role: "Store raw files in bronze, validated Delta tables in silver and business-ready tables in gold. Restrict access to the raw layer.",
      billing: `Base storage · ${money(storage, "Not added")}. DR increment · ${money(dr, "No added cost")}. Replication alone does not recover a workspace or its pipelines.`,
    },
    warehouse: {
      label: "Warehouse", color: "#8db6ff", cost: "Shared CUs",
      role: "Load gold fact and dimension tables from silver. Reconcile order totals before refreshing the model and limit direct SQL access to approved roles.",
      billing: "SQL processing draws from Fabric capacity. Include any persisted warehouse tables in the OneLake volume.",
    },
    bi: {
      label: "Power BI", color: "#ffdb70", cost: unpricedSeats ? "Needs price" : money(licenses, "No seat cost"),
      role: "Publish reports to a Power BI app, restrict each audience and test row-level access with a viewer account.",
      billing: unpricedSeats ? "The subtotal excludes new Power BI licenses. Enter a Pro seat price or review your existing coverage."
        : "This amount covers the modeled user licenses. Report queries draw on the same Fabric capacity.",
    },
    model: {
      label: "Direct Lake", color: "#54d9ef", cost: "Shared CUs",
      role: "Build a semantic model over gold Delta tables. Define measures and relationships, then test row-level security for each audience.",
      billing: "The model shares capacity. Validate peak memory and query latency before committing to a size.",
    },
    governance: {
      label: "Governance", color: "#c4adff", cost: "Separate",
      role: "Use Microsoft Entra groups for workspace roles. Review item access and use Microsoft Purview to trace lineage and classify sensitive data.",
      billing: "Check your identity and governance entitlements. Add any incremental costs to the external services budget.",
    },
  };
  const active = selected && nodes[selected];
  const changedLabel = changes.length + (changes.length === 1 ? " component changed" : " components changed");

  return (
    <figure className={styles.figure} data-scenario={scenario}>
      <figcaption>
        <div><strong>Microsoft Fabric</strong><span>{scenario && scenario + " · "}{sku} · {region} · {currency + "/month"}</span>
          {!!unpricedSeats && <span>Subtotal excludes {unpricedSeats} unpriced Pro {unpricedSeats === 1 ? "seat" : "seats"}</span>}</div>
        <strong className={styles.total} aria-label={monthly == null ? "Total unavailable" : (unpricedSeats ? "Subtotal excluding Pro licenses, " : "") + money(monthly) + " per month"}>{money(monthly)}</strong>
      </figcaption>
      <div role="status" data-fabric-changes="" aria-atomic="true" className={styles.changes}>
        {changes.length > 0 && <>
          <strong>{changedLabel}</strong>
          <span>{baseline?.bcdr && !current?.bcdr ? "OneLake recovery removed." : "Select a highlighted service to compare."}</span>
          <span className={styles.accessible}>{changes.map(key => nodes[key].label + " · " + metrics[key]?.detail).join(". ")}</span>
        </>}
      </div>
      <div ref={board} className={styles.board} style={{ "--platform-center": platformCenter * 100 + "%" } as CSSProperties}
        role="group" aria-label="Data sources, ingestion, OneLake, transformation, warehouse, semantic model and reporting. Select a component for its design and cost.">
        <svg className={styles.routes} data-paused={!playing} viewBox={`0 0 ${size.width} ${size.height}`} preserveAspectRatio="none" aria-hidden="true">
          {connectors(size.width, size.height).map(([from, to, d, control], i) => {
            const color = control ? "#c4adff" : nodes[to].color;
            return (
              <g key={from + to} data-flow-from={from} data-flow-to={to} opacity={!selected || selected === from || selected === to ? 1 : .25}>
                <FlowArrow d={d} color={color} strokeWidth={control ? 1.5 : 1.8} arrowSize={size.width < 430 ? 7 : 9}
                  strokeDasharray={control ? "5 5" : undefined} showDot={!control} dotColor="#fff"
                  index={i} radius={size.width < 430 ? 2.5 : 3.6} duration={to === "spark" ? 2.9 : 2.4} playing={playing} />
              </g>
            );
          })}
        </svg>
        {(Object.keys(nodes) as NodeKey[]).map(key => {
          const node = nodes[key];
          const metric = metrics[key];
          const changed = metric?.previous !== undefined;
          return (
            <button type="button" key={key} className={styles.node} style={{ "--tint": node.color } as CSSProperties}
              aria-pressed={selected === key} aria-controls={panelId} data-node={key} data-changed={changed || undefined}
              aria-label={(dataSteps[key] ? dataSteps[key] + " · " : "") + node.label + ", " + (node.cost === "—" ? "cost unavailable" : node.cost) +
                (metric ? (changed ? ". Changed. " : ". ") + metric.detail : "")}
              onClick={() => select(key === selected ? null : key)} onKeyDown={e => { if (e.key === "Escape") select(null); }}>
              <Platform icon={key} />
              {dataSteps[key] && <span className={styles.step} data-stage={key}>{dataSteps[key]}</span>}
              <span className={styles.label}>{node.label}<b>{node.cost}</b>
                {metric && <span className={styles.metric}>
                  {changed && metric.previous !== metric.current && <>{metric.previous} → </>}{metric.current}
                </span>}
              </span>
            </button>
          );
        })}
      </div>
      {current && <div className={styles.storage}>
        <div className={styles.tiers} aria-label="OneLake storage tiers" role="group">
          <strong>OneLake</strong>
          {tiers.map(tier => current[tier] > 0 && <span key={tier} data-tier={tier}
            data-changed={baseline && baseline[tier] !== current[tier] ? true : undefined}>
            {tierNames[tier]} <b>{current[tier].toLocaleString(settings.locale)} GB</b>
          </span>)}
          {!protectedVolume(current) && !current.cache && <span>No storage configured</span>}
        </div>
        {recovery && <a href="#fabric-recovery" className={styles.replica} data-node="recovery"
          data-changed={baseline && (!baseline.bcdr || protectedVolume(baseline) !== protectedVolume(current)) ? true : undefined}>
          <span>OneLake recovery</span>
          {destination ? <>
            <svg width="40" height="16" viewBox="0 0 40 16" aria-hidden="true" data-paused={!playing} data-flow-from="lake" data-flow-to="recovery">
              <FlowArrow d="M2 8 H38" color="#58e5cd" index={12} playing={playing} radius={2.4} duration={2.4}/>
            </svg>
            <strong>{destination}</strong>
          </> : <strong>Check regional support</strong>}
          <span>{protectedVolume(current).toLocaleString(settings.locale)} GB · {destination ? "Verify pairing" : "Cost comparison only"} ↓</span>
        </a>}
      </div>}
      <div className={styles.bar}>
        <div className={styles.legend}>
          <span>Data flow</span><span>Access &amp; capacity</span>
        </div>
        <button type="button" onClick={toggle} aria-label={playing ? "Pause flow" : "Play flow"}>
          <svg aria-hidden="true" viewBox="0 0 12 12" width="12" height="12" fill="currentColor">
            <path d={playing ? "M2 1h3v10H2zM7 1h3v10H7z" : "M2 1l9 5-9 5z"} />
          </svg>
          {playing ? "Pause" : "Play"}
        </button>
      </div>
      <div className={styles.inspector} aria-live="polite" aria-atomic="true" id={panelId}>
        {active ? <>
          <strong style={{ color: active.color }}>{active.label} · {active.cost}</strong>
          {selected && metrics[selected] && <p className={styles.detail}>{metrics[selected].detail}</p>}
          <p>{active.role}</p>
          <p>{active.billing}</p>
        </> : <>Follow steps 1–8. OneLake receives raw data at 3 and cleaned data at 5. Select a service for its role and cost.</>}
      </div>
    </figure>
  );
}
