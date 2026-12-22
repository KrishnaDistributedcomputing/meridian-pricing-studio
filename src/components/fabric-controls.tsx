"use client";

import { useState, type ComponentProps } from "react";
import { regionLabel } from "@/lib/azure/regions";
import { useDisplayFormat } from "@/lib/display-client";
import { chargeLabel } from "@/lib/architecture/charge-label";
import { compareOneLake, drillResult, fabricQueries, pilotGoals } from "@/lib/fabric/continuity";
import { missingFabricRates, type calculateFabric, type FabricInput, type FabricRates } from "@/lib/fabric/engine";
import { fabricRegionReview } from "@/lib/fabric/regions";
import { CostField } from "./cost-field";
import { PlatformArt } from "./fabric-diagram";
import { FlowArrow, useFlowMotion } from "./flow-motion";
import { QuoteFormula } from "./quote-display";
import s from "./fabric-controls.module.css";

type Stop = [icon: ComponentProps<typeof PlatformArt>["icon"], boundary: string, title: string, task: string, proof: string];
const paths: { label: string; summary: string; stops: Stop[] }[] = [
  {
    label: "Security", summary: "Follow a territory manager’s report request, then check where the user’s identity gives way to the model’s connection identity.",
    stops: [
      ["governance","Tenant","Microsoft Entra","Require MFA through Conditional Access. Grant the sales group access to the app audience and keep consumers out of elevated workspace roles.","Check the sign-in policy result and confirm that removing group membership revokes access after propagation."],
      ["bi","Audience","Power BI app","Publish a curated report to the sales group. Limit resharing and exports to approved roles and restrict access to the underlying model.","Sign in as a viewer and attempt to share the report with an unassigned test identity. Confirm the recipient has no access."],
      ["model","Model","Territory rules","Apply row-level security to the semantic model. If consumers need workspace access, grant Viewer only. Admin, Member and Contributor roles bypass model row-level security.","Compare two territory totals against approved samples. Check exports for cross-territory rows and confirm an unmapped viewer sees no sales."],
      ["warehouse","Data","Gold tables","For this design, bind Direct Lake to a fixed connection identity and disable single sign-on on that connection. Limit reads to approved gold tables. Verify the model owner can refresh.","Confirm the report works while the viewer cannot read the underlying data directly through SQL or OneLake. Check the raw lakehouse separately."],
    ],
  },
  {
    label: "Auditing", summary: "Investigate a missing order from its source checkpoint through to the published report. Correlate evidence by time, batch and item.",
    stops: [
      ["sources","Source","Order manifest","Record the source version range, extraction time in UTC, expected row count and a batch identifier. Keep sensitive order content out of operational logs.","Check the last committed version against the first version in the next manifest."],
      ["factory","Ingestion","Pipeline run","Record the pipeline run ID beside the batch identifier in a restricted ledger. Collect job events in the monitoring Eventhouse where supported.","Open the failed run in Monitor hub. Check the activity timeline and compare row counts with the manifest and ledger."],
      ["spark","Validation","Delta write","Persist accepted and rejected counts, duplicates, target table version and commit time in the batch ledger.","Reconcile input rows with the outcome categories. Compare a retry against the original commit before advancing the watermark."],
      ["bi","Publication","Report access","Capture the refresh result and last reconciled batch. Search Microsoft Purview Audit for report views, exports and sharing around the incident.","Keep the activity timestamp, item, principal and action under restricted access. A report view alone cannot prove which rows a person saw."],
    ],
  },
  {
    label: "Governance", summary: "Trace who approves a change to the sales dataset, from its business definition through production release.",
    stops: [
      ["governance","Sales domain","Data owner","Assign the relevant workspaces to the sales domain for discovery. Record the steward, business definition, retention policy and acceptable use.","Confirm that workspace and item permissions are still reviewed independently of domain assignment."],
      ["lake","Lakehouse","Data steward","Classify sensitive columns and retain raw files only for the approved replay window. Restrict the quarantine area to remediation staff.","Test a rejected order, verify access to the rejected row and document its eventual deletion."],
      ["warehouse","Release","Data engineer","Promote versioned definitions from test. Review lineage to identify affected reports and require a separate production approval.","Attach schema checks, reconciliation totals, the change ID and a rollback rehearsal to the release record."],
      ["capacity","Operations","Capacity owner","Reconcile shared CU use and separately billed Spark with the Azure bill. Assign workspace owners to review high-cost items.","Use one allocation policy for shared capacity. Reconcile the allocated subtotal to one pool charge before adding storage and licenses."],
    ],
  },
  {
    label: "HA and DR", summary: "Rehearse a local gateway outage first. For a regional incident, assess OneLake availability and rebuild the application path before reopening writes.",
    stops: [
      ["sources","Local HA","Gateway cluster","Place two gateway hosts on separate infrastructure. Disable one during a controlled test and submit a new request through the cluster.","Record the outcome of the in-flight batch separately. Confirm the next request succeeds on the remaining host and compare row counts."],
      ["lake","Region pair","OneLake copy","Verify workspace replication status before the exercise. During an incident, pause ingestion and identify the newest consistent files or recover from an independent copy.","Compare the file inventory to the last reconciled manifest. Protect source change logs long enough to replay missing batches."],
      ["factory","Recovery","Rebuild and replay","Recreate workspace settings, connections, identities and pipeline definitions in the approved recovery environment when required. Keep only one active writer.","Replay the missing range and check that repeating a batch leaves order counts and totals unchanged."],
      ["bi","Failback","Validated report","Verify model connections, viewer restrictions, export settings and sales totals. Approve the return to service and reconcile outstanding changes before failback.","Record the last recovered transaction time and the first validated report refresh. Compare the results with the pilot recovery targets."],
    ],
  },
];

const colors = ["#76d7ff", "#74ead5", "#ffca82", "#d4baff"];
export function FabricControls({quote, region}: {quote?: ReturnType<typeof calculateFabric>; region?: string}) {
  const {money} = useDisplayFormat();
  const cost = (value:number) => chargeLabel(value,quote?.currency??"USD",money);
  const cache = quote?.lines.find(line=>line.key==="cache");
  const budget = [
    ["#fabric-access", "Review Power BI access", quote && `${quote.licenses ? "The quote includes "+cost(quote.licenses)+" per month for new Power BI seats at your entered price." : quote.seats ? "Enter a price to budget for new Power BI seats." : "No new Power BI seats are required under these assumptions."} Check Entra and protection entitlements separately.`],
    ["#fabric-external", "Review storage and external charges", quote && `${cache ? "The selected KQL cache costs "+cost(cache.monthly)+" per month." : "This quote excludes KQL cache."} Check measured storage and CU use. Allow separately for Purview licensing and audit exports.`],
    ["#budget", "Review shared capacity", quote && `${quote.pool ? "The shared pool costs "+cost(quote.pool)+" per month. Allocate it once across the workspaces." : "The shared pool is paused."} Add any incremental governance products to the external budget.`],
    ["#fabric-recovery", "Compare recovery costs", quote && `${quote.dr ? "The quote includes "+cost(quote.dr)+" per month in OneLake geo-replication charges." : "No OneLake geo-replication charge is included."} Allow separately for gateway hosts, recovery compute and restore exercises.`],
  ] as const;
  const [view, choose] = useState(0);
  const [step, pick] = useState(0);
  const [playing, toggle] = useFlowMotion();
  const path = paths[view];
  const [,boundary,title,task,proof] = path.stops[step];
  return <section id="fabric-operations" className={s.area}>
    <h2>Security, auditing and governance</h2>
    <p>Choose a path, then select a step to see who controls it and how to test it.</p>
    <figure className={s.figure}>
      <figcaption>
        <div role="group" aria-label="Fabric control paths" className={s.switches}>
          {paths.map((item,i)=><button type="button" key={item.label} aria-pressed={view===i} onClick={()=>{choose(i);pick(0);}}>{item.label}</button>)}
        </div>
        <button type="button" onClick={toggle}>{playing ? "Pause control flow" : "Play control flow"}</button>
      </figcaption>
      <p>{path.summary}</p>
      <ol className={s.flow}>
        {path.stops.map(([icon,group,name],i)=><li key={name}>
          {i>0 && <svg className={s.wire} viewBox="0 0 48 16" aria-hidden="true" data-flow-from={i-1} data-flow-to={i}>
            <FlowArrow d="M3 8H44" color="#9ad7ef" arrowSize={11} strokeWidth={1.6} dotColor="white"
              playing={playing} index={i} radius={2.6} duration={1.85}/>
          </svg>}
          <button type="button" data-fabric-stop={i} aria-controls="fabric-inspect" aria-pressed={step===i} onClick={()=>pick(i)}>
            <svg className={s.icon} viewBox="-60 -53 120 92" color={colors[i]} aria-hidden="true"><PlatformArt icon={icon} /></svg>
            <span><small style={{color:colors[i]}}>{i+1} · {i===0 ? "Start · " : i===path.stops.length-1 ? "End · " : ""}{group}</small>{name}</span>
          </button>
        </li>)}
      </ol>
      <div id="fabric-inspect" className={s.inspect} aria-live="polite">
        <div><strong>{boundary} · {title}</strong><p>{task}</p></div>
        <div><strong>Verification</strong><p>{proof}</p></div>
      </div>
    </figure>
    <p className={s.costContext} aria-live="polite">
      {budget[view][2] ?? "Load current prices to see this path’s budget."}{" "}
      <a href={budget[view][0]}>{budget[view][1]} →</a>
    </p>
    <p className={s.links}><a href="https://learn.microsoft.com/en-us/fabric/security/security-overview">Fabric security</a>
      <a href="https://learn.microsoft.com/en-us/fabric/fundamentals/direct-lake-security-integration">Direct Lake identity</a>
      <a href="https://learn.microsoft.com/en-us/fabric/security/service-admin-row-level-security">Model row-level security</a>
      <a href="#fabric-guide">Source access and deployment checklist</a></p>
    <Audit region={region} />
    <section id="fabric-governance">
      <h2>Governance and ownership</h2>
      <p>Use these review intervals as a starting point for the sales reporting team.</p>
      <dl className={s.owners}>
        <div><dt>Each release · Data owner</dt><dd>Approve the schema and territory mappings. Review sensitivity labels, upstream dependencies and the report audience. Store the approval with the deployed version.</dd></div>
        <div><dt>Weekly · Capacity team</dt><dd>Compare actual CU demand, throttling, autoscale hours and billed storage with this quote. Check refresh queues before adding capacity. Track the cost of monitoring and retention separately.</dd></div>
        <div><dt>Monthly · Security team</dt><dd>Review workspace roles, sharing links, service principals and gateway administrators. Remove stale assignments. Record the scope, expiry and approver of each exception.</dd></div>
        <div><dt>Quarterly · Continuity lead</dt><dd>Rehearse a gateway failure, a rejected batch and a region outage. Require evidence of reconciliation and access checks before accepting recovery.</dd></div>
      </dl>
      <p className={s.links}><a href="https://learn.microsoft.com/en-us/fabric/governance/domains">Fabric domains</a>
      <a href="https://learn.microsoft.com/en-us/fabric/enterprise/metrics-app-timepoint-page">Capacity Metrics</a></p>
    </section>
  </section>;
}

function Audit({region}: {region?: string}) {
  const [selected, select] = useState(0);
  const [feedback,setFeedback] = useState("");
  const entry = fabricQueries[selected];
  const fallback = region && fabricRegionReview(region).monitoring === "unavailable";
  return <section id="fabric-audit">
    <h2>Audit trail and job diagnostics</h2>
    <p>Use Microsoft Purview Audit to investigate sharing, exports and changes to access. Filter by UTC time, user and activity. Restrict audit readers, agree a retention period with compliance and test retrieval with a known sharing event.</p>
    {fallback && <p role="status"><strong>Check monitoring in {regionLabel(region)}.</strong> Microsoft does not list Fabric Observability here. Use Monitor hub run history and a restricted batch ledger. Send failure notifications through your existing alert channel.</p>}
    <p>These queries require workspace monitoring in an eligible workspace. Only new events are collected after you enable it. Run a test job and check <code>ItemJobEventLogs</code> in the monitoring Eventhouse before running the queries. Meridian has no access to your logs.</p>
    <div className={s.queries}>
      <div className={s.switches} role="group" aria-label="Fabric KQL examples">
        {fabricQueries.map((query,i)=><button type="button" key={query.label} aria-pressed={selected===i} onClick={()=>{select(i);setFeedback("");}}>{query.label}</button>)}
      </div>
      <p>{entry.use}</p>
      <pre tabIndex={0} aria-label={entry.label+" query"}><code>{entry.query}</code></pre>
      <button type="button" onClick={async()=>{
        try {await navigator.clipboard.writeText(entry.query);setFeedback("Copied.");}
        catch {setFeedback("Select and copy the query above.");}
      }}>Copy KQL</button> <span role="status">{feedback}</span>
    </div>
    <p className={s.links}><a href="https://learn.microsoft.com/en-us/fabric/admin/track-user-activities">Purview audit search</a>
      <a href="https://learn.microsoft.com/en-us/fabric/data-factory/monitor-pipeline-runs">Pipeline run history</a>
      <a href="https://learn.microsoft.com/en-us/fabric/admin/region-availability">Regional features</a>
      <a href="https://learn.microsoft.com/en-us/fabric/fundamentals/enable-workspace-monitoring">Monitoring setup and retention</a>
      <a href="https://learn.microsoft.com/en-us/fabric/fundamentals/item-job-event-logs">Job log schema</a></p>
  </section>;
}

type Props = {input: FabricInput; rates?: FabricRates; busy: boolean; apply: (value: boolean) => void};
export function FabricRecovery({input, rates, busy, apply}: Props) {
  const { money, settings } = useDisplayFormat();
  const { pair, pairedWorkloads } = fabricRegionReview(input.region);
  const amount = (cost:number) => chargeLabel(cost,input.currency??"USD",money);
  const n = (value:number) => value.toLocaleString(settings.locale);
  const unavailable = rates && missingFabricRates(rates,{...input,bcdr:true});
  const comparison = rates && !unavailable?.length && compareOneLake(input,rates);
  const [gap,setGap] = useState("");
  const [restore,setRestore] = useState("");
  const result = drillResult(gap,restore);
  const outcome = (delta:number) => delta>0 ? n(delta)+" min over target" : delta===0 ? "At target" : n(-delta)+" min inside target";
  return <section id="fabric-recovery" className={s.area}>
    <h2>High availability and disaster recovery</h2>
    <p>OneLake uses zone redundancy where supported and local redundancy elsewhere. Test the source, gateway and report path separately. For regional recovery, Fabric can replicate OneLake data asynchronously to a supported Azure region pair. Check tenant and workspace eligibility before budgeting for replication.</p>
    <h3>Compare OneLake protection · {regionLabel(input.region)}</h3>
    {input.region && <p role="status">
      {pairedWorkloads && pair
        ? <><strong>{regionLabel(input.region)} → {regionLabel(pair)}.</strong> Azure fixes the secondary region. Check data residency and verify the OneLake geo-replication status of each workspace.</>
        : <><strong>Price comparison only.</strong> {pair
          ? `Full Fabric support is unconfirmed for the pair from ${regionLabel(input.region)} to ${regionLabel(pair)}.`
          : `No Azure pair is listed for ${regionLabel(input.region)}.`} A retail rate cannot establish eligibility. Plan a separate recovery copy and rehearse replay.</>}
    </p>}
    {comparison ? <>
      <p>{comparison.unpricedSeats
        ? <>Both monthly subtotals exclude {n(comparison.unpricedSeats)} unpriced Power BI Pro {comparison.unpricedSeats === 1 ? "seat" : "seats"}. <a href="#fabric-access">Review license coverage</a>.</>
        : <>Both monthly estimates use the same F{input.cu} capacity, Power BI access and external budget.</>} Only the storage rates change for {n(comparison.gb)} GB of hot, cool and cold data. KQL cache stays at its regular rate.</p>
      <dl className={s.costs} aria-live="polite">
        <div data-chosen={!input.bcdr}><dt>Without geo-replication</dt><dd>{amount(comparison.primary)}</dd></div>
        <div data-chosen={input.bcdr}><dt>With OneLake BCDR</dt><dd data-fabric-protected={comparison.paired}>{amount(comparison.paired)}</dd></div>
        <div><dt>Monthly difference</dt><dd data-fabric-increment={comparison.difference}>{money(comparison.difference,input.currency??"USD")}</dd></div>
      </dl>
      {comparison.tiers.map(t=><p key={t.tier} className={s.meter}>
        <b>{n(t.gb)} GB {t.tier}</b> · <QuoteFormula parts={[{ rate: t.base }, " → ", { rate: t.geo }]} currency={input.currency??"USD"} /> per GB-month · Change {money(t.difference,input.currency??"USD")}
      </p>)}
      <div className={s.apply}>
        <button type="button" className="btn quiet" disabled={busy||(!input.bcdr && !comparison.gb)} onClick={()=>apply(!input.bcdr)}>
          {input.bcdr ? "Remove BCDR from quote" : "Include BCDR in quote"}
        </button>
        <a href="#budget">Review {input.bcdr ? "protected" : "standard"} quote</a>
      </div>
      {!comparison.gb && <p>Enter storage in a protected tier to compare charges.</p>}
    </> : unavailable?.length ? <p>The regional card lacks verified rates for {unavailable.join(", ")}. The protection comparison is unavailable.</p>
      : <p>Enter valid workload quantities and load regional Azure prices to compare the options.</p>}
    <p>Changing the estimate does not configure Fabric. A change to the capacity’s actual disaster recovery setting starts a 30-day wait before the next change. Budget separately for extra writes, backups, network traffic and replacement capacity.</p>
    <p>File replication can leave gaps. Keep an independent recovery copy and verify the last consistent batch before replay. Test KQL database recovery and Power BI continuity separately.</p>
    <h3>Check a recovery drill</h3>
    <p>Enter observed results from an exercise. Compare them against the pilot’s {pilotGoals.gap}-minute recovery point (RPO) and {pilotGoals.restore/60}-hour recovery time (RTO). These targets are planning assumptions.</p>
    <div className={s.fields}>
      <CostField label="Data loss after replay (min)" help="Measure the gap between the last recovered transaction and the outage."
        example="If the last transaction was at 09:45 and the outage began at 10:00, enter 15.">
        <input type="number" min="0" step="1" inputMode="numeric" value={gap} onChange={e=>setGap(e.target.value)}/>
      </CostField>
      <CostField label="Outage to verified refresh (min)" help="Measure the time from the outage until a refreshed report passes your checks."
        example="From 10:00 until 12:30, the elapsed time is 150 minutes.">
        <input type="number" min="0" step="1" inputMode="numeric" value={restore} onChange={e=>setRestore(e.target.value)}/>
      </CostField>
    </div>
    <p role="status" className={s.result}>{result ? "RPO · "+outcome(result.gap)+" · RTO · "+outcome(result.restore) : "Enter both measurements in whole, nonnegative minutes. Drill results stay on this page."}</p>
    <p className={s.links}><a href="https://learn.microsoft.com/en-us/fabric/onelake/onelake-disaster-recovery">OneLake protection</a>
      <a href="https://learn.microsoft.com/en-us/azure/reliability/regions-paired">Azure region pairs</a>
      <a href="https://learn.microsoft.com/en-us/fabric/security/reliability-fabric">Fabric failover</a>
      <a href="#fabric-guide">Recovery procedure</a></p>
  </section>;
}
