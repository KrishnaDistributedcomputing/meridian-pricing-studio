import s from "./fabric-guide.module.css";

// This example illustrates how to validate a quote. It supplies no billable quantities.
const checks = [
  {
    title: "From a sales order to a Power BI report",
    rows: [
      ["Source systems", "Every 15 minutes, a Fabric Data Factory pipeline reads changed orders from SQL Server and new product files from Azure Data Lake Storage Gen2. Record the source change version, file names and batch ID so a retry can replay the same inputs."],
      ["Bronze · raw", "Copy each batch into a dated OneLake lakehouse folder. Keep the original files for 30 days for replay. Compare row counts with the source manifest before advancing the ingestion checkpoint."],
      ["Silver · validated", "A Spark notebook checks schemas, removes duplicate order lines and applies updates and deletions to Delta tables. Quarantine invalid rows with their batch ID. Reconcile accepted, duplicate and rejected counts against the source total."],
      ["Gold · curated", "Load physical fact and dimension tables in Fabric Warehouse from silver. Reconcile order totals by date, currency and sales territory before making the batch available to the reporting team."],
      ["Direct Lake · reporting", "Refresh the Direct Lake semantic model over the gold tables after a successful load. Show the last complete batch time on the Power BI report. Test a cancelled order end to end, including a retry, and confirm its value disappears only once."],
    ],
    links: [
      ["Medallion design", "onelake/onelake-medallion-lakehouse-architecture"],
      ["Direct Lake behavior", "fundamentals/direct-lake-how-it-works"],
    ],
  },
  {
    title: "Security boundaries and access tests",
    rows: [
      ["Source network", "For private SQL Server, use an on-premises data gateway cluster with two hosts on separate infrastructure. Restrict the connection to approved source objects. Give the storage connection read access only to incoming product files. Test both network paths before disabling public access."],
      ["Fabric workspaces", "Separate bronze, silver, gold and reporting into four production workspaces on one F capacity. Assign Microsoft Entra groups per workspace. Grant each pipeline or notebook identity read access upstream and write access only at its destination. Keep development permissions separate."],
      ["Power BI audience", "Use a fixed connection identity that can read the gold tables. Give the model owner the access needed to refresh. Assign row-level security (RLS) by sales territory in the model. Distribute the Power BI app without direct table access or model write permissions, which could let consumers bypass RLS."],
      ["Prove isolation", "Sign in as a regional viewer. Confirm another territory is absent from reports and exports, and that direct SQL and OneLake access fails. Repeat with an unassigned user. Apply Microsoft Purview sensitivity labels to supported items and check audit events for sharing and exports."],
    ],
    links: [
      ["Data Factory security", "data-factory/secure-data-factory-in-microsoft-fabric"],
      ["Direct Lake permissions", "fundamentals/direct-lake-fixed-identity"],
      ["Gateway clusters", "https://learn.microsoft.com/en-us/data-integration/gateway/service-gateway-high-availability-clusters"],
    ],
  },
  {
    title: "Capacity sizing and cost checks",
    rows: [
      ["Shared compute", "Run the ingest, Spark job, warehouse load and report queries together at month-end volume. In the Fabric Capacity Metrics app, inspect the busiest 30-second timepoints. Compare interactive and background capacity unit (CU) seconds by item, including failed jobs and retries."],
      ["Performance", "Check the Throttling chart for delays or rejections. A brief spike above 100% alone does not prove throttling. Measure response time and freshness. Check for DirectQuery fallback if using SQL views or SQL-level RLS with Direct Lake on SQL endpoints. Stagger jobs and retest before sizing up."],
      ["Operating hours", "Keep the capacity running through scheduled jobs and report access. Pausing can interrupt content and trigger charges for outstanding smoothed work and overages. Stored data remains billable. Check the actual bill before committing to a shorter schedule."],
      ["Power BI licenses", "Budget Pro or Premium Per User for publishers. Below F64, plan for paid licenses for internal report viewers. At F64 and above, eligible read-only viewers can use a free license. Count each person once and verify existing entitlements."],
      ["Costs to add", "Check whether the quote covers source compute, external storage and transfer, gateway hosts, private networking, paid governance features, extra environments, Spark autoscale and recovery capacity. Budget separately for anything missing."],
    ],
    links: [
      ["Capacity Metrics", "enterprise/metrics-app-timepoint-page"],
      ["Throttling", "enterprise/throttling"],
      ["Pause and resume", "enterprise/pause-resume"],
      ["Power BI licensing", "enterprise/licenses"],
      ["Fabric pricing", "https://azure.microsoft.com/en-us/pricing/details/microsoft-fabric/"],
    ],
  },
  {
    title: "Storage, retention and high availability",
    rows: [
      ["Storage footprint", "Measure average billed GB across the lakehouses and warehouse, including retained versions, rejected files and soft-deleted data. Compare the OneLake storage report with the estimate. Copied batches do not qualify for the free storage allowance for mirrored replicas."],
      ["Accidental deletion", "Verify the workspace’s file recovery window. OneLake defaults to seven days of soft delete, billed at the active rate. Test restoring a file. Before a schema release, create a warehouse restore point and rehearse rollback in a test workspace. An in-place restore overwrites the warehouse."],
      ["Local resilience", "OneLake uses zone-redundant storage where available and local redundancy elsewhere. Check zone coverage for every dependency, including the source database and external storage. Stop one gateway host during a test load and verify the cluster handles the next request."],
      ["Failed load", "Stop publication if a batch is incomplete. Keep the last verified report visible with a freshness warning. Replay only the failed batch and check for duplicate order lines before resuming the schedule."],
    ],
    links: [
      ["OneLake storage", "onelake/onelake-consumption"],
      ["File recovery", "onelake/configure-soft-delete"],
      ["Warehouse restore", "data-warehouse/restore-in-place"],
      ["Zone support", "security/az-resiliency"],
    ],
  },
  {
    title: "Regional disaster recovery runbook",
    rows: [
      ["1 · Prepare", "Confirm the tenant home region, the capacity’s supported Azure region pair and residency requirements. If using OneLake disaster recovery, enable it at capacity level and check geo-replication for each workspace. Budget for the BCDR storage rate and higher CU use on writes. Keep deployment scripts, item definitions and source backups outside the failure region."],
      ["2 · Contain", "Stop upstream writes to the affected analytics pipeline and record the last reconciled batch. Check Microsoft service health. Microsoft initiates regional failover. Power BI can operate read-only, while pipelines and warehouse operations may remain unavailable. Tell users the timestamp of the last verified data."],
      ["3 · Rebuild", "If recovery is at risk, activate replacement capacity in an approved region and recreate the workspaces. Verify capacity availability in advance. Restore item definitions, identities and connections. Validate replicated OneLake files against the manifest. Asynchronous replication can leave gaps. Replay missing data from independent backups or source logs."],
      ["4 · Validate and return", "Compare counts and totals by territory, rerun access tests and verify the first complete refresh before switching users. Keep a single active writer during failback. Record elapsed downtime and the gap to the newest recoverable order. Repeat the drill quarterly."],
    ],
    links: [
      ["Fabric reliability", "security/reliability-fabric"],
      ["OneLake recovery", "onelake/onelake-disaster-recovery"],
      ["Region availability", "admin/region-availability"],
    ],
  },
] as const;

export function FabricGuide() {
  return (
    <section id="fabric-guide" className={s.guide} aria-labelledby="fabric-guide-title">
      <h2 id="fabric-guide-title">How the Fabric architecture works</h2>
      <p className={s.lead}>
        A sales team needs current orders by territory. This example uses one shared production capacity.
        The targets below are for a pilot. Validate them under load and during a recovery drill before making a service commitment.
      </p>
      <dl className={s.targets}>
        <div><dt>Data freshness</dt><dd>30 min</dd><dd>From source commit to report during operating hours.</dd></div>
        <div><dt>Recovery point (RPO)</dt><dd>1 hour</dd><dd>Maximum data loss after replaying the source logs.</dd></div>
        <div><dt>Recovery time (RTO)</dt><dd>8 hours</dd><dd>From outage to the first validated report refresh.</dd></div>
      </dl>
      <div className={s.chapters}>
        {checks.map(({ title, rows, links }, index) => (
          <details key={title} open={index === 0}>
            <summary><span aria-hidden="true">0{index + 1}</span>{title}</summary>
            <dl className={s.checks}>
              {rows.map(([label, content]) => <div key={label}><dt>{label}</dt><dd>{content}</dd></div>)}
            </dl>
            <div className={s.links}>
              <strong>Microsoft guidance</strong>
              {links.map(([label, path]) => (
                <a href={path.startsWith("https://") ? path : "https://learn.microsoft.com/en-us/fabric/" + path} key={path}>{label}</a>
              ))}
            </div>
          </details>
        ))}
      </div>
    </section>
  );
}
