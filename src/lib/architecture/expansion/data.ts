import type { WorkDraft } from "../../azure/resolve";
import type { Workload } from "./types";

// Use the HNS product for both capacity and requests. Ordinary block blobs have
// different transaction rates. Keep the activity and storage billing units explicit.
function lake(region: string, role: string, meterName: string, usage: number): WorkDraft {
  return {
    kind: "meter", role, group: "Data lake", region, serviceName: "Storage", serviceFamily: "Storage",
    productName: "Azure Data Lake Storage Gen2 Hierarchical Namespace", skuEquals: "Hot LRS",
    meterName, usage, quantity: 1, hoursPerMonth: 730,
  };
}

function diagnostics(region: string, usage: number): WorkDraft {
  return {
    kind: "meter", role: "Log Analytics ingestion", group: "Operations", region,
    serviceName: "Log Analytics", serviceFamily: "Management and Governance",
    meterName: "Analytics Logs Data Ingestion", usage, quantity: 1, hoursPerMonth: 730,
  };
}

function sqlEndpoint(): WorkDraft {
  return {
    kind: "meter", role: "SQL private endpoint", group: "Networking", region: "Global", lockRegion: true,
    serviceName: "Virtual Network", serviceFamily: "Networking", productName: "Virtual Network Private Link",
    skuEquals: "Standard", meterName: "Standard Private Endpoint", quantity: 1, hoursPerMonth: 730, usage: 1,
  };
}

export const data: Workload[] = [
  {
    id: "data-factory", category: "data", region: "eastus",
    design: {
      title: "Azure Data Factory lake ingestion",
      owner: "Data integration", environment: "production",
      purpose: "Copy nightly partitions from Azure SQL into Azure Data Lake Storage Gen2. Track each batch from its source window through publication.",
      source: "https://learn.microsoft.com/en-us/azure/data-factory/connector-azure-data-lake-storage",
      waf: "Bound concurrent copies by source load. Retry only incomplete partitions and reconcile the source count before exposing a batch.",
      caf: "Keep the factory, runtime and landing account under a dedicated data subscription. Require the source owner to approve new extracts.",
      lever: "Compare billed data integration unit hours per successful partition. Consolidate small files and remove repeated full extracts before increasing concurrency.",
      exclusions: "Add source database capacity, private networking, pipeline activities outside Copy, authoring, monitoring operations, extra storage transactions and disaster recovery.",
      nodes: [
        ["Data Factory", "app", -1, ["Copy activity runs"], [3], "OE", "Manage"],
        ["Copy runtime", "network", 0, ["Managed VNet data movement"], [100], "PE", "Ready"],
        ["Landing lake", "blob", 1, ["Landing data", "Lake writes"], [41.6, 3.9], "RE", "Govern"],
        ["Pipeline monitoring", "monitor", 0, ["Log Analytics ingestion"], [34.5], "OE", "Manage"],
      ],
    },
    assumption: "100 copies per night for 30 days. Four data integration units (DIUs) for two billed minutes per copy give 400 DIU-hours. Set total DIU-hours independently from runs. Allow 200 billable writes per copy, 2,000 GB average Hot LRS data and 20 GB of logs.",
    inputs: [
      { label: "Monthly copy activity runs", initial: 3000, min: 100, max: 100000, step: 100 },
      { label: "Billed copy DIU-hours", initial: 400, min: 10, max: 8760, step: 10 },
      { label: "Average retained data (GB)", initial: 2000, min: 100, max: 100000, step: 100 },
    ],
    drafts(region, [runs, hours, gb]) {
      const factory = {
        kind: "meter", group: "Ingestion", region, serviceName: "Azure Data Factory v2", serviceFamily: "Analytics",
        productName: "Azure Data Factory v2", skuEquals: "Azure Managed VNET", quantity: 1,
      };
      return [
        { ...factory, role: "Copy activity runs", meterName: "Azure Managed VNET Orchestration Activity Run", usage: runs / 1000, hoursPerMonth: 730 },
        { ...factory, role: "Managed VNet data movement", meterName: "Azure Managed VNET Data Movement", usage: 1, hoursPerMonth: hours },
        lake(region, "Landing data", "Hot LRS Data Stored", gb),
        lake(region, "Lake writes", "Hot Write Operations", runs * 200 / 10000),
        diagnostics(region, 20),
      ];
    },
    route: {
      source: "Nightly trigger",
      steps: [
        { node: 0, boundary: "Factory control plane", action: "Bind the dataset and closed time window to a unique batch ID." },
        { node: 1, boundary: "Managed virtual network", action: "Run Copy on Azure Integration Runtime. Read only the approved SQL view for this window." },
        { node: 2, boundary: "Landing file system", action: "Write Parquet under the batch ID. Release the partition after checking counts and completeness." },
      ],
    },
    flow: {
      payloads: ["Batch window", "Partition rows", "Parquet files", "Copy metrics"],
      gates: [
        ["Release pipeline", 0, "Approved linked services"],
        ["Factory identity", 1, "Read-only source view"],
        ["Copy runtime", 2, "Landing path permissions"],
      ],
    },
    operations: {
      security: "Connect the managed runtime to approved SQL and Storage targets. Use a managed identity with source view access and write access only under the landing path.",
      storage: "Keep 2,000 GB in Hot LRS on a hierarchical namespace account. Preserve separate staging, rejected and published paths with lifecycle rules.",
      ha: "Split the nightly extract by partition. If a runtime fails, retry that partition with its original batch ID and prevent overlapping writers.",
      dr: "Redeploy the factory from source control. Reapprove private endpoints and replay from the last reconciled source window if the local lake is lost.",
    },
    network: {
      paths: [
        ["Deployment pipeline", "HTTPS 443", 0, "Management plane", "Use a federated deployment identity", "Review linked service changes and block connections to unapproved accounts."],
        [1, "TDS over TLS 1433", "Azure SQL source", "SQL managed endpoint", "Read an approved view using the factory identity", "Use SQL Proxy policy for this port plan. Verify a query succeeds and an update is refused."],
        [1, "HTTPS 443", 2, "DFS managed endpoint", "Write to the assigned partition", "Verify the factory can create files in staging and cannot overwrite a published partition."],
        [0, "Diagnostic settings", 3, "Operations workspace", "Send activity status without source rows", "Match a failed Copy run to its batch ID and check that query parameters and payloads are absent."],
      ],
      logs: ["Pipeline and activity runs", "Factory diagnostic settings", "Record run ID, duration, rows copied and integration runtime. Keep row contents out of failure notifications."],
      monitor: ["Unpublished batch", "Still incomplete 30 minutes after cutoff", "Pause dependent refreshes. Check SQL throttling, endpoint approval and the last successful partition."],
    },
    update: {
      title: "Validate private ingestion before publishing",
      change: "Approve runtime endpoints for both Blob and DFS operations. Have a separate validator compare the landing manifest to the source before promoting the batch.",
      reference: ["Managed virtual networks in Data Factory", "https://learn.microsoft.com/en-us/azure/data-factory/managed-virtual-network-private-endpoint"],
      paths: [
        [1, "HTTPS 443", "Blob managed endpoint", "Storage API boundary", "Approve the Blob target for the same account as DFS", "Confirm both endpoint approvals and exercise a Blob operation with public storage access disabled."],
        ["Batch validator", "HTTPS 443", 2, "Publication boundary", "Keep promotion rights separate from Copy", "Remove one expected file. The validator must withhold the completion marker and alert the dataset owner."],
      ],
      validate: "Interrupt one of 100 extracts, retry it twice and require exactly 100 unique published partitions with matching source counts.",
      controls: [0, 0, 3, 0],
      basis: "Allow 3 GB of extra storage and validation diagnostics at 100 MB per day for 30 days. Price runtime networking, validation compute and metadata transactions separately.",
    },
    book: {
      security: [
        ["Factory authoring", "Give production publish rights to the release identity.", "Confirm a developer can propose changes but cannot alter the live trigger."],
        ["Source access", "Grant the factory identity SELECT on approved extract views.", "Run a test copy against an unrelated table and verify denial."],
        ["Lake permissions", "Separate the staging writer from the publication identity.", "Use ACLs and check for broad role assignments that would grant access outside staging."],
      ],
      audit: [
        ["Factory changes", "Capture linked service, trigger and runtime edits.", "Compare changes before the failed run with the approved release."],
        ["Activity runs", "Record partition, retry, DIU use and row count by run ID.", "Identify overlapping windows or repeated charges for the same partition."],
        ["Lake writes", "Record the caller, path and result for landing operations.", "Find published files that have no matching approved batch."],
      ],
      governance: [
        ["Source owner", "Approve extracted columns and refresh frequency.", "Check each schema change against the data contract."],
        ["Lake steward", "Limit staging retention and segregate rejected files.", "Review expired folders and deletion evidence weekly."],
        ["Platform team", "Track DIU-hours, retries and cost per batch.", "Reconcile monthly activity output with the Azure bill."],
      ],
      data: "Retain source window bounds, counts and a manifest for each published partition. Agree on a replay window with the source team before deleting staging data.",
      availability: ["Copy interrupted", "Cancel a test partition during its write and rerun the original batch ID.", "Within 30 minutes one complete partition is visible and the source count matches."],
      recovery: [
        "Stop triggers and downstream reads. Record the last confirmed manifest.",
        "Recreate the factory, endpoints and ACLs in the recovery environment. Replay missing source windows in order.",
        "Compare counts and business totals. Confirm that consumers cannot see partial batches.",
        "Stop the recovery trigger before resuming the original schedule at the next unprocessed window.",
      ],
      extra: "Budget runtime standby, replicated storage, replay traffic and source retention for the agreed recovery window.",
      scenario: { name: "Allow more time for larger copies", index: 1, value: 500, rationale: "Test 100 extra billed DIU-hours with the same number of larger copies. Adjust runs separately if the replay starts new activities." },
    },
    controlSources: [1, 2],
  },
  {
    id: "sql-modernization", category: "data", region: "eastus",
    design: {
      title: "SQL Server migration to Azure SQL Database",
      owner: "Database engineering", environment: "production",
      purpose: "Move compatible SQL Server databases during an approved write outage. Rehearse a SqlPackage import, reconcile the target and switch the application.",
      source: "https://learn.microsoft.com/en-us/data-migration/sql-server/database/overview?view=azuresql",
      waf: "Measure the complete outage, including export, import, validation and routing changes. Keep a timed rollback decision before the first target write.",
      caf: "Record cross-database dependencies, SQL Agent replacements, licensing evidence and business sign-off before assigning a migration wave.",
      lever: "Measure CPU, data IO and log write pressure during rehearsal. Compare provisioned capacity with steady-state demand after the import spike.",
      exclusions: "This is the recurring target bill. Add SQL licences without eligible Azure Hybrid Benefit rights, excess backup storage, endpoint traffic, private DNS, migration worker, connectivity and overlap with SQL Server.",
      nodes: [
        ["SQL private endpoint", "network", -1, ["SQL private endpoint"], [7.3], "SE", "Secure"],
        ["Azure SQL Database", "sql", 0, ["General Purpose compute"], [444.47364], "PE", "Adopt"],
        ["Database storage", "disk", 1, ["Provisioned SQL storage"], [14.72], "RE", "Ready"],
        ["SQL audit logs", "monitor", 1, ["Log Analytics ingestion"], [34.5], "OE", "Govern"],
      ],
    },
    assumption: "One logical server with one private endpoint. Each database uses four provisioned Gen5 vCores for 730 hours with existing eligible SQL licences and 128 GB of data storage. Allow 20 GB of audit logs across all databases. The migration runner and private route already exist.",
    inputs: [
      { label: "Databases on this server", initial: 1, min: 1, max: 12, step: 1 },
      { label: "Provisioned GB per database", initial: 128, min: 32, max: 1024, step: 32 },
      { label: "Total audit ingestion (GB)", initial: 20, min: 10, max: 5000, step: 10 },
    ],
    drafts(region, [databases, gb, logs]) {
      const sql = {
        kind: "meter", group: "Target databases", region, serviceName: "SQL Database", serviceFamily: "Databases",
        hoursPerMonth: 730, quantity: databases,
      };
      return [
        sqlEndpoint(),
        { ...sql, role: "General Purpose compute", productName: "SQL Database Single/Elastic Pool General Purpose - Compute Gen5", skuEquals: "4 vCore", meterName: "vCore", usage: 1 },
        { ...sql, role: "Provisioned SQL storage", productName: "SQL Database Single/Elastic Pool General Purpose - Storage", skuEquals: "General Purpose", meterName: "General Purpose Data Stored", usage: gb },
        diagnostics(region, logs),
      ];
    },
    route: {
      source: "SqlPackage runner",
      steps: [
        { node: 0, boundary: "Migration subnet", action: "Connect to the target server name over the private route after exporting a consistent BACPAC from the frozen source." },
        { node: 1, boundary: "Target logical server", action: "Import schema and rows into a new database. Apply the intended compute tier and recreate application permissions." },
        { node: 2, boundary: "Managed data files", action: "Persist the imported data. Reconcile counts, balances and constraints before opening the target to writes." },
      ],
    },
    flow: {
      payloads: ["Encrypted SQL session", "Schema and rows", "Managed data files", "Database audit events"],
      gates: [
        ["Migration runner", 0, "Private DNS and approved route"],
        ["Importer", 1, "Time-limited database creation"],
        ["Application identity", 1, "Approved schema only"],
      ],
    },
    operations: {
      security: "Deny public access on the target. Use the server FQDN with certificate validation and remove the importer's elevated access after cutover.",
      storage: "Provision 128 GB per database initially. Size encrypted local scratch space for BACPAC and temporary files, then verify deletion after import.",
      ha: "General Purpose provides managed local failover. This bill excludes zone redundancy. Check retry behavior during a planned connection interruption.",
      dr: "Select backup redundancy before migration. Test point-in-time restore and a separate regional restore where geo-redundant backups are available.",
    },
    network: {
      paths: [
        ["SqlPackage runner", "TDS over TLS 1433", "SQL Server source", "Migration subnet", "Freeze writes or export a consistent copy", "Use a fixed source port for the rehearsal and confirm no writes occur during the final export."],
        ["SqlPackage runner", "TDS over TLS 1433", 0, "Hybrid private route", "Resolve the normal SQL hostname to the private address", "Test from the runner and application subnet. Check the private route, certificate and explicit Proxy connection policy."],
        [0, "Private Link", 1, "Logical server boundary", "Approve only the intended endpoint", "Verify a connection to the server FQDN succeeds privately and fails from an unapproved public network."],
        ["Application subnet", "TDS over TLS 1433", 0, "Cutover boundary", "Switch the connection setting after validation", "Recycle connection pools and verify a test transaction reaches only the target database."],
        [1, "SQL auditing", 3, "Restricted workspace", "Limit access to statement text", "Correlate the import identity and the first application login with the change record."],
      ],
      logs: ["SQL audit and application errors", "SQL auditing and app telemetry", "Record failed logins, grant changes and application retry counts. Restrict audit queries containing business data."],
      monitor: ["Rejected target connections", "Three failed probes in five minutes", "Hold the cutover. Check DNS resolution, private endpoint approval and database users before retrying."],
    },
    update: {
      title: "Rehearse the SQL cutover and rollback",
      change: "Import a consistent copy into an isolated target through Private Link. Run the same read-only business checks against both databases and keep the original writer fenced.",
      reference: ["Import a BACPAC with SqlPackage", "https://learn.microsoft.com/en-us/azure/azure-sql/database/database-import?view=azuresql"],
      paths: [
        ["Reconciliation job", "TDS over TLS 1433", "Frozen source", "Source validation", "Use a read-only account and the export cutoff", "Collect row counts, ledger totals and maximum IDs from each critical table."],
        ["Reconciliation job", "TDS over TLS 1433", 0, "Target validation", "Use the target comparison principal", "Compare the same business keys and totals. Reject the release on a mismatch."],
      ],
      validate: "Introduce a missing row in a rehearsal copy. Require the release to stop and verify that the old application route can resume within 10 minutes before any target write.",
      controls: [0, 0, 5, 0],
      basis: "Allow 5 GB of additional audit events across five rehearsals. Add temporary SQL capacity, runner time and overlap separately. The production private endpoint is already included.",
    },
    book: {
      security: [
        ["Private entry", "Restrict the runner route and use encrypted scratch storage.", "Confirm public SQL access is denied and the BACPAC is removed after use."],
        ["Import privilege", "Separate temporary import permissions from application access.", "Revoke the migration grant and verify another import is denied."],
        ["Application access", "Recreate contained users and application roles explicitly.", "Verify expected writes and deny access to unrelated schemas."],
      ],
      audit: [
        ["Source freeze", "Record the stop time, final transaction boundary and export completion.", "Check for updates committed after the export cutoff."],
        ["Import log", "Retain SqlPackage results and deployment warnings in restricted storage.", "Investigate omitted objects, unsupported features and failed constraints."],
        ["Target audit", "Record principal changes, failed logins and first writes.", "Confirm there was no overlap between the old and new writers."],
      ],
      governance: [
        ["Application owner", "Approve outage budget and rollback authority.", "Sign the timed decision record for each cutover."],
        ["Database owner", "Map instance dependencies to supported alternatives.", "Before every wave verify job scheduling, identities and restore evidence."],
        ["Licence manager", "Verify eligible core entitlements and dual-running rights.", "Recheck before provisioning and at each licence renewal."],
      ],
      data: "A BACPAC transfers schema and data. Preserve SQL Server backups and recovery logs separately. After target writes begin, reverting requires data reconciliation.",
      availability: ["Target disconnect", "Interrupt a rehearsal connection during a test order and retry with the same business key.", "Within two minutes the application reconnects and exactly one order exists."],
      recovery: [
        "Fence application writes and determine the last verified target transaction.",
        "Restore a clean database from the appropriate Azure SQL recovery point. Recreate access and inspect missing transactions.",
        "Replay approved differences and reconcile operational totals before releasing one writer.",
        "If returning to the original environment, reconcile new writes first. Switch clients, drain stale sessions and verify only one active writer.",
      ],
      extra: "Price a geo-secondary or restored target, backup overage, migration connectivity, rehearsal capacity and source retention separately.",
      scenario: { name: "Move a second database", index: 0, value: 2, rationale: "Double the target compute and provisioned storage while sharing one logical server and private endpoint. Review audit volume independently." },
    },
    controlSources: [1, 2],
  },
  {
    id: "data-warehouse", category: "data", region: "eastus",
    design: {
      title: "Serverless data warehouse on Azure Synapse",
      owner: "Analytics engineering", environment: "production",
      purpose: "Serve finance dashboards from curated Parquet partitions in a data lake. Use Synapse serverless SQL views to restrict accessible columns and control bytes processed.",
      source: "https://learn.microsoft.com/en-us/azure/synapse-analytics/sql/best-practices-serverless-sql-pool",
      waf: "Test a month-end workload against partitioned files. Compare processed bytes, query duration and results with the unfiltered reference query.",
      caf: "Assign a steward to every published view and file prefix. Review sensitive columns, allowed workspaces and spend limits when the schema changes.",
      lever: "Project only necessary columns, prune by date and compact small files. Use measured processed TB including intermediate results and statistics.",
      exclusions: "Add ingestion and file compaction, BI licences and gateways, endpoint traffic, DNS, other storage operations, dedicated pools, Spark and a second region.",
      nodes: [
        ["SQL private endpoint", "network", -1, ["SQL private endpoint"], [7.3], "SE", "Secure"],
        ["Serverless SQL", "sql", 0, ["Query data processed"], [125], "CO", "Plan"],
        ["Curated lake", "blob", 1, ["Curated data", "Lake reads"], [104, 5.2], "PE", "Ready"],
        ["Query monitoring", "monitor", 1, ["Log Analytics ingestion"], [34.5], "OE", "Manage"],
      ],
    },
    assumption: "A private BI gateway queries 5,000 GB of Hot LRS data through one SqlOnDemand endpoint. Estimate 25 TB processed after per-query rounding, 10 million storage reads and 20 GB of logs. Each query bills at least 10 MB, rounded up to a whole MB.",
    inputs: [
      { label: "Billed SQL data processed (TB)", initial: 25, min: 1, max: 5000, step: 1 },
      { label: "Average curated storage (GB)", initial: 5000, min: 100, max: 500000, step: 100 },
      { label: "Read operations (millions)", initial: 10, min: 1, max: 1000, step: 1 },
    ],
    drafts(region, [processed, gb, millionReads]) {
      return [
        sqlEndpoint(),
        {
          kind: "meter", role: "Query data processed", group: "Analytics", region,
          serviceName: "Azure Synapse Analytics", serviceFamily: "Analytics",
          productName: "Azure Synapse Analytics Serverless SQL Pool", skuEquals: "Standard",
          meterName: "Standard Data Processed", usage: processed, quantity: 1, hoursPerMonth: 730,
        },
        lake(region, "Curated data", "Hot LRS Data Stored", gb),
        lake(region, "Lake reads", "Hot Read Operations", millionReads * 100),
        diagnostics(region, 20),
      ];
    },
    route: {
      source: "BI gateway",
      steps: [
        { node: 0, boundary: "Reporting network", action: "Resolve the workspace serverless SQL hostname privately and open an encrypted connection." },
        { node: 1, boundary: "View permissions", action: "Authorize the reporting principal and submit the date-filtered projection against the approved view." },
        { node: 2, boundary: "Curated data zone", action: "Read the selected Parquet files under the workspace identity. Return aggregated results over the original session." },
      ],
    },
    flow: {
      payloads: ["Report query", "Filtered projection", "Parquet columns", "Processed bytes"],
      gates: [
        ["BI gateway", 0, "Approved SqlOnDemand endpoint"],
        ["Reporting group", 1, "Published views only"],
        ["Workspace identity", 2, "Read-only curated files"],
      ],
    },
    operations: {
      security: "Use a private SQL entry point and Entra principals. Authorize the workspace identity separately at the storage firewall and on the curated file system.",
      storage: "Allow 5,000 GB of Hot LRS Parquet files, partitioned by business date. Keep a manifest per release and retain the previous release for rollback.",
      ha: "Use a gateway cluster for BI connectivity and retry transient reads with backoff. A single local storage account still limits resilience.",
      dr: "Keep SQL object definitions and permission scripts under version control. Recreate the workspace and identity grants before testing against a recovered dataset.",
    },
    network: {
      paths: [
        ["BI gateway", "TDS over TLS 1433", 0, "Private reporting subnet", "Use the serverless workspace FQDN", "Verify that the serverless name resolves to the intended private IP from every gateway node."],
        [0, "Private Link", 1, "SqlOnDemand subresource", "Deny public workspace access", "Confirm the approved serverless connection works and a public client cannot reach it. Price separate authoring endpoints if needed."],
        [1, "HTTPS 443", 2, "Storage firewall", "Use the workspace identity and an approved resource instance rule", "Test firewall support in the target region. Verify a view reads the curated folder while a request for raw finance files fails."],
        [1, "Diagnostic settings", 3, "Analytics workspace", "Capture completed storage queries", "Correlate a known Parquet query with SynapseBuiltinSqlPoolRequestsEnded. Metadata-only commands require separate auditing."],
      ],
      logs: ["Serverless query completions", "Synapse workspace diagnostics", "Trend data processed and duration by request. Restrict SQL text and correlate failed storage reads with authorization events."],
      monitor: ["Daily processed volume", "Above 80% of the agreed daily limit", "Notify the analytics owner. Inspect broad scans, repeated refreshes and missing partition filters."],
    },
    update: {
      title: "Set a processed-data budget for serverless SQL",
      change: "Use measured scan volume to set daily and monthly limits. A running query can exceed the configured threshold. Test the effect on subsequent reports before enforcing limits.",
      reference: ["Manage serverless SQL processing costs", "https://learn.microsoft.com/en-us/azure/synapse-analytics/sql/data-processed"],
      paths: [
        ["SQL administrator", "TDS over TLS 1433", 0, "Private admin access", "Restrict processing-limit changes to administrators", "Record the current daily and monthly limits and reconcile each change with its approval."],
        ["Report tester", "TDS over TLS 1433", 0, "Test workspace", "Run an approved broad scan and a date-filtered equivalent", "Compare processed volumes and output. Check the next scheduled refresh when the test limit is reached."],
      ],
      validate: "In a test workspace, exceed the daily threshold with a controlled query. Verify subsequent data scans are blocked and resume only after an approved reset or new period.",
      controls: [0, 0, 2, 0],
      basis: "Allow 2 GB for added storage and cost diagnostics each month. Include test scans in processed TB. Price separate test infrastructure and alert notifications independently.",
    },
    book: {
      security: [
        ["Private query access", "Permit the approved gateway network to reach SqlOnDemand.", "Confirm an unauthorized client cannot use a public route."],
        ["SQL authorization", "Expose approved views and withhold general bulk-read permissions.", "Test that a report user cannot substitute an arbitrary file URL."],
        ["Storage identity", "Constrain the workspace identity to curated paths.", "Confirm reads outside that scope and writes to approved files both fail."],
      ],
      audit: [
        ["Query completions", "Record request ID, data processed, result and elapsed time.", "Trace a spike to a refresh or an unfiltered query."],
        ["Storage access", "Capture read paths, caller identity and rejected operations.", "Compare reads outside expected partitions with the report schedule."],
        ["View deployments", "Preserve SQL definitions, grants and approval history.", "Diff the release that first exposed an unexpected column."],
      ],
      governance: [
        ["Finance steward", "Approve columns, transformations and reconciliation rules.", "Validate control totals before every month-end release."],
        ["Analytics owner", "Maintain a processed-data limit and escalation list.", "Review daily usage and document each exception."],
        ["Lake engineer", "Maintain partition layout, compaction and retention.", "Compare file counts and query scan costs weekly."],
      ],
      data: "Keep authoritative Parquet files, manifests and SQL definitions outside the query engine. A workspace rebuild alone cannot recover the underlying data.",
      availability: ["Incomplete reporting partition", "Omit one partition from a staged release and refresh the validation report.", "Block publication within five minutes and retain the previous reconciled report."],
      recovery: [
        "Suspend report refreshes and record the last reconciled partition.",
        "Recover the approved files and workspace. Reapply networking, credentials, views and permissions.",
        "Compare finance totals with the manifest and run a restricted-user test before resuming queries.",
        "Synchronize new releases back to the primary lake. Switch the BI connection after a successful refresh and retire the temporary schedule.",
      ],
      extra: "Allow for a second lake copy, recovery workspace, BI gateway hosts, DNS changes and validation scans.",
      scenario: { name: "Reduce scanned data", index: 0, value: 15, rationale: "Model a 40% reduction in processed TB from partition filters while holding retained capacity and storage reads constant." },
    },
    controlSources: [1, 2],
  },
];
