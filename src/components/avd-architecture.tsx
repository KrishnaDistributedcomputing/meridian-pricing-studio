"use client";

import { useState } from "react";
import { useDisplayFormat } from "@/lib/display-client";
import { chargeLabel } from "@/lib/architecture/charge-label";
import { displayAmount, MONTH } from "@/lib/avd/model";
import { regionLabel, regionZones } from "@/lib/azure/regions";
import { checks, controls, references, zoneCheck, zoneImpact } from "@/lib/avd/architecture";
import { useAvdEstimate } from "./avd-costing";
import { AvdTopology } from "./avd-topology";
import s from "./avd-architecture.module.css";

function LogQueries() {
  const [index, select] = useState(0);
  const [status, setStatus] = useState("");
  const entry = checks[index];
  return <div className={s.queries}>
    <h4>Investigate in Log Analytics</h4>
    <p>Run these Kusto queries in the workspace receiving your diagnostic data. Meridian does not read your logs.</p>
    <div role="group" aria-label="Choose a sample log query" className={s.switches}>
      {checks.map((item, i) => <button type="button" key={item.label} aria-pressed={i === index}
        onClick={() => {select(i); setStatus("");}}>{item.label}</button>)}
    </div>
    <p>{entry.note}</p>
    <div className={s.code}>
      <div><b>{entry.table}</b><button type="button" onClick={async () => {
        try {await navigator.clipboard.writeText(entry.query); setStatus("Query copied.");}
        catch {setStatus("Select the query text below and copy it manually.");}
      }}>Copy KQL</button></div>
      {status && <span role="status">{status}</span>}
      <pre tabIndex={0} aria-label={entry.label + " KQL query"}><code>{entry.query}</code></pre>
    </div>
  </div>;
}

function Recovery() {
  const {estimate, config, rates, setSpares, source, region} = useAvdEstimate();
  const zoneCount = regionZones(region).zones.length;
  const name = region ? regionLabel(region) : "the selected region";
  const { money } = useDisplayFormat();
  return <section id="avd-recovery" className={s.block}>
    <h3>Availability and disaster recovery</h3>
    <p>Test the loss of the largest zone at peak demand. This simulation assumes an even spread of powered-on hosts across three zones. Verify SKU support, quota and placement in {name} before relying on it.</p>
    {zoneCount < 3 && <p className={s.zones}><b>Hypothetical exercise only.</b> The zone inventory does not confirm three availability zones in {name}. Validate an alternative fault-domain or regional recovery design before budgeting for this scenario.</p>}
    <div className={s.pools}>
      {(["internal","external"] as const).map(side => {
        const pool = estimate[side];
        const test = zoneCheck(pool);
        const enabled = pool.users > 0 && pool.peak > 0 && pool.business > 0;
        return <article key={side} data-risk={enabled && test.deficit > 0}>
          <h4>{side === "internal" ? "Internal" : "External"} host pool</h4>
          {!enabled ? <p>Set a user count, peak sessions and peak hours to model failover.</p> : <>
            <strong>{test.remainingSeats} seats for {pool.peak} peak sessions</strong>
            <p>{pool.hosts} hosts − {test.largestZone} unavailable = {test.surviving} surviving hosts × {pool.density} users per host.</p>
            <p>{test.deficit ? <><b>{test.deficit} seats short.</b> {zoneCount < 3 ? "This result assumes three zones. Recalculate for the available failure domains." : <>Add {test.additional} more peak spare {test.additional === 1 ? "host" : "hosts"} and rebalance across zones to cover this scenario.</>}</> : "Surviving compute capacity covers peak demand at this density."}</p>
            {test.deficit > 0 && rates && zoneCount >= 3 && <>
              <p>Adding these hosts would increase the monthly budget by <b>{money(displayAmount(zoneImpact(config, rates, side, pool).increase), "CAD")}</b> including disks and the infrastructure reserve.</p>
              <button type="button" className="btn quiet" onClick={() => setSpares(side, pool.spare + test.additional)}>Set {side} spares to {pool.spare + test.additional}</button>
            </>}
            <p>{pool.business === MONTH ? "Peak capacity runs all month." : pool.baseline === 0 ? "No off-hours hosts are running." : pool.baseline === 1 ? "The only off-hours host is a single point of failure." : pool.baseline + " hosts run off-hours. Verify they span failure domains."}</p>
          </>}
        </article>;
      })}
    </div>
    <p>{source} · Changes update this estimate only. <a href="#avd-pools">Adjust spare hosts</a> or <a href="#avd-budget">review the budget</a>.</p>
    <p>These figures cover compute only. Existing sessions on a failed host must reconnect. A healthy host still needs identity, profile storage, DNS and application access.</p>
    <ol className={s.drill}>
      <li><b>Protect the profile store.</b> This estimate uses locally redundant Azure Files. Evaluate zone redundancy separately. Test container restore and validate permissions with a nonproduction profile. Budget for the chosen storage tier and backup retention.</li>
      <li><b>Prepare a recovery region.</b> Check data residency and capacity. Replicate the approved image, prepare a second host pool, validate identity and DNS, and plan profile and application data recovery. Select a supported replication or restore method and price standby compute separately.</li>
      <li><b>Fail over safely.</b> Drain reachable hosts, prevent competing writes, recover the profile and application tiers, then release the secondary application group to a pilot cohort. Validate sign-in, file access, application transactions and logging before inviting all users.</li>
      <li><b>Prove recovery.</b> Set maximum downtime (RTO) and acceptable data loss (RPO) with the service owner. Time a restore and compare the last recovered write with the time of the outage. Reconcile changes before failback and retain test evidence.</li>
    </ol>
  </section>;
}

export function AvdArchitecture() {
  const { estimate, config, region, rates } = useAvdEstimate();
  const name = region ? regionLabel(region) : "Region required";
  const { money, settings } = useDisplayFormat();
  const cad = (n: number) => chargeLabel(displayAmount(n), "CAD", money, "Not added");
  const {sum} = estimate;
  const allowances = sum("services") + sum("extras");
  const costs = [
    ["network", "Network", sum("network"), sum("extraNetwork")],
    ["security", "Identity and security", sum("security") + sum("identity"), sum("extraSecurity")],
    ["audit", "Monitoring and audit", sum("logs"), sum("audit")],
    ["governance", "Governance", 0, sum("governance")],
    ["recovery", "Backup and recovery", sum("backup"), sum("recovery")],
  ] as const;
  return <section className={s.area} id="avd-architecture" aria-labelledby="avd-design-title">
    <header>
      <div className={s.eyebrow}>{name} · Reference design</div>
      <h2 id="avd-design-title">Azure Virtual Desktop architecture</h2>
      <p>Follow a user from sign-in to an application, then trace the profile, monitoring and recovery paths. This design separates employees and commercial customers. The figures below follow the host pools in your estimate.</p>
      <nav aria-label="AVD architecture sections">
        <a href="#avd-boundaries">Network map</a><a href="#avd-control-costs">Control costs</a>
        <a href="#avd-security">Security</a><a href="#avd-audit">Auditing</a>
        <a href="#avd-governance">Governance</a><a href="#avd-recovery">HA and DR</a>
      </nav>
    </header>
    <div id="avd-boundaries" className={s.map}><AvdTopology regionName={name} /></div>
    <section className={s.block} id="avd-control-costs">
      <h3>What the controls cost</h3>
      <p>Monthly CAD for {sum("hosts")} peak hosts, {sum("peak")} peak sessions and {sum("profiles").toLocaleString(settings.locale)} GiB of profile capacity. Select a row to adjust the shared amount.</p>
      <div className={s.costs}>
        <div><span>Control</span><span>Pool budgets</span><span>Shared extra</span></div>
        {costs.map(([id, title, base, extra]) =>
          <a key={id} href={"#avd-allowance-"+id}><span>{title} ↗</span><span>{cad(base)}</span><span>{cad(extra)}</span></a>)}
        <div><strong>Before reserve</strong><strong>{cad(sum("services"))}</strong><strong>{cad(sum("extras"))}</strong></div>
      </div>
      <p>{allowances ? <><strong>{cad(allowances * (1 + config.reserve/100))}</strong> including the {config.reserve}% reserve {rates ? <>is already in the <a href="#avd-budget">monthly budget</a></> : "is a manual allowance only. The full regional budget is unavailable"}.</> : "No control allowances are included."} Replace these editable allowances with actual plan costs, ingestion volumes, retention and replication charges.</p>
    </section>
    {controls.map(group => <section className={s.block} key={group.id} id={"avd-"+group.id}>
      <h3>{group.title}</h3>
      <p>{group.intro}</p>
      <div className={s.rows}>
        {group.rows.map(([label, plan, verify]) => <article key={label}>
          <h4>{label}</h4>
          <p>{plan}</p>
          <p><b>{group.id === "governance" ? "Review" : "Verification"}</b>{verify}</p>
        </article>)}
      </div>
      {group.id === "audit" && <LogQueries />}
    </section>)}
    <Recovery />
    <details className={s.sources}>
      <summary>Microsoft architecture and operations guidance</summary>
      <nav aria-label="AVD guidance">{references.map(([text, href])=><a key={href} href={href}>{text} ↗</a>)}</nav>
    </details>
  </section>;
}
