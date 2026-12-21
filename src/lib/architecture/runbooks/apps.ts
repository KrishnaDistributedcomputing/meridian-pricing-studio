import type { Runbook } from "./types";

export const appBooks: Record<string, Runbook> = {
  "three-tier": {
    security: [
      ["Public listener", "Terminate client TLS at Application Gateway, then validate the web tier certificate over HTTPS. Restrict the web backend port to the gateway subnet.", "Verify that the gateway probe succeeds and a client outside the gateway cannot open the backend directly."],
      ["Web to application", "Allow only the application listener from the web subnet. Authenticate the web service separately from the end user.", "Submit a request with a valid service identity and an expired user session. Expect the application to reject it."],
      ["SQL permissions", "Use a managed identity for the application tier. Limit execute rights to the required procedures and keep schema changes under a release identity.", "Verify a test transaction succeeds, a schema change fails and the web identity has no database grant."],
    ],
    audit: [
      ["Application Gateway", "Collect access and WAF decisions with the transaction ID, rule ID and backend result.", "Match a denied test request to the rule and confirm it never reached the web handler."],
      ["Web and app traces", "Carry a request ID across both tiers and log instance name, timing and dependency outcome.", "Split slow requests by instance to distinguish a saturated web VM from SQL connection waits."],
      ["Azure SQL auditing", "Capture login failures, permission changes and selected procedure calls in a restricted destination.", "Match each changed grant to a deployment identity and an approved release."],
    ],
    governance: [
      ["Network owner", "Manage subnet rules, listeners and probe paths as versioned configuration.", "For each change, attach the gateway health report and the results of the cross-tier access tests."],
      ["Application owner", "Set a load target for each VM tier and assign responsibility for draining instances.", "Before each release, record peak latency with one instance out and review unused compute commitments."],
    ],
    data: "Keep orders and durable session records in SQL. Classify the contents of each P20 and P30 disk. Back up any unique files and document which disks can be rebuilt from an image.",
    availability: ["One web VM stops serving requests while clients keep sending writes.", "Drain a web VM under representative load. Check the gateway removes it and trace requests through both application servers.", "Meet the agreed success target, find every accepted test write once in SQL and confirm the recovered VM passes health checks."],
    recovery: [
      "Record the latest restorable SQL point and inventory disk copies, certificates and the two VM images outside the affected region.",
      "Stop writes. Recover SQL and required files from the chosen copies, then rebuild the application tier, web tier and gateway in dependency order.",
      "Use a test hostname to submit and read back a transaction. Compare the last recovered commit with the application journal.",
      "Move traffic in stages. Before returning, synchronize new writes to the original database, drain sessions and confirm only one database accepts writes.",
    ],
    extra: "Include internal load balancing, SQL data and backup storage, protected disk copies, diagnostic ingestion and an alternate gateway for regional recovery.",
    scenario: { name: "Keep two application servers after one fails", index: 1, value: 3, rationale: "Price a third application VM and its P20 disk at the selected commitment. Measure whether two survivors can serve peak demand. SQL capacity and web instances stay fixed." },
  },
  aks: {
    security: [
      ["Service ingress", "Terminate TLS at the application ingress behind the load balancer. Keep Elasticsearch and its administration endpoints internal.", "Check that only the application listener is published and that it rejects unauthenticated queries."],
      ["Tenant workloads", "Use separate service accounts and namespace role bindings. Apply network policy so only approved application pods can reach search.", "From a test namespace, verify a permitted service can query its index and a different service cannot."],
      ["Search administration", "Separate index read permissions, snapshot management and cluster administration. Reserve the search pool with scheduling rules.", "Confirm the application cannot remove a snapshot or list another tenant’s indexes."],
    ],
    audit: [
      ["AKS API server", "Send audit events for role binding, network policy and workload changes to the platform workspace.", "Match a privileged operation to the actor, namespace and deployment revision."],
      ["Search service", "Record index alias, anonymized tenant, response time and rejected queries without storing search text.", "Compare each tenant’s p95 with shard relocation times and CPU saturation."],
      ["Elasticsearch snapshots", "Keep repository job results, index coverage and the last successful snapshot time.", "Investigate any missing index or partial snapshot before deleting the previous generation."],
    ],
    governance: [
      ["Cluster operator", "Set per-namespace resource quotas and reserve system resources for DNS, agents and scheduling.", "At each pool upgrade, review pending pods and prove tenant limits remain in force."],
      ["Search owner", "Approve index retention, shard count and the cost of replicas by tenant.", "Monthly, reconcile indexed bytes and snapshot growth with the shared storage bill."],
    ],
    data: "Put index data on persistent volumes. Keep a compatible snapshot repository outside the cluster and retain source changes for replay. The node OS disks cover neither requirement.",
    availability: ["A search worker becomes unavailable during index writes.", "Confirm replica placement, then drain one worker in the test cluster while indexing known documents and serving searches.", "All primary shards remain available, every acknowledged document can be found after refresh and search latency meets the target."],
    recovery: [
      "Preserve the snapshot identifier, compatible Elasticsearch version, index templates, access policies and source replay position.",
      "Create replacement pools and storage. Restore the selected indexes into an isolated cluster with production writers paused.",
      "Replay later changes, compare document counts and run known searches under each tenant’s own identity.",
      "Redirect clients to the recovered indexes. Synchronize subsequent writes and verify aliases before switching back to the repaired cluster.",
    ],
    extra: "Add search data volumes, snapshot storage, repository operations, monitoring, any required search licence and temporary restore capacity.",
    scenario: { name: "Add a fourth search node", index: 1, value: 4, rationale: "Compare three remaining search nodes during maintenance with two in the baseline. This prices the reserved worker and OS disk. Check shard placement and price data volumes separately." },
  },
  "serverless-api": {
    security: [
      ["API entry", "Validate the access token and operation scope in API Management. Apply per-client quotas before forwarding requests.", "Use test tokens with an incorrect audience and a missing scope. Confirm neither reaches the Function."],
      ["Function identity", "Require the gateway’s service identity at the Function. Give the Function separate access to its host storage and only the required Cosmos DB container operations.", "Verify a direct call without gateway authorization fails and the Function cannot read a different application’s container."],
      ["Event delivery", "Scope the producer to Event Hubs Data Sender and consumer identities to receive access. Separate checkpoint storage from application data.", "Check the producer cannot read the stream and a consumer cannot publish replacement events."],
    ],
    audit: [
      ["Gateway requests", "Log the request ID, operation, validated client, response code and elapsed time. Exclude credentials and request bodies.", "Compare gateway throttles with Function invocation counts to find requests rejected before execution."],
      ["Function execution", "Record the invocation ID, business event ID, attempt number and publish outcome.", "Identify accepted IDs with no publish result. Check pending work before replaying a request."],
      ["Stream and database", "Track partition progress, publication errors, Cosmos DB request charges and throttled requests.", "Compare stalled checkpoints with database throttles. Confirm a repeated event leaves one business record."],
    ],
    governance: [
      ["API owner", "Version gateway policies, schemas and idempotency rules together.", "On each deployment, run contract tests with a previous client and archive the duplicate replay results."],
      ["Operations lead", "Define who can initiate replay and who approves changes to database throughput.", "Weekly, compare request volume, execution time and event fan-out with remaining monthly grants."],
    ],
    data: "Keep the durable event ID and processing state in Cosmos DB. If a write must lead to an event, store pending publication with the business update and reconcile incomplete sends. Retain a recoverable event history separately.",
    availability: ["The producer stops after committing a record but before confirming event publication.", "In a test environment, interrupt publication at this boundary, restart the publisher and resend the original event IDs.", "Every accepted ID reaches the consumer, each business effect occurs once and the pending publication count returns to zero."],
    recovery: [
      "Capture API and Function versions, consumer positions, the last confirmed business event and a restorable database point.",
      "Pause clients. Recover the database and host storage, recreate the stream and deploy the matching Function and gateway configuration.",
      "Replay the missing interval from retained events. Compare distinct business IDs with committed records and verify empty retry queues.",
      "Resume ingress gradually. Before failback, stop competing consumers, transfer new checkpoints and reconcile the final sequence.",
    ],
    extra: "Price the publication worker if separate, event archive, additional consumers, checkpoint transactions, database recovery copies and a second deployment.",
    scenario: { name: "Allow more database throughput for replay", index: 4, value: 1600, rationale: "Compare 1,600 RU/s with the starting 800 RU/s for a full month. Check actual request charges and partition distribution before choosing a temporary replay window." },
  },
  "iot-streaming": {
    security: [
      ["Device credentials", "Enroll each device with its own credential and a rotation record. Separate device registration from telemetry processing.", "Disable a test identity and confirm that another device in the same fleet can still publish."],
      ["Hub routing", "Give the IoT Hub routing identity send access to its Event Hub. Use a dedicated consumer group for the processing job.", "Verify that the route can publish but has no permission to change consumer groups or read the stream."],
      ["Output access", "Restrict the job’s output identities to the telemetry path and device state container. Filter device identifiers before analyst access.", "Write a sample reading and verify the analyst sees the approved fields without registry credentials."],
    ],
    audit: [
      ["IoT Hub", "Collect connection failures, route delivery failures, throttles and device registry changes.", "Compare reconnects by device cohort with certificate rotation times and the daily message count."],
      ["Stream Analytics", "Track input and output counts, watermark delay, late events and conversion errors by job.", "Compare a growing delay with Event Hubs throttles and streaming unit utilization before scaling."],
      ["Lake and device state", "Record device sequence ranges and batch counts alongside the lake output. Monitor Cosmos DB write errors.", "Compare the highest accepted sequence per test device with its current state and flag gaps or regressions."],
    ],
    governance: [
      ["Fleet operations", "Maintain a device owner, credential expiry date and offline buffering limit for each device class.", "Monthly, reconcile retired devices and verify the next rotation on an isolated cohort."],
      ["Data engineering", "Approve the event schema, acceptable lateness and rules for correcting stale device state.", "Before each fleet rollout, document payload size, daily IoT Hub quota and the fan-out or other sources behind the Event Hubs volume."],
    ],
    data: "Treat the lake as the history of accepted readings and Cosmos DB as the current device state. Preserve timestamps and sequence numbers in both. Retain a second copy of raw readings beyond the stream retention period.",
    availability: ["Buffered readings arrive out of order after a connectivity outage.", "Reconnect a test cohort at twice its normal rate. Mix delayed and duplicate sequence numbers into a known set of readings.", "No device moves back to an earlier sequence. Account for every test reading and measure p95 delay after the backlog clears."],
    recovery: [
      "Record device credentials and routing configuration securely. Identify the last complete lake interval and each device’s highest processed sequence.",
      "Restore ingestion endpoints, the stream query and its outputs. Rebuild the state container from a protected copy of accepted readings.",
      "Replay buffered readings through a separate test path and compare the final sequence and timestamp for every device in the cohort.",
      "Reconnect devices in groups. Before returning to the original path, reconcile late arrivals and stop the temporary writer.",
    ],
    extra: "Include device provisioning, edge buffers, additional hub capacity if required, archive replication, replay reads and a secondary ingestion path.",
    scenario: { name: "Process a reconnect backlog", index: 0, value: 12, rationale: "Compare twelve streaming units with six for continuous processing. Check query parallelism and partitions. This change leaves both hub quotas fixed." },
  },
  ecommerce: {
    security: [
      ["Shopping session", "Bind cart access to the authenticated shopper and expire the Redis session on sign-out.", "Confirm a different shopper cannot retrieve a saved cart by changing the cart identifier."],
      ["Checkout", "Calculate the final price from authoritative catalogue data. Give the checkout identity permission to commit orders through the approved SQL procedure.", "Change a test cart’s client-side total and verify the server recalculates the price."],
      ["Payment boundary", "Store the payment provider reference with the order. Keep card data out of AKS traces, SQL records and Redis.", "Trace a sandbox payment and confirm logs expose only the transaction reference and outcome."],
    ],
    audit: [
      ["Storefront", "Link the gateway transaction to the AKS request, session and checkout attempt using opaque identifiers.", "Separate blocked requests from checkout errors during a sale."],
      ["Cart and catalogue", "Collect Redis connection errors, evictions and catalogue read throttles.", "Compare abandoned checkouts with cache misses and slow product reads."],
      ["Order journal", "Record each purchase ID, payment reference, amount and SQL commit result.", "Flag successful payments with no committed order and repeated payment attempts against one purchase."],
    ],
    governance: [
      ["Commerce owner", "Assign approval for price changes, refunds and manual order repair.", "Daily, sign off exceptions between settled payments and the SQL journal."],
      ["Platform owner", "Keep checkout and catalogue scaling policies separate.", "Before a promotion, record the load test, rollback image and committed worker costs."],
    ],
    data: "Use SQL for order history and Cosmos DB for versioned product data. Keep carts disposable. Store product images under stable versioned names and retain a recoverable media inventory.",
    availability: ["Redis disconnects after a payment is authorized.", "Interrupt the test cache and retry a purchase with its original purchase ID and sandbox payment reference.", "Exactly one payment and one SQL order exist. The shopper can recover the receipt after signing in again."],
    recovery: [
      "Stop checkout and obtain the last settled payment report, order restore point and matching product versions.",
      "Recover SQL first. Restore catalogue records and images, deploy the storefront and start with empty session caches.",
      "Reconcile missing and duplicate payment references before admitting orders. Complete a sandbox purchase and refund.",
      "Reopen checkout in stages. Synchronize the order journal and repeat settlement checks before returning to the primary store.",
    ],
    extra: "Allow for payment services, database backup retention, media replication, image registry, alternate ingress and a regional checkout deployment.",
    scenario: { name: "Keep checkout capacity during maintenance", index: 1, value: 8, rationale: "Eight reserved workers leave six when two drain. Compare the additional commitment and OS disks before assuming the database, cache and gateway can absorb the same peak." },
  },
  "web-postgres": {
    security: [
      ["Web endpoint", "Terminate TLS on the application servers behind the load balancer. Keep administration on a separate management path.", "Check both backends present the expected hostname and certificate after rotation."],
      ["Database connection", "Use a private network path to Flexible Server and require certificate validation in the connection pool.", "Confirm private DNS resolves on each VM and an unapproved subnet cannot open a database session."],
      ["Database roles", "Separate the application login, schema owner and read-only reporting role.", "Run a permitted data update, then confirm the application role cannot alter a table."],
    ],
    audit: [
      ["Load balancer", "Record health probe status and backend availability alongside application request counts.", "Compare probe failures with the instance that handled the last failed page request."],
      ["Connection pool", "Track open connections, acquisition wait, retry count and transaction duration by app instance.", "Identify whether a slow request waited for a connection or an executing query."],
      ["PostgreSQL", "Collect failed logins, lock waits, slow query fingerprints and selected role changes.", "Correlate a latency spike with blocking sessions or a release change without retaining customer parameters."],
    ],
    governance: [
      ["Database owner", "Approve schema migrations, connection limits and retention settings.", "For each release, retain migration timings, lock impact and rollback results."],
      ["Web operations", "Set an aggregate connection budget across all app instances.", "Before scaling, compare the total pool limit with available database connections and reserve space for operators."],
    ],
    data: "Treat the VM data disks as local to each worker. Persist shared application records in PostgreSQL and inventory any uploads that need independent backup. Verify the selected restore window on Flexible Server.",
    availability: ["An application VM fails while holding pooled database sessions.", "Drain one backend during a read and write test. Watch the surviving pool for exhaustion and inspect incomplete requests.", "The healthy backend serves the test load within the page latency target. Every acknowledged transaction is present once."],
    recovery: [
      "Select the last known good restore time. For a regional outage, confirm a recovery copy is available outside the failed region.",
      "Restore to a separate PostgreSQL server. Recover required files, recreate network access and configure the replacement endpoint.",
      "Validate extensions, roles and schema version, then compare recent transaction IDs and run a test write.",
      "Drain connections before switching writers. Synchronize subsequent changes and recycle all connection pools during failback.",
    ],
    extra: "Add PostgreSQL data and backup storage, an HA standby if selected, monitoring, regional restore capacity and load balancer processing.",
    scenario: { name: "Retain two web workers during a drain", index: 0, value: 3, rationale: "Price one additional Linux VM and a 256 GiB data disk. Check the combined connection pool against the existing four-vCore server. Database standby costs are separate." },
  },
  "aks-prod": {
    security: [
      ["Cluster administration", "Use Entra groups with scoped Kubernetes permissions. Separate node pool operations from application deployment.", "Verify the release identity can update its deployment but cannot grant cluster-wide permissions."],
      ["Service identity", "Bind each service account to its own workload identity. Restrict cache traffic to the application namespace and require TLS.", "Check a different namespace cannot read the application’s Redis keys."],
      ["Persistent data", "Restrict privileged pods and control who can create, mount and delete volume claims.", "Verify a test deployment cannot bind a claim belonging to another namespace."],
    ],
    audit: [
      ["Control plane", "Export AKS audit events for changes to roles, service accounts, deployments and volume claims.", "Match a deleted claim to the requesting identity and release record."],
      ["Scheduling", "Record eviction events, pending pods, disruption budget status and volume attachment errors.", "Identify which scheduling or storage constraint delays a drain."],
      ["Managed Redis", "Track cache connection failures, memory pressure, evictions and reconnect attempts.", "Compare reconnect spikes with downstream load as applications repopulate the cache."],
    ],
    governance: [
      ["Platform engineering", "Define upgrade windows, surge limits and separate capacity targets for system and user pools.", "At each upgrade, capture available subnet addresses, regional quota and completed drain times."],
      ["Service owners", "Classify each volume by durability and approve its reclaim policy.", "Quarterly, compare claim inventory with disk invoices and demonstrate a restore for a stateful workload."],
    ],
    data: "Store application state on named persistent claims and maintain application-consistent backups. Check the topology of each LRS disk before rescheduling a pod. Define how Redis contents can be rebuilt.",
    availability: ["A user node hosting a stateful pod enters maintenance.", "Drain it in a test cluster with normal disruption budgets and a compatible replacement node. Verify the old volume attachment is released.", "The replacement pod reads the last committed record, serves traffic within the agreed time and leaves no conflicting writer."],
    recovery: [
      "Preserve signed image digests, manifests, identity mappings, claim definitions and the most recent consistent volume backup.",
      "Rebuild the cluster and identities. Restore volumes and bind claims before starting application writers.",
      "Validate stored records, rebuild cache entries and test a request through the recovery ingress.",
      "Shift clients gradually. Before returning, quiesce writers and replicate the latest durable state to the restored primary volumes.",
    ],
    extra: "Budget for ingress, registry replication, disk backups, temporary upgrade nodes, control plane logging and recovery cluster capacity.",
    scenario: { name: "Provide one spare user node", index: 0, value: 5, rationale: "Compare five continuously running user nodes with four, including the extra OS disk. A spare must match the volume’s placement and have sufficient allocatable resources." },
  },
  "data-platform": {
    security: [
      ["Cassandra access", "Limit client network access to application and export subnets. Separate CQL reader, writer and schema management roles.", "Check that the export role can read an approved table but cannot change its schema."],
      ["Lake publication", "Stage exports under a restricted path. Grant analysts access only after sensitive columns have been removed.", "Use a test record to show that a restricted field stays out of the published dataset."],
      ["Recovery transfer", "Restrict the copy identity to the approved source and destination. Keep retention and deletion permissions separate.", "Verify a sample copy arrives in the approved location and cannot overwrite a protected recovery point."],
    ],
    audit: [
      ["Cassandra nodes", "Collect read and write latency, timeouts, pending compactions and disk utilization by worker.", "Compare an affected keyspace with partition sizes and repair activity before resizing."],
      ["Export jobs", "Write a manifest containing the schema version, partition range, row count and checksum for each completed batch.", "Identify incomplete ranges before exposing the next lake partition."],
      ["Recovery copies", "Record completed transfers, destination checksums, bytes copied and the age of the last verified backup.", "Compare copy failures with the restore point available in the recovery region."],
    ],
    governance: [
      ["Data owner", "Approve replication settings, export columns and permitted recovery locations by keyspace.", "For each schema change, retain a compatibility test and revised data classification."],
      ["Database operations", "Schedule repairs, backup verification and disk capacity reviews.", "Weekly, compare utilization across workers and record any partition that needs redistribution."],
    ],
    data: "Keep source schema, replication settings and restorable Cassandra backups with their own retention schedule. A transformed lake export may omit operational columns. Verify a destination copy exists before counting it as recoverable.",
    availability: ["A Cassandra worker becomes unavailable during an export.", "Check the replication factor and requested consistency first. In a test cluster, isolate one worker and exercise reads and writes across representative partitions.", "Operations meet their chosen consistency level, acknowledged writes survive repair and the export manifest has no missing ranges."],
    recovery: [
      "Pause publication, identify the last consistent backup and preserve the manifest and any replayable changes.",
      "Provision a compatible recovery target, restore keyspaces using the supported procedure and apply changes since the backup.",
      "Verify partition counts and checksums, run an application query and compare elapsed time with the recovery target.",
      "Redirect the application and restart exports at a verified boundary. Synchronize changed partitions before moving writes back.",
    ],
    extra: "The inter-region meter covers transfer. Price the destination, restore cluster, backup operations, export runtime and return traffic independently.",
    scenario: { name: "Move a full lake-sized recovery copy", index: 2, value: 5000, rationale: "Increase the monthly transfer from the primary to the recovery region from 1,000 to 5,000 GB. This is a transfer allowance only. Verify actual backup size and price storage at the destination." },
  },
  "private-app": {
    security: [
      ["Application Gateway", "Preserve the backend hostname for TLS and configure an HTTPS probe through the App Service private endpoint.", "Verify a healthy gateway probe, then confirm an ordinary internet client cannot reach the app origin directly."],
      ["Private DNS", "Keep App Service outbound virtual network integration separate from inbound Private Link. Link DNS zones for the app, SQL and vault to the networks that resolve them.", "Resolve the app from the gateway network and SQL and Key Vault from a worker. Check the returned private addresses."],
      ["Secret access", "Grant the app identity access to required secrets only. Keep certificate renewal rights separate from SQL application permissions.", "Rotate a test secret and verify the app loads the new version while an unrelated identity is denied."],
    ],
    audit: [
      ["Gateway and WAF", "Send access and firewall decisions to the workspace with the transaction ID and backend result.", "Correlate a failed request with probe status, certificate errors and WAF decisions."],
      ["Application workers", "Collect instance restarts, application exceptions and SQL dependency timings by release.", "Compare failures on one worker with failures shared across all workers."],
      ["Vault and SQL", "Enable Key Vault audit events and SQL auditing for privileged actions.", "Match secret access to the managed identity and correlate permission changes with deployment records."],
    ],
    governance: [
      ["Connectivity team", "Review private endpoint approvals, DNS links and exceptions to public access restrictions.", "At every network change, retain private resolution tests and the result of an external origin check."],
      ["Application operations", "Assign owners for listener certificates, secret rotation and deployment rollback.", "Monthly, review expiry dates and confirm the prior release remains deployable."],
    ],
    data: "Keep persistent business records in SQL and treat worker-local files as temporary. Retain application packages, configuration references and recoverable secrets independently of the database.",
    availability: ["An unhealthy App Service instance fails its application health check.", "Enable a meaningful health endpoint and simulate a failed dependency on one test instance. Watch traffic shift to healthy workers.", "The remaining instances sustain the agreed response time and serve a complete authenticated SQL transaction."],
    recovery: [
      "Inventory the SQL recovery point, vault recovery options, private endpoint approvals, DNS records and trusted certificates.",
      "Recover SQL and required secrets. Rebuild the plan, app, network integration and private endpoints in the recovery network.",
      "Verify DNS and TLS from the gateway, then perform a test read and write under the replacement app identity.",
      "Move the public hostname only after the gateway is healthy. Reconcile SQL changes and drain the recovery endpoint before switching back.",
    ],
    extra: "Include DNS zones and queries, Private Link processing, SQL storage and backup, recovery certificates and a second regional application path.",
    scenario: { name: "Keep three workers during maintenance", index: 0, value: 4, rationale: "Price a fourth Linux P1v3 worker. Confirm the plan can place the instances as intended. The gateway and SQL configuration stay unchanged." },
  },
  "tenant-gateway": {
    security: [
      ["Tenant authentication", "Validate token issuer, audience and app authorization. Map the validated principal to an onboarded customer before setting the quota key.", "Send a test request with a different customer header. Confirm the original entitlement and quota still apply."],
      ["Model access", "Use the API Management identity to invoke approved model deployments. Reject unapproved model names and restrict direct backend access.", "Verify that a customer can call the permitted operation through the gateway but cannot invoke another deployment."],
      ["Usage isolation", "Keep prompts and completions out of billing records. Publish per-tenant usage extracts under separate access policies.", "Confirm a reviewer for one customer cannot enumerate another customer’s exports."],
    ],
    audit: [
      ["Gateway policy", "Capture a pseudonymous customer key, request ID, policy revision, decision and response status.", "Distinguish a tenant quota rejection from upstream provider throttling."],
      ["Model usage", "Record deployment, input tokens, output tokens and retry attempts for each response with usage data.", "Mark missing usage for reconciliation and compare the hourly aggregate with provider metrics."],
      ["Usage exports", "Keep export window, record count, checksum, access events and correction history.", "Check that a rerun does not allocate the same request twice or erase an earlier disputed record."],
    ],
    governance: [
      ["Tenant operations", "Require approval for model access, geography, token limits and exceptions for each customer.", "On onboarding and renewal, retain the entitlement mapping and a cross-tenant isolation test."],
      ["FinOps", "Define how fixed gateway costs and shared usage are allocated. Document how retries and incomplete records are handled.", "At month end, reconcile totals against the provider invoice before releasing customer statements."],
    ],
    data: "Keep tenant mappings and policies versioned separately from usage exports. Preserve the original event window and correction history in protected storage. Keep customer content out of the recovery dataset.",
    availability: ["One customer reaches its allowance while others continue using the same model route.", "Exercise two test tenants concurrently. Increase the first tenant’s usage until its policy limits requests.", "Only the intended tenant is limited by that policy. The second retains its latency target and all accepted calls are attributed correctly."],
    recovery: [
      "Freeze usage settlement. Preserve approved policy versions, customer mappings, export checkpoints and the last reconciled interval.",
      "Deploy a replacement gateway and approved model route. Reapply identity grants, quotas and diagnostic destinations before opening access.",
      "Run two isolated tenant requests. Check token attribution and reconcile any overlap with the previous billing interval.",
      "Resume customers in groups. Reconcile quota state and remove overlapping exports before directing requests back to the primary route.",
    ],
    extra: "Budget for additional gateway units, alternate model capacity, private connectivity, export jobs, archive reads and longer dispute retention.",
    scenario: { name: "Double the audit ingestion budget", index: 2, value: 100, rationale: "Compare 100 GB with 50 GB of monthly log ingestion for detailed customer reconciliation. Gateway capacity, model tokens and archived bytes remain fixed." },
  },
  "sql-ag": {
    security: [
      ["Listener access", "Allow the application subnet to reach the listener’s SQL port. Require encrypted connections with a certificate valid for the listener name.", "Connect through the multi-subnet listener after a planned role change and check certificate validation on the new primary."],
      ["Replica channel", "Restrict the database mirroring endpoint to replica peers. Separate cluster administration from SQL service accounts.", "Verify replication resumes on the approved channel and the application identity cannot alter the availability group."],
      ["Backup custody", "Limit the backup writer to its intended storage scope. Keep independent copies of encryption keys and restore certificates under separate custody.", "Restore a sample encrypted backup with the recovery identity and verify ordinary application users cannot read backup files."],
    ],
    audit: [
      ["Cluster events", "Retain Windows failover cluster membership, quorum and witness events with UTC timestamps.", "Reconstruct which nodes held quorum when a role moved."],
      ["Availability group", "Collect replica synchronization state, log send and redo queues, and role transitions.", "Compare queue growth with commit latency and disk pressure before approving a planned switch."],
      ["SQL audit and backup history", "Capture privileged logins, backup completion, restore activity and the latest log sequence number on each replica.", "Detect breaks in the backup chain following a primary change and reconcile jobs across both hosts."],
    ],
    governance: [
      ["Database administrator", "Define the quorum model, witness placement, preferred backup replica and criteria for authorizing a failover.", "Before maintenance, retain replica health checks, listener reconnection results and a signed return plan."],
      ["Licensing owner", "Review SQL Server edition, passive replica use and the entitlement attached to each VM.", "At each role or usage change, record licence evidence and update the cost allocation."],
    ],
    data: "Maintain a recoverable chain of full and transaction log backups, plus differentials if used. Back up logins, jobs and encryption material separately. Cool ZRS protects against local zone failure within one region.",
    availability: ["The primary SQL VM becomes unavailable.", "Check quorum and synchronization, then perform a planned failover to a synchronized synchronous-commit replica. Time client reconnection through the listener.", "One writable primary remains, all acknowledged test transactions are present and clients reconnect within the agreed window."],
    recovery: [
      "Fence the old primary. Determine the last common recoverable point from the off-region backup chain and document any expected loss.",
      "Restore certificates, full backup, applicable differential and subsequent logs in sequence. Recreate logins, jobs and the recovery listener.",
      "Check database consistency, reconcile transaction IDs and confirm the application connects with its normal identity.",
      "Rebuild replication toward the original site. Wait for synchronization and quorum readiness before a controlled switchback and a new backup.",
    ],
    extra: "Price SQL licensing, Windows OS disks, directory services, witness, off-region copies, restore reads and the recovery VMs.",
    scenario: { name: "Retain another backup generation", index: 0, value: 4, rationale: "Compare 4 TB with 2 TB of Cool ZRS capacity if another backup generation consumes 2 TB. This leaves restore transactions, network transfer and regional copies outside the estimate." },
  },
  "blob-delivery": {
    security: [
      ["Image publication", "Give the publishing job write access to its product container and separate staging from published assets.", "Verify an unapproved image cannot be referenced by the customer catalogue."],
      ["Download links", "Disable anonymous blob access. Issue short-lived, read-only user delegation SAS links over HTTPS for the requested object.", "Confirm a test link expires and cannot read a neighbouring blob or list the container."],
      ["Storage administration", "Separate rights to issue delegation keys, change retention and delete versions. Remove signed query strings from application logs.", "Review a sample download trace for credentials and confirm the publisher cannot change storage policy."],
    ],
    audit: [
      ["Blob reads", "Collect operation, response code, bytes returned and authentication type for image downloads.", "Compare failed requests with object publication times and link expiry."],
      ["Publishing history", "Keep product identifier, immutable object name, checksum, publishing identity and catalogue revision.", "Match a stale or incorrect image to the last successful publication."],
      ["Network usage", "Track delivered bytes, request counts and transfer costs by reporting period.", "Check whether a jump in egress reflects larger assets, repeated downloads or unexpected access."],
    ],
    governance: [
      ["Catalogue owner", "Approve image rights, replacement windows and removal requests.", "At publication, preserve the approved checksum and test a rollback to the previous image."],
      ["Storage owner", "Define version expiry, soft-delete retention and access log retention separately.", "Monthly, reconcile live and retained bytes, including obsolete images still referenced by the catalogue."],
    ],
    data: "Keep original approved images, derived versions and a manifest mapping each product to its current object. Protect a copy outside the Hot LRS account and test retrieval of an earlier version.",
    availability: ["A product page references an image that is temporarily unavailable.", "Simulate a missing object during a catalogue update. Verify clients use a safe fallback and limit retries.", "The page remains usable, a missing-image alert identifies the correct object and the next valid version loads without repeated failures."],
    recovery: [
      "Freeze publishing and select a consistent image manifest and recovery copy.",
      "Restore approved objects and access settings to the replacement account. Recreate the link issuer’s scoped permissions.",
      "Compare hashes, test authorized reads and confirm removed products stay inaccessible.",
      "Publish the new endpoint and reissue links. Synchronize subsequent uploads before returning to the original account.",
    ],
    extra: "Add read and write operations, previous versions, off-account copies, link issuance, optional CDN service and recovery traffic.",
    scenario: { name: "Allow an extra catalogue download", index: 1, value: 7000, rationale: "Add 2,000 GB of internet egress if customers fetch the entire 2 TB catalogue once more after recovery. This excludes server-to-server copy charges." },
  },
  "event-archive": {
    security: [
      ["Publisher boundary", "Assign each application a distinct send identity scoped to its Event Hub. Validate the event schema before publication.", "Confirm a test publisher can send an approved event but cannot inspect another producer’s stream."],
      ["Processing job", "Give the Stream Analytics job a dedicated consumer group, receive permission and access only to its output path.", "Verify the job can resume processing without authority to change namespace settings."],
      ["Archive readers", "Separate access to raw events and filtered datasets. Require approval before a replay process can write to downstream systems.", "Read a sample archive using the analytics role and confirm restricted raw fields are unavailable."],
    ],
    audit: [
      ["Event Hubs", "Collect incoming messages and bytes, throttled requests and service errors.", "Match a drop in archived records to producer acknowledgements and Event Hubs throttling."],
      ["Stream Analytics", "Monitor watermark delay, input conversion errors, output errors and processing utilization.", "Identify the first affected partition and schema revision when records stop arriving."],
      ["Archive manifest", "Record time range, partition, event count and checksum for each finalized batch.", "Detect overlapping ranges and compare distinct event IDs before approving a replay."],
    ],
    governance: [
      ["Event owner", "Version schema and partition key rules. Define a stable event ID and handling for late records.", "For each schema revision, replay a previous batch and store the compatibility results."],
      ["Records manager", "Approve retention by event class and document who may suspend expiry.", "Quarterly, test retrieval and verify that expired batches outside legal holds are removed."],
    ],
    data: "Preserve original event IDs, timestamps, payloads and schema versions in the archive. If the query transforms events, maintain a separate raw output. Keep replay history outside the Event Hubs retention window.",
    availability: ["The archive writer pauses while publishers continue sending.", "Pause the test output briefly, track the oldest unprocessed event, then restart before the retention window expires.", "The job catches up within the agreed interval and the archive contains every expected event ID after deduplication."],
    recovery: [
      "Save the final verified partition ranges and identify protected raw files that span the missing window.",
      "Recreate the hub, processing query and storage permissions. Replay into an isolated output path using the matching schema.",
      "Compare counts, hashes and distinct IDs for each partition. Resolve gaps before exposing repaired batches.",
      "Resume live writes at the agreed boundary. Reconcile overlapping ranges before restoring the original processing path.",
    ],
    extra: "Allow for a raw capture path if needed, archive replication, storage transactions, verification reads, replay throughput and query services.",
    scenario: { name: "Keep another 10 TB replay window", index: 2, value: 20, rationale: "Compare 20 TB with 10 TB of Hot LRS storage for an additional batch of retained events. Hub retention and processing capacity do not change." },
  },
};
