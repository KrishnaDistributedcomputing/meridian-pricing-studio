import type { Runbook } from "./types";

export const platformBooks: Record<string, Runbook> = {
  "landing-zone": {
    security: [
      ["Hub administration", "Use privileged groups for Bastion sessions and a separate role for changes to routes and peering.", "Check that a spoke operator can manage its VMs without editing the hub."],
      ["Branch ingress", "Allow each site only its assigned source prefixes and destination ports. Route replies through the same firewall.", "Test one permitted and one prohibited branch flow and inspect both return paths."],
      ["Secrets and protection", "Scope Key Vault access to individual workloads. Inventory covered virtual networks and Defender enrollment separately.", "Confirm the test identity cannot read another spoke’s secret and check every server against the protection list."],
    ],
    audit: [
      ["VPN Gateway", "Send tunnel and route diagnostics to central logging.", "Compare a tunnel change with branch reachability and advertised prefixes."],
      ["Azure Firewall", "Enable network and application rule logs with policy and rule identifiers.", "Trace a denied connection to a specific rule and check for a matching policy deployment."],
      ["Administrative activity", "Capture role grants, peering changes and vault audit events outside the workload subscription.", "Investigate changes to forwarding or secret access without a matching approval."],
    ],
    governance: [
      ["Network owner", "Maintain a prefix register, approved traffic matrix and named exception owners.", "At every spoke onboarding, retain route checks and an expiry date for temporary rules."],
      ["Security operations", "Compare network coverage, Defender inventory and log collection against the asset register.", "Monthly, assign a remediation owner to each uncovered asset or silent log source."],
    ],
    data: "Store reviewed route tables, firewall policy and DNS records in version control. Keep recovery credentials in a separately administered vault. Preserve exported incident evidence outside the hub.",
    availability: ["A site loses its primary tunnel.", "In a lab, withdraw one approved path and trace requests over the alternate connection if provisioned.", "Record interruption time and verify all allowed probes still cross inspection. If the site has no alternate path, record the outage as an open dependency."],
    recovery: [
      "Reserve nonoverlapping recovery prefixes and document both sites’ peer addresses and approved routes.",
      "Deploy inspection, DNS, VPN and management access in the recovery hub before attaching spokes.",
      "Run a connection matrix from each site and confirm that denied probes appear in the recovery workspace.",
      "Restore original route preferences one site at a time. Retire temporary peerings after checking for asymmetric paths.",
    ],
    extra: "Estimate recovery gateway and firewall hours, public IPs, peering traffic, DNS and archive retention separately.",
    scenario: { name: "Double diagnostic ingestion", index: 2, value: 600, rationale: "Price 600 GB of monthly logs during a spoke rollout. Retention and export are separate charges." },
  },
  avd: {
    security: [
      ["Desktop entitlement", "Assign an Entra group to the published desktop and pilot Conditional Access with multifactor authentication.", "Compare the feeds of an entitled user and a user removed from the group."],
      ["Host access", "Keep internet RDP closed. Restrict Bastion access to the support group and set device redirection by business need.", "Test clipboard and drive policies inside a standard session and review the host’s inbound rules."],
      ["Profile isolation", "Enable supported identity-based SMB access to Azure Files and limit each user to their own FSLogix container.", "Reconnect to a second host. Confirm the correct profile mounts and another user’s folder is inaccessible."],
    ],
    audit: [
      ["Entra sign-ins", "Collect policy outcomes, device state and failed attempts.", "Match a denied launch to the user, device and UTC sign-in window."],
      ["AVD diagnostics", "Enable host pool, workspace and application group diagnostics.", "Join connection failures to checkpoints and errors by correlation ID."],
      ["Profile attachment", "Collect FSLogix events and Azure Files latency and throttling metrics.", "Compare slow desktop launches with profile lock events and storage pressure."],
    ],
    governance: [
      ["Workplace engineering", "Release signed host images through a pilot ring with a documented rollback image.", "At each release, retain app launch, profile and sign-in timings."],
      ["Access owner", "Review desktop assignments, eligible licensing and administrative rights separately.", "Monthly, reconcile group membership and licensed users against active sessions."],
    ],
    data: "Treat session hosts as replaceable. Back up Azure Files profile containers and their permissions. Hot ZRS protects against local infrastructure failures but cannot undo an accidental profile deletion.",
    availability: ["One host stops accepting connections at peak.", "Drain one lab host and replay 100 sign-ins across the rest of the pool at five sessions per host.", "Require 100 available seats, no temporary profiles and a sign-in p95 below 30 seconds. The starting pool leaves only 95 seats after one host is lost."],
    recovery: [
      "Export application assignments, image versions and host configuration. Record the newest recoverable profile backup.",
      "Fence writes to the original share and restore a sample of profiles to an isolated share accessible to replacement hosts.",
      "Have pilot users verify profile settings, app access and file permissions before publishing the replacement desktop.",
      "Drain recovery sessions, reconcile profile changes and reopen the original pool only after checking exclusive profile access.",
    ],
    extra: "Add profile backup and transactions, private endpoints, OS disks, application entitlements and any regional standby. This is a single pool.",
    scenario: { name: "Cover one unavailable host", index: 0, value: 21, rationale: "At five users per host, 21 hosts leave 100 seats after one host fails. This prices one more reserved host, without changing the share." },
  },
  "canada-dr": {
    security: [
      ["Regional identities", "Give each app tier its own identity and map both to the required SQL permissions.", "Test a permitted read in the recovery region and deny schema changes by the application."],
      ["Traffic cutover", "Restrict routing changes to the incident team. Limit database access to approved application paths in both regions.", "Verify each application resolves its intended database endpoint and rejects requests from an unapproved subnet."],
      ["Promotion authority", "Require explicit approval for forced promotion and document who can stop writes in the old region.", "Run a tabletop decision using an observed replication gap and the business loss limit."],
    ],
    audit: [
      ["SQL replication", "Sample link state, replication lag and the last successful business transaction in UTC.", "Compare lag against the five-minute planning target and inspect secondary resource pressure."],
      ["Routing changes", "Retain DNS or traffic policy edits, health probe results and the incident change ID.", "Identify the last request routed to the primary region and the first successful request in the recovery region."],
      ["SQL auditing", "Capture failed connections, privileged operations and changes to database permissions.", "Investigate login failures after role reversal using the originating app identity."],
    ],
    governance: [
      ["Continuity lead", "Maintain cutover authority, client notification steps and recovery objectives.", "Quarterly, record actual outage duration and any missing transaction IDs."],
      ["Database owner", "Review the smaller replica under representative writes and verify scale-up approvals.", "Monthly, retain peak lag, resource usage and a decision on standby capacity."],
    ],
    data: "Geo-replication is asynchronous. Keep recoverable SQL backups for logical corruption and inventory any state stored on the primary VM disks separately from the database.",
    availability: ["The primary app tier loses a server.", "Take one test VM out of rotation while the remaining VM handles a mixed read and write workload.", "Require each acknowledged order to appear once. Record response time and saturation before deciding whether to route away."],
    recovery: [
      "Check replica health and write lag. Stop primary writes where possible and obtain approval for any potential data loss.",
      "Promote the standby database, verify the new write endpoint and route a small cohort to the standby app.",
      "Compare the last confirmed records with the transaction journal. Measure against the 30-minute recovery and five-minute data loss targets.",
      "Reestablish replication to the original primary region, wait for synchronization and schedule a planned reverse cutover.",
    ],
    extra: "Allow for traffic management, standby storage, SQL scale-up, recovery testing and transfer beyond measured billable traffic.",
    scenario: { name: "Add standby app capacity", index: 0, value: 3, rationale: "A third VM in the recovery region provides headroom while one standby host is unavailable. The two-vCore standby database still needs its own load test." },
  },
  "windows-migration": {
    security: [
      ["Directory integration", "Map existing domain groups and service accounts before moving workloads. Restrict domain administration to dedicated operators.", "Compare pilot group membership and name resolution before and after migration."],
      ["Administration", "Use Bastion for management and separate application, directory, file and SQL subnets.", "Check that the user network can reach the business app without direct administrative access to the servers."],
      ["Business permissions", "Preserve NTFS permissions and scope the app service identity to required SQL procedures.", "Use an approved and a restricted employee to check a document read and a database transaction."],
    ],
    audit: [
      ["Windows Security", "Collect successful and failed logons and privileged group changes from both domain controllers.", "Trace unexpected sign-in failures to their source server and migration step."],
      ["File access", "Enable targeted object auditing on sensitive folders and capture share permission changes.", "Compare denied access after cutover with the source permission export."],
      ["SQL Server", "Capture privileged changes in SQL Server Audit and record application transaction IDs.", "Reconcile the last source commit and the first target commit against the migration journal."],
    ],
    governance: [
      ["Migration lead", "Record each server dependency, owner, cutover order and last reversible step.", "Before each wave, collect business approval and the timed rollback result."],
      ["Licensing owner", "Validate Windows benefit rights and SQL licensing independently of VM pricing.", "At cutover and source retirement, retain entitlement and overlap records."],
    ],
    data: "Preserve a consistent SQL backup chain, file data with security descriptors and a supported directory recovery copy. Keep the original systems read-only through acceptance.",
    availability: ["An app VM fails during the migration pilot.", "Remove one app VM from service and repeat a representative workflow through the remaining servers.", "Require successful sign-in, file retrieval and a single committed test transaction. The single SQL VM remains a separate outage risk."],
    recovery: [
      "Freeze source writes, record the final SQL log backup and copy the final file changes with permissions.",
      "Recover directory and DNS dependencies first, then restore file services and SQL before enabling the target app.",
      "Compare file counts, ACL samples and SQL totals. Obtain business sign-off before allowing normal writes.",
      "If rollback is invoked, stop target writes, reconcile target-only changes and restore source routing within the agreed window.",
    ],
    extra: "Price SQL licensing, backup retention, migration appliances, dual running and a database replica independently.",
    scenario: { name: "Keep a spare app server", index: 0, value: 7, rationale: "Compare a seven-server application tier with the starting six. The additional VM includes its P10 disk and Defender coverage." },
  },
  "backup-archive": {
    security: [
      ["Backup writers", "Give the ingestion identity access only to its backup destination. Place retention administration under separate control.", "Verify a test writer cannot alter retention rules or erase a protected recovery point."],
      ["Restore access", "Use an approved recovery identity and an isolated destination for restored objects.", "Confirm only the assigned reviewers can read a recovered sample."],
      ["Key custody", "Separate vault key administration from data restore. Track key versions required by retained copies when using customer-managed keys.", "Prove a historical sample can still be decrypted before retiring any key version."],
    ],
    audit: [
      ["Copy manifests", "Retain source version, destination, completion time, byte count and checksum for each backup set.", "Alert on missing files or a completed copy whose manifest differs from the source."],
      ["Storage diagnostics", "Capture read, write and delete operations with caller identity where available.", "Review unusual bulk retrievals, tier changes and attempted deletes outside retention windows."],
      ["Vault and policy", "Record key lifecycle operations and changes to storage protection settings.", "Match each key disablement or policy change to an approved retention action."],
    ],
    governance: [
      ["Records owner", "Approve classification, legal holds and destruction rules by backup set.", "Before lifecycle changes, retain a dry-run inventory of affected objects."],
      ["Recovery operator", "Track recovery time by object size, tier and priority.", "Quarterly, publish sample restore timings, checksums and retrieval costs."],
    ],
    data: "Cool and Archive LRS copies remain local to their location. The independent Cool GRS copy protects only the objects written to it. GRS does not provide routine reads from its secondary endpoint.",
    availability: ["The recent backup container is unavailable.", "Block the test restore job’s access to that container and select the same version from the independent Cool copy.", "Verify every sample checksum and measure against the one-hour online restore target. Record any missing version."],
    recovery: [
      "Identify a trustworthy manifest and the last complete independent copy. Check availability of its account and encryption keys.",
      "Restore online blobs first. For available archive objects, start rehydration to an online tier and monitor completion.",
      "Compare restored hashes, object counts and read permissions. Time the archive sample against the proposed 24-hour objective.",
      "Resume scheduled copies only after the primary is safe. Reconcile missed backup windows and verify redundancy settings.",
    ],
    extra: "Add retrieval, rehydration, early deletion, write operations, backup software and any remote protection for archive-only objects.",
    scenario: { name: "Extend the geo copy", index: 2, value: 100, rationale: "Price 100 TB of independent Cool GRS capacity for another 50 TB of critical versions. This changes stored volume only." },
  },
  "sap-hana": {
    security: [
      ["Web Dispatcher", "Terminate approved client traffic on the SAP entry tier. Limit forwarding to registered application listeners.", "Confirm a standard client cannot reach HANA or the cluster management network."],
      ["Privileged operations", "Separate SAP Basis roles, OS support and database administration. Limit cluster changes to authorized maintainers.", "Check that an application operator can inspect health without initiating a database takeover."],
      ["HANA and backups", "Restrict replication endpoints to approved peers. Give the backup identity only the required destination access.", "Verify a backup completes and an application account cannot browse backup files."],
    ],
    audit: [
      ["SAP Security Audit Log", "Collect privileged logons, user changes and sensitive transaction starts.", "Match access during a maintenance window to the approved operator and change."],
      ["Cluster events", "Retain fencing results, resource transitions and ASCS and ERS placement changes.", "Reconstruct the order of fencing and promotion when a service moves."],
      ["HANA monitoring", "Collect replication status, log backup gaps and database audit events.", "Compare the most recent recoverable log position with the last committed business document."],
    ],
    governance: [
      ["SAP Basis", "Approve certified VM, OS, database and storage combinations before deployment.", "At each upgrade, record vendor support checks and a tested rollback procedure."],
      ["Business process owner", "Define posting and reconciliation tests for month-end and normal operation.", "After each drill, sign off document counts, totals and elapsed recovery time."],
    ],
    data: "Protect data and log volumes, shared SAP files, backup catalogs and required keys together. Validate filesystem and cluster support for the shared volume. A disk count alone cannot establish that support.",
    availability: ["A HANA primary becomes unavailable.", "Use a supported cluster exercise on a test pair, verify fencing and let the application reconnect. Test central services separately.", "Require one writable primary, intact committed document totals and resumed test posting within the proposed 15 minutes."],
    recovery: [
      "Verify a remote catalog, full backup, complete log chain and compatible recovery compute.",
      "Isolate the failed system and recover HANA to the selected point. Restore shared files and start central services before application servers.",
      "Check enqueue behavior, batch jobs, interface queues and a controlled posting with the process owner.",
      "Rebuild replication toward the primary site and plan the return cutover only after confirming synchronization and one active writer.",
    ],
    extra: "Scope SAP and OS licenses, supported shared filesystems, remote backup copies, recovery VMs and cluster support separately.",
    scenario: { name: "Expand HANA backup retention", index: 2, value: 30, rationale: "Compare 30 TB of Cool LRS backup capacity with the 20 TB baseline. Longer local retention still requires a remote recovery copy." },
  },
  "hpc-batch": {
    security: [
      ["Job admission", "Authorize job submission per project and approve the render image before scheduling.", "Reject a test job with an unapproved image or another project’s input reference."],
      ["Worker identity", "Give workers temporary access to the assigned input and output containers. Keep scheduler credentials off compute nodes.", "Check a replacement worker can load its task without listing another project’s assets."],
      ["Output publication", "Write each attempt to a separate path and grant publication rights only to the validation job.", "Retry a completed frame and confirm that the approved output remains intact."],
    ],
    audit: [
      ["Task history", "Record frame ID, attempt, worker, lease expiry and checkpoint time in a durable job journal.", "Investigate frames claimed by two workers or abandoned beyond their lease."],
      ["Worker events", "Capture available Spot eviction notices, VM state changes and worker heartbeat loss.", "Compare evictions with retry counts and extra compute hours per completed frame."],
      ["Blob activity", "Log output writes and retain the validator’s checksum manifest.", "Identify incomplete outputs or writes that occurred after a task was accepted."],
    ],
    governance: [
      ["Compute operations", "Set the Spot quota request, retry ceiling and threshold for switching to regular capacity.", "Before each deadline, review queued frames, observed throughput and replacement availability."],
      ["Production manager", "Assign each job a project code and retention class.", "At job close, reconcile delivered frames, wasted compute and retained storage."],
    ],
    data: "Keep the job manifest and successful checkpoints outside worker disks. Separate reusable source assets from disposable scratch data. Copy accepted results elsewhere before removing the only recoverable inputs.",
    availability: ["Several Spot workers disappear during a render.", "Interrupt a test batch between checkpoints and let the scheduler reclaim expired tasks on available workers.", "Require one accepted output per frame and at most ten minutes of repeated work per affected task. Record queue delay separately."],
    recovery: [
      "Copy the renderer version, input assets, job journal and accepted output manifest to the recovery location.",
      "Recreate the scheduler pair and provision available workers. Restore checkpoints and enqueue unfinished frames only.",
      "Compare frame counts, output checksums and representative image quality against the accepted manifest.",
      "Stop new assignments in the recovery pool, reconcile in-flight attempts and transfer scheduling authority back once.",
    ],
    extra: "Price regular VM fallback, application licenses, checkpoint operations, cross-region copies and temporary overlap during retries.",
    scenario: { name: "Increase the render pool", index: 0, value: 50, rationale: "Price ten extra Spot workers at the selected hours for a larger queue. Availability and completion time still depend on capacity and evictions." },
  },
  "dev-test": {
    security: [
      ["Sandbox boundary", "Place lab resources in a separate subscription with no inherited production deployment rights.", "Verify the developer identity can manage its lab VM but cannot list production secrets."],
      ["Pipeline access", "Use a dedicated test deployment identity and namespace-scoped AKS permissions.", "Run a sample deployment and verify access to a different team’s namespace is denied."],
      ["Seed data", "Load sanitized SQL and blob fixtures from approved versions. Limit export rights to the data steward.", "Inspect a sample for live customer identifiers and confirm developers cannot replace the approved seed."],
    ],
    audit: [
      ["VM activity", "Collect start, stop and deallocation events with owner and expiry tags.", "Compare out-of-hours usage with approved exception windows."],
      ["Build and AKS history", "Link the commit and image digest to the pipeline execution and Kubernetes deployment event.", "Investigate a namespace change with no corresponding successful build."],
      ["Test SQL", "Capture privileged schema changes and record each seed refresh in the test harness.", "Compare a failed integration test with the expected schema and fixture versions."],
    ],
    governance: [
      ["Lab owner", "Enforce permitted VM families, a shutdown schedule and expiration tags.", "Daily, follow up on unapproved running VMs and expired environments."],
      ["Release engineering", "Version the cluster definition, seed data and rollback image alongside the application.", "Every release, retain a successful clean deployment and integration test report."],
    ],
    data: "Keep source, immutable build artifacts and seed manifests outside disposable environments. Preserve evidence for failed tests before deleting the namespace or resetting SQL.",
    availability: ["One test node is unavailable during a build.", "Drain a lab node during a sample deployment and observe pending pods and test retries.", "Verify the test workload becomes ready on the remaining nodes and the integration suite finishes with no missing cases."],
    recovery: [
      "Select a known-good build, infrastructure revision and sanitized fixture set.",
      "Recreate the sandbox network, agents and AKS workload, then provision SQL and reload the fixtures.",
      "Run a clean build and test deployment. Confirm the first build starts within the proposed ten minutes.",
      "Point the test pipeline back to the approved environment, archive the evidence and delete temporary resources.",
    ],
    extra: "Allow for registry and artifact storage, private connectivity, identity integration, SQL data storage and rebuild runs.",
    scenario: { name: "Maintain three test nodes during drains", index: 2, value: 4, rationale: "A fourth reserved AKS node leaves three available during a single-node drain. Check pod requests and disruption budgets before relying on that margin." },
  },
  "web-active-active": {
    security: [
      ["Regional edge", "Apply a reviewed WAF policy to both gateways and restrict AKS ingress to approved gateway paths.", "Compare the response to the same prohibited request at each edge and verify direct backend access is blocked."],
      ["Cluster identities", "Grant each workload identity only the Cosmos DB operations and container scopes it needs.", "Confirm the secondary workload can serve permitted records without administrative access."],
      ["Data locality", "Approve both data regions and configure clients for the intended read and write topology.", "Verify endpoint selection during a regional change and check that diagnostic exports stay in approved locations."],
    ],
    audit: [
      ["Gateway diagnostics", "Capture WAF actions, request IDs and backend health by region.", "Separate blocked requests from backend failures when regional error rates diverge."],
      ["AKS service telemetry", "Record regional request latency, replica readiness, pod restarts and scheduling failures.", "Compare pending pods with the surviving cluster’s resource requests during a drain."],
      ["Cosmos DB", "Track throttling, consumed request units and replication latency. Record application conflict decisions for multiple write regions.", "Trace a duplicate order ID across both regions and verify the chosen record."],
    ],
    governance: [
      ["Site reliability", "Define the health checks, drain thresholds and authority to change traffic weights.", "Every quarter, retain the measured success rate and peak capacity from both directions."],
      ["Data owner", "Approve the write-region configuration, consistency level and conflict rules.", "Before changing replication, record a concurrent write test and the resulting business state."],
    ],
    data: "Keep order identifiers stable across retries. Verify the account’s actual write configuration and backup policy. Regional copies can propagate logical deletions, so test an independent point-in-time restore where configured.",
    availability: ["One region stops accepting traffic.", "With global routing configured, drain the primary region at peak test load, then repeat in reverse after recovery.", "Target at least 99.9% successful requests during each exercise. Confirm one final order per submitted ID and inspect database throttling."],
    recovery: [
      "Confirm regional health, Cosmos DB write availability and the surviving cluster’s capacity before moving traffic.",
      "Withdraw the failed endpoint, direct clients to healthy services and follow the configured database failover policy.",
      "Reconcile acknowledged writes, inspect conflicts and compare both read paths after replication resumes.",
      "Restore a small traffic share first. Resume normal weights only after matching data, health and latency checks.",
    ],
    extra: "Include global routing, DNS, certificates, backup restoration and any increment in database throughput or gateway capacity.",
    scenario: { name: "Price full regional compute headroom", index: 0, value: 8, rationale: "Eight nodes in each region let one cluster retain the baseline combined node count after a regional loss. Verify WAF and Cosmos DB capacity separately." },
  },
  "enterprise-bom": {
    security: [
      ["Service boundaries", "Give APIs permission to publish work and workers permission to consume only their assigned queues.", "Check that the API cannot acknowledge a worker’s messages and one consumer cannot read another queue."],
      ["Data isolation", "Use separate SQL roles, Cassandra permissions and Redis identities. Limit search indexing to approved sources.", "Trace a test record through the worker, database and search result using restricted accounts."],
      ["Privileged access", "Route administration through Bastion and isolate the Windows management host from public ingress. Restrict vault access by service.", "Check that a support operator cannot retrieve worker secrets and reconcile actual Defender coverage with the budget."],
    ],
    audit: [
      ["Application and broker", "Track request ID, message ID, delivery count and acknowledgement time without collecting payloads.", "Match duplicate acknowledgements and stalled messages to worker restarts."],
      ["SQL and Cassandra", "Retain privileged database activity and collect Cassandra node health and query latency.", "Compare a delayed write with node pressure and SQL blocking in the same interval."],
      ["AKS and search", "Record cluster changes, unassigned search shards and indexing lag.", "Investigate missing search results by comparing the last indexed record with the durable event journal."],
    ],
    governance: [
      ["Platform owner", "Maintain an inventory of bundled and standalone disks, node pools, owners and protection plans.", "Monthly, reconcile disk resource IDs and protected server counts against the invoice."],
      ["Service owners", "Define queue retry limits, replay responsibilities and the authoritative store for each business object.", "At each schema release, retain the compatibility and replay test results."],
    ],
    data: "Document the authoritative SQL and Cassandra records and their consistent recovery points. Preserve queue positions and durable events. Recreate cache entries and search indexes from reconciled sources.",
    availability: ["A broker or consumer stops during peak traffic.", "Interrupt one test consumer, record queue growth and restart from the latest acknowledged message.", "Target API latency below 300 ms at p95 and a drained backlog within ten minutes, with no duplicate business updates."],
    recovery: [
      "Pause submissions, preserve undelivered work and record each store’s last consistent recovery point.",
      "Recover SQL, Cassandra and blob dependencies before restoring broker state and starting consumers in small batches.",
      "Reconcile record counts by business ID, rebuild search and warm Redis from approved sources.",
      "Stop recovery consumers before restoring primary subscriptions. Resume producers gradually and monitor queue age.",
    ],
    extra: "Add database backups, private ingress, recovery clusters, additional security coverage and restoration traffic after reconciling the disk inventory.",
    scenario: { name: "Increase backlog recovery capacity", index: 1, value: 8, rationale: "Price two additional reserved workers to drain queued work. Test whether the broker and databases can sustain the higher consumption rate." },
  },
  "branch-firewall": {
    security: [
      ["Site identity", "Maintain the approved peer and local address prefixes for every branch. Store tunnel secrets under restricted access.", "Match both ends of a pilot connection to the peer register and check for overlapping prefixes."],
      ["Inspection path", "Route approved branch traffic through the hub firewall in both directions. Limit each office to its published services.", "Verify a branch client can reach an authorized service while an unrelated spoke remains inaccessible."],
      ["Policy changes", "Separate VPN connection maintenance from firewall approval and restrict access to route tables.", "Confirm the branch operator can review tunnel health without modifying central inspection policy."],
    ],
    audit: [
      ["Tunnel diagnostics", "Collect connection state changes by gateway and remote peer.", "Compare the time of a disconnect with the branch router and carrier incident records."],
      ["Firewall rules", "Log rule collection, action, source, destination and port for network rules.", "Trace a failed transaction from the branch prefix to the specific deny or missing return route."],
      ["Routing and changes", "Track route updates, gateway configuration changes and policy deployments.", "Review an unexpected learned prefix or route withdrawal against the approved office change."],
    ],
    governance: [
      ["Branch connectivity", "Keep a register of site contacts, tunnels, address space and carrier escalation paths.", "At every office change, count connections above the included allowance and retain a reachability test."],
      ["Network security", "Assign one owner and expiry date to each temporary egress rule.", "Monthly, compare rule activity with approved destinations and remove obsolete access."],
    ],
    data: "Version the route tables, peer definitions and firewall rules independently of the gateway. Back up secrets through a protected process and restrict access to exported flow evidence.",
    availability: ["A branch carrier fails.", "In a test branch, disconnect the preferred circuit and observe whether an alternate tunnel and return path are available.", "Time the interruption and confirm allowed traffic is inspected after reconnection. Document sites with no alternate carrier."],
    recovery: [
      "Confirm approved recovery peer addresses, alternate connectivity and available gateway capacity.",
      "Restore the firewall policy and routes, establish the recovery gateway and bring up one pilot site.",
      "Test both directions, DNS resolution and a denied destination before connecting additional sites.",
      "Move offices back in batches and confirm no stale route or temporary permission remains.",
    ],
    extra: "Budget for alternate carriers, on-site VPN devices, public IPs, bandwidth, peering and a second hub where required.",
    scenario: { name: "Price two more billable tunnels", index: 1, value: 4, rationale: "Move from two to four connections beyond the included ten. Verify gateway limits, independent paths and branch equipment separately." },
  },
  "build-runners": {
    security: [
      ["Pipeline trust", "Keep untrusted pull requests in a separate runner pool without release credentials or access to internal test data.", "Verify an external contribution cannot select the release pool or read its variables."],
      ["Job identity", "Use a short-lived identity with read access to approved test fixtures and narrowly scoped publication rights.", "Confirm a test job cannot change the shared inputs or publish a production release."],
      ["Worker isolation", "Reimage disposable agents between trust boundaries and restrict outbound access to approved package and source endpoints.", "Run a fresh job and check that the prior workspace and credentials are absent."],
    ],
    audit: [
      ["Pipeline history", "Link repository revision, runner identity, attempt and approval to each build ID.", "Investigate release artifacts that lack a matching approved build."],
      ["Agent health", "Record queue wait, registration, worker loss and cleanup results.", "Compare retry bursts with host crashes or an expired registration credential."],
      ["Fixture access", "Collect Storage read and write operations and version the test manifest.", "Trace unexplained fixture modifications to the responsible identity and build time."],
    ],
    governance: [
      ["Build engineering", "Pin runner images and tool versions, then test replacements in a separate pool.", "At image promotion, retain a clean build result and rollback image identifier."],
      ["Repository owner", "Approve pool access and calculate cost per successful build, including retries.", "Monthly, remove unused permissions and compare paid agent hours with job duration."],
    ],
    data: "Treat checkouts, local caches and intermediate output as disposable. Preserve approved source revisions, test fixture versions, signed packages and build evidence outside agent disks.",
    availability: ["An agent disappears before publishing its artifact.", "Stop one test worker mid-build and retry the same revision on a clean agent.", "Verify one approved artifact for that revision, no partial release and queue wait within the agreed build target."],
    recovery: [
      "Identify the trusted runner image, last approved pipeline version and matching fixture manifest.",
      "Provision a clean pool, issue new credentials and restore the required fixtures from a protected copy.",
      "Build a reference commit, run its tests and verify package signatures before restoring release access.",
      "Drain the temporary queue and revoke temporary identities after jobs resume on the original pool.",
    ],
    extra: "Estimate persistent disks, pipeline licenses, artifact storage, package transfers and standby workers separately.",
    scenario: { name: "Keep four agents available during maintenance", index: 0, value: 5, rationale: "Price a fifth D4s v5 agent at the same monthly hours. Confirm the pipeline license permits the intended concurrency." },
  },
  "file-services": {
    security: [
      ["Directory roles", "Separate domain administration from share administration. Use dedicated groups for department readers and editors.", "Check that a file operator can administer the assigned share without domain-wide privileges."],
      ["SMB boundary", "Allow SMB from approved client networks and reserve management traffic for the Bastion access path.", "Test name resolution and file access from an approved subnet and confirm denial from an unrelated subnet."],
      ["Folder permissions", "Preserve file ownership and NTFS inheritance during migration. Apply share permissions in addition to folder permissions.", "Run read, update and delete tests with each departmental role on sample files."],
    ],
    audit: [
      ["Domain controllers", "Collect authentication failures and membership changes for groups granting file access.", "Correlate unexpected access with the latest group change and sign-in."],
      ["Windows file auditing", "Enable targeted file-system auditing on sensitive folders and capture share access checks when needed.", "Compare Windows events 4663 and 5145 by user, server, path and time. Distinguish a permission check from actual use."],
      ["Storage health", "Record free space, disk latency and replication backlog where replication is configured.", "Investigate a slow share by comparing storage pressure with open sessions and copy jobs."],
    ],
    governance: [
      ["Department owner", "Approve membership, retention rules and folder exceptions for each share.", "Quarterly, retain a permission export and evidence that stale access was removed."],
      ["Windows operations", "Track usable disk capacity and successful recovery of data and permissions.", "Monthly, restore a sample folder to isolation and compare the original ACLs and checksums."],
    ],
    data: "Capture data, NTFS permissions, ownership, share definitions and namespace targets in the recovery plan. Keep a protected backup separate from any replicated folder.",
    availability: ["A file server becomes unreachable.", "Take a lab target offline. If a synchronized alternate exists, test a new connection and reopen an existing document.", "Verify the latest expected file version and permissions. Record failed open handles and any share without an alternate target."],
    recovery: [
      "Identify the last clean backup and suspend replication if corruption might spread.",
      "Restore directory and DNS dependencies, then recover data, ACLs and share settings on an isolated server.",
      "Compare the file inventory and test departmental read and write access before redirecting clients.",
      "Reconcile changed files, restore namespace preferences and confirm backups resume on the authoritative server.",
    ],
    extra: "Include backup capacity, protected instances, connectivity, disk operations, replication and migration overlap.",
    scenario: { name: "Add a recovery file server", index: 0, value: 3, rationale: "A third file server adds its reserved VM, two E40 disks and Defender coverage. Replication and client redirection still require configuration." },
  },
  "redis-cache": {
    security: [
      ["Application access", "Use separate cache identities for production and development. Scope commands to the application’s required operations.", "Check that a development client cannot connect to the production B20 cache."],
      ["Network reachability", "Use private endpoints and private DNS where configured, require encrypted connections and restrict public access.", "Test name resolution and a cache read from the application subnet, then verify denial from an unapproved network."],
      ["Tenant data", "Authorize requests before serving cached values. Scope keys to the tenant and avoid caching secrets.", "Look up the same object ID for two test tenants and verify each receives only its permitted record."],
    ],
    audit: [
      ["Connection health", "Track failed connections, reconnects and cache client timeouts by application version.", "Compare a failure spike with a cache transition or recent identity change."],
      ["Cache pressure", "Collect hit rate, evictions, memory use and backing-store load without logging cached values.", "Investigate a rapid rise in misses before retries overload the origin."],
      ["Control plane", "Capture cache configuration changes, role assignments and Key Vault audit events.", "Check whether a connection outage coincides with an access policy or credential change."],
    ],
    governance: [
      ["Data owner", "Set permitted data classes, expiry periods and invalidation rules for each key family.", "At release, retain a deletion and stale-data test for representative records."],
      ["Cache operator", "Keep production HA and single-instance development capacity in separate inventories.", "Monthly, compare peak memory, hit rate and reservation utilization by cache."],
    ],
    data: "Keep durable records in the backing store. Record cache configuration and key expiry rules separately. If persistence is enabled, verify restoration and replay semantics before treating it as a recovery option.",
    availability: ["Clients lose their production cache connection.", "Simulate connection loss in a test environment and observe reconnection, backoff and request coalescing during cache misses.", "Require successful authorized reads and bounded origin load. Measure time to recover the normal hit rate. Assess the single-instance B10 caches separately."],
    recovery: [
      "Verify the authoritative store is healthy and identify the key families required at startup.",
      "Create a recovery cache in the approved network, restore access policies and warm the highest-demand entries gradually.",
      "Compare sample values with the origin, check tenant separation and measure response time at peak load.",
      "Invalidate stale entries before directing clients back. Reduce recovery traffic as the primary hit rate stabilizes.",
    ],
    extra: "Price private connectivity, persistence, regional replication, backing storage and additional origin capacity during warm-up.",
    scenario: { name: "Isolate a second production workload", index: 0, value: 2, rationale: "Compare two reserved HA B20 caches with the starting one. The second cache is independently priced and does not create regional replication." },
  },
};
