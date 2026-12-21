"use client";

import { regionLabel } from "@/lib/azure/regions";
import type { FabricInput } from "@/lib/fabric/engine";
import { fabricRegionReview } from "@/lib/fabric/regions";
import type { NetworkPlan } from "@/lib/architecture/network/types";
import { useFlowMotion } from "./flow-motion";
import { NetworkMap } from "./network-map";
import s from "./fabric-practices.module.css";

const learn = "https://learn.microsoft.com/en-us/fabric/";
const paths: NetworkPlan["paths"] = [
  ["Gateway cluster", "TDS / TLS 1433", "Private SQL Server", "Source network", "Limit reads to approved order tables",
    "Use the configured SQL listener port. Test both gateway hosts, deny a write and confirm the copy identity cannot read payroll data."],
  ["Gateway hosts", "HTTPS 443", "Azure Relay", "Gateway egress", "Use HTTPS relay mode with outbound connections",
    "Run the gateway network ports test on each host. Verify required service endpoints and DNS. Keep internet ingress closed and test loss of one host."],
  ["Data Factory", "HTTPS 443", "ADLS Gen2", "Storage firewall", "Grant the workspace identity scoped read access",
    "Approve the connection under outbound access protection. Configure trusted workspace access for the source. Confirm a second, unapproved storage account is blocked."],
  ["Spark notebook", "HTTPS 443", "OneLake", "Bronze to silver", "Separate raw reads from validated writes",
    "Check the job identity and cross-workspace permissions. For supported external sources, approve managed private endpoints and verify an unapproved destination fails."],
  ["Direct Lake model", "Fixed identity", "Gold tables", "Reporting workspace", "Grant the connection identity only the required reads",
    "Disable SSO for this fixed-identity design. Check the model owner's access, test a regional viewer under row-level security and deny direct table access."],
  ["Report viewer", "HTTPS 443", "Power BI", "Report audience", "Use Entra groups and the Viewer role",
    "Check workspace Private Link support and private DNS before restricting public inbound access. Test both report access and export restrictions outside the approved audience."],
];

export function FabricRegionNote({region,cu}: {region: string; cu: number}) {
  if (!region) return null;
  const { workloads, monitoring } = fabricRegionReview(region);
  return <div className={s.notice} data-fabric-region={region}>
    <strong>{regionLabel(region)} · Deployment checks</strong>
    <div>{workloads === "power-bi-only" ? "Microsoft lists Power BI only here. Choose a full Fabric region for the ingestion and lakehouse design." :
      workloads !== "full" ? "Full Fabric support is unconfirmed here. Confirm the tenant and workload regions before budgeting deployment." :
      monitoring === "unavailable" ? "Workspace monitoring is unavailable here. Use job history and scheduled failure emails. Plan a separate store for long-term evidence." :
      "Confirm workspace monitoring in the tenant and test a failed pipeline before relying on alerts."}</div>
    {cu >= 512 && <div>Confirm F{cu} supply and subscription CU quota in this region. Schedule a maintenance window when scaling across the F256 / F512 boundary. Active jobs can be cancelled.</div>}
    <a href="#fabric-practices">Review network paths and alerts ↓</a>
  </div>;
}

export function FabricPractices({input,valid}: {input:FabricInput; valid:boolean}) {
  const [playing,toggle] = useFlowMotion();
  const {monitoring, pair, pairedWorkloads, workloads} = fabricRegionReview(input.region);
  const supported = monitoring === "verify";
  const site = input.region ? regionLabel(input.region) : "Select a region";
  const plan: NetworkPlan = {
    paths,
    logs: supported
      ? ["Pipeline and item run events", "Workspace monitoring", "Set the KQL retention period to the approved window. The default is 30 days. Keep cache duration within retention and restrict access to operational records."]
      : ["Batch ID, watermark and row totals", "Pipeline ledger and job history", "Write run IDs and counts to a restricted audit table. Correlate them with Monitor hub history. Export sensitive access events separately from Purview Audit."],
    monitor: supported
      ? ["Scheduled ingestion jobs", "A failed pipeline run", "Test the on-call route with a failed load. Activator rules require workspace monitoring. Use scheduled failure emails if paid alerts are unnecessary."]
      : ["Scheduled ingestion jobs", "One failed scheduled run", "Send scheduled failure emails to a monitored Entra group. Test delivery and separately check for a missing batch, which might produce no failure event."],
  };
  return <section id="fabric-practices" className={s.area} aria-labelledby="fabric-practices-heading">
    <div className={s.top}>
      <div><h2 id="fabric-practices-heading">Fabric architecture review</h2>
        <p>{site} · {workloads === "full" ? "Proposed production controls" : "Reference only · confirm regional support"}</p></div>
      <button type="button" className="btn quiet" onClick={toggle}>{playing ? "Pause network flow" : "Play network flow"}</button>
    </div>
    <NetworkMap key={input.region} plan={plan} nodes={[]} playing={playing} destinations={{
      logs: supported ? "Monitoring Eventhouse · KQL" : "Restricted audit table",
      alerts: supported ? "Activator or failure email" : "Scheduled failure email",
      scope: "This estimate covers one shared F capacity. Check monitoring CU use, retained data, gateway hosts and private connections. Add separate capacity, overage and pause settlement costs where applicable.",
    }}/>
    <div className={s.cards}>
      <article><h3>Capacity and schedules</h3>
        <p>{valid ? <>
          {input.hours === 0 ? "The capacity is paused all month. No refresh or report serving window is planned." :
            <>F{input.cu} × {input.hours} active hours gives {(input.hours * input.cu).toLocaleString("en-US")} scheduled CU-hours. </>}
          {input.plan !== "payg" && "The reservation remains payable while paused. "}
          {input.hours > 0 && input.hours < 730 && "Place the final refresh, user access and retry window before pause. "}
        </> : "Correct the workload inputs before checking capacity. "}
        Inspect interactive delays and rejected jobs in Capacity Metrics during a peak refresh. Test concurrent report use before scaling.</p>
        <a href={learn+"enterprise/throttling"}>Capacity and throttling</a></article>
      <article><h3>Access and monitoring</h3>
        <p>{supported ? "Confirm diagnostic collection is enabled for the items you need. Measure its capacity and storage cost." :
          "Use the fallback route above until the workload region supports workspace monitoring. Avoid relying on Activator job alerts."} Keep production and development identities separate. Test whether a user outside the audience can view or export a report.</p>
        <a href={learn+"admin/monitoring-hub-alerts"}>Monitor hub alerts</a></article>
      <article><h3>Recovery readiness</h3>
        <p>{input.bcdr ? pairedWorkloads && pair ?
          "Check replication to " + regionLabel(pair) + " for every workspace. Confirm the capacity and tenant home region can support recovery." :
          "Treat BCDR pricing as a comparison only. A suitable Fabric region pair is unconfirmed. Plan an independent recovery copy." :
          "OneLake geo-replication is off in this quote. Confirm how long the source can replay orders and test recovery from an independent copy."} Restore connections, permissions and pipelines before resuming a single writer.</p>
        <a href="#fabric-recovery">Check the recovery budget ↓</a></article>
    </div>
    <div className={s.refs}>Microsoft Learn
      <a href={learn+"admin/region-availability"}>Regions</a>
      <a href={learn+"security/security-private-links-overview"}>Private Link</a>
      <a href={learn+"security/workspace-outbound-access-protection-overview"}>Outbound controls</a>
      <a href={learn+"fundamentals/workspace-monitoring-overview"}>Workspace monitoring</a>
      <a href={learn+"enterprise/fabric-quotas"}>CU quota</a>
      <a href={learn+"enterprise/scale-capacity"}>Scaling</a>
    </div>
  </section>;
}
