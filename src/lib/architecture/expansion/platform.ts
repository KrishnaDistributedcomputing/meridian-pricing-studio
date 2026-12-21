import type { WorkDraft } from "../../azure/resolve";
import type { Workload } from "./types";

function ingestion(region: string, usage: number): WorkDraft {
  return {
    kind: "meter", role: "Log Analytics ingestion", group: "Operations", region,
    serviceName: "Log Analytics", serviceFamily: "Management and Governance",
    meterName: "Analytics Logs Data Ingestion", quantity: 1, hoursPerMonth: 730, usage,
  };
}

function server(region: string, role: string, sku: string, os: "windows" | "linux", quantity: number): WorkDraft {
  return {
    kind: "vm", role, group: "Compute", region, sku, quantity, os,
    model: "payg", riBilling: "monthly", hoursPerMonth: 730,
    disks: [{ series: "premium", size: "P10", redundancy: "LRS", count: quantity }],
  };
}

export const platform: Workload[] = [
  {
    id: "central-monitoring", category: "infrastructure", region: "eastus",
    design: {
      title: "Central Azure Monitor and SIEM export",
      owner: "Security operations", environment: "production",
      purpose: "Bring resource diagnostics into Log Analytics, stream selected tables to a security information and event management (SIEM) tool and preserve a separate evidence copy.",
      source: "https://learn.microsoft.com/en-us/azure/azure-monitor/logs/logs-data-export",
      waf: "Compare source, workspace, archive and SIEM event IDs during a consumer outage. Track missing records and duplicates separately.",
      caf: "Assign diagnostic settings by policy. Give table owners approval over exports and the security team ownership of retention exceptions.",
      lever: "Measure exported JSON bytes at each destination. Narrow the table list before buying additional streaming capacity.",
      exclusions: "Price the SIEM, collector compute, checkpoint storage, transactions, extended workspace retention, network transfer, alerts and secondary region separately.",
      nodes: [
        ["Analytics workspace", "monitor", -1, ["Log Analytics ingestion"], [678.5], "OE", "Manage"],
        ["Log data export", "network", 0, ["JSON export to two destinations"], [24], "CO", "Plan"],
        ["SIEM event stream", "network", 1, ["Event Hubs capacity", "Event Hubs ingress"], [21.9, 0.168], "PE", "Adopt"],
        ["Evidence archive", "blob", 1, ["Evidence storage"], [7.488], "SE", "Govern"],
      ],
    },
    assumption: "The workspace ingests 300 GB each month. Selected whole tables produce an estimated 120 GB of JSON per destination. Two exports bill 240 GB. A 20 KB average event yields 6 million billable events on one Standard throughput unit. Storage holds three months at steady state.",
    inputs: [
      { label: "Analytics logs (GB/month)", initial: 300, min: 100, max: 5000, step: 100 },
      { label: "Exported JSON per destination (% of ingested GB)", initial: 40, min: 10, max: 200, step: 10 },
      { label: "Event Hubs throughput units", initial: 1, min: 1, max: 20, step: 1 },
    ],
    drafts(region, [logs, ratio, units]) {
      // Whole-table export charges for the serialized bytes at EACH destination.
      // The JSON representation can exceed the billed ingestion volume.
      const gb = logs * ratio / 100;
      const stream = {
        kind: "meter", group: "Streaming", region, serviceName: "Event Hubs",
        serviceFamily: "Internet of Things", skuEquals: "Standard", hoursPerMonth: 730,
      };
      return [
        ingestion(region, logs),
        {
          kind: "meter", role: "JSON export to two destinations", group: "Export", region,
          serviceName: "Azure Monitor", serviceFamily: "Management and Governance",
          meterName: "Log Analytics data export Data Exported", quantity: 1, hoursPerMonth: 730, usage: gb * 2,
        },
        { ...stream, role: "Event Hubs capacity", meterName: "Standard Throughput Unit", quantity: units, usage: 1 },
        { ...stream, role: "Event Hubs ingress", meterName: "Standard Ingress Events", quantity: 1, usage: gb / 20 },
        { kind: "storage", role: "Evidence storage", group: "Evidence", region, access: "Hot", redundancy: "LRS", gb: gb * 3 },
      ];
    },
    route: {
      source: "Resource diagnostics",
      steps: [
        { node: 0, boundary: "Monitoring subscription", action: "Route approved log categories to resource-specific tables. Keep the source resource ID and event time." },
        { node: 1, boundary: "Export rules", action: "Send new records from supported tables to two independent destinations in the workspace region." },
        { node: 2, boundary: "SIEM handoff", action: "Write the stream into Event Hubs. The SIEM collector reads using a dedicated consumer group and records its progress after delivery." },
      ],
    },
    flow: {
      payloads: ["Resource events", "Selected table records", "Partitioned JSON events", "Protected append blobs"],
      gates: [
        ["Log analyst", 0, "Table-scoped query rights"],
        ["Export operator", 1, "Approved destination and table list"],
        ["SIEM collector", 2, "Event Hubs Data Receiver"],
      ],
    },
    operations: {
      security: "Separate the monitoring subscription from application owners. Permit Azure Monitor through destination firewalls with the trusted service exception and restrict interactive reads to security staff.",
      storage: "The 360 GB Hot LRS account holds exported append blobs by table and hour. Enable protected append writes when using an immutability policy and keep checkpoints outside that policy.",
      ha: "Two destinations protect against a stalled collector. They share a regional export pipeline. Compare destination failures with ingestion success to detect that common dependency.",
      dr: "Keep diagnostic settings and table mappings in source control. Prepare an alternate workspace with local destinations, redirect sources and replay archived records through a separate ingestion path.",
    },
    network: {
      paths: [
        ["Azure resources", "Diagnostic settings", 0, "Source subscriptions", "Select supported categories with resource IDs",
          "Emit a tagged test event from each subscription. Check resource ID, event time and category in its assigned table."],
        [0, "Managed export", 1, "Workspace rules", "Use two rules for an approved set of tables",
          "Verify a new record from each selected table reaches both destinations and an excluded table reaches neither. Existing rows need separate backfill."],
        [1, "Service delivery", 2, "Streaming namespace", "Permit trusted Azure Monitor writes",
          "Check Incoming Messages and failed export requests together. Verify a workstation outside approved networks cannot receive events."],
        [1, "Blob append", 3, "Evidence account", "Retain writes under a protected append policy",
          "Read the test marker from its hourly blob and verify a storage operator cannot delete it during the locked retention period."],
        ["SIEM collector", "AMQP/TLS 5671", 2, "Consumer subnet", "Grant receive access to the dedicated collector",
          "Read a test partition using the collector identity. Confirm it cannot send records or modify the namespace."],
      ],
      logs: ["Diagnostic and export rule edits", "Activity Log into an independent audit workspace",
        "Record the actor and destination change. Preserve a separate copy so removal of a rule cannot hide its own audit trail."],
      monitor: ["Export failures or stale events", "No heartbeat at either destination for 10 minutes",
        "Page security operations. Compare source ingestion, export failure metrics and the last committed collector offset before replaying."],
    },
    update: {
      title: "Recover a stopped SIEM consumer from checkpoints",
      change: "Run a second collector in the same consumer group. Coordinate partition ownership in a dedicated Blob container and advance the checkpoint only after the SIEM acknowledges each batch.",
      reference: ["Event Hubs partition ownership and checkpointing", "https://learn.microsoft.com/en-us/azure/event-hubs/event-processor-balance-partition-load"],
      paths: [
        ["Collector replicas", "HTTPS 443", "Checkpoint container", "Private Blob endpoint", "Share ownership records within one consumer group",
          "Verify only the collectors can update checkpoints. Stop one replica and confirm the other acquires its partitions."],
        ["Collector replicas", "HTTPS 443", "SIEM intake", "Security tenant", "Acknowledge durable writes before advancing offsets",
          "Interrupt a collector after delivery but before checkpointing. Check the SIEM deduplicates the replay using the source event identifier."],
      ],
      validate: "Stop one collector during a 1,000-event test. Require all 1,000 distinct IDs at the destination within ten minutes, with no duplicate incidents.",
      controls: [1, 0, 0, 0],
      basis: "Add one private endpoint for the checkpoint account. Size collector hosts, Blob operations, private DNS and endpoint data processing separately.",
    },
    book: {
      security: [
        ["Analyst scope", "Limit analysts to their approved tables and remove broad workspace reader grants.", "Query an allowed table and verify a restricted table is inaccessible."],
        ["Export approval", "Require a reviewed deployment to change destinations or add new tables.", "Verify an analyst cannot enable an export to a personal account."],
        ["Collector identity", "Assign receive rights to the hub and write access only to the checkpoint container.", "Verify the collector cannot delete the evidence archive or publish test events."],
      ],
      audit: [
        ["Source coverage", "Inventory diagnostic settings against the monitored resource list each day.", "Investigate sources without an event or heartbeat after onboarding."],
        ["Export rules", "Retain the deployment revision, table list and destination IDs.", "Match configuration changes to approval records and compare pre-change and post-change volumes."],
        ["Consumer progress", "Capture partition, offset, ingestion time and SIEM acknowledgment time.", "Locate the earliest unconfirmed event before replay and flag repeated IDs."],
      ],
      governance: [
        ["Resource owner", "Classify categories and remove sensitive fields before collection.", "Approve a sample event at onboarding and after schema changes."],
        ["Compliance lead", "Set evidence retention, legal holds and permitted regions.", "Review locked policies and retrieval tests quarterly."],
        ["Monitoring lead", "Track daily ingestion and JSON export bytes per destination.", "Reconcile the monthly invoice to workspace and namespace metrics."],
      ],
      data: "Log Analytics holds searchable records. Event Hubs buffers the live feed. Preserve event IDs in the archive and store mutable consumer offsets separately.",
      availability: ["SIEM intake stalls", "Pause acknowledgments for five minutes while a canary continues publishing.", "Alert within ten minutes and drain the backlog without a missing canary ID."],
      recovery: [
        "Record the last confirmed event per source and retain export rule definitions outside the workspace.",
        "Restore collection in the recovery region and provision both destinations alongside the new workspace.",
        "Reconcile source IDs against the SIEM. Backfill only missing intervals from accessible evidence copies.",
        "Return diagnostic settings in batches after validating the primary and reconcile the overlapping window.",
      ],
      extra: "Local redundancy cannot protect against regional loss. Budget an independent regional copy, standby ingestion and emergency replay.",
      scenario: { name: "Export a larger set of tables", index: 1, value: 80, rationale: "Double the JSON volume sent to both destinations. Check the resulting export, event and three-month storage charges." },
    },
    controlSources: [2, 3],
  },
  {
    id: "domain-services", category: "infrastructure", region: "eastus",
    design: {
      title: "Hybrid Active Directory and Microsoft Entra sync",
      owner: "Identity and access management", environment: "production",
      purpose: "Extend on-premises Active Directory Domain Services (AD DS) into Azure for private DNS and Kerberos. Synchronize selected identities to Microsoft Entra ID (Azure AD) with password hash sync.",
      source: "https://learn.microsoft.com/en-us/azure/architecture/example-scenario/identity/adds-extend-domain",
      waf: "Test a local domain sign-in with the WAN unavailable, then disable the active sync host and measure the time to resume approved cloud exports.",
      caf: "Treat domain controllers and synchronization servers as privileged assets. Assign directory administration separately from routine subscription support.",
      lever: "Right-size domain controllers using peak authentication traffic and sync servers using object counts, connector runtime and local database growth.",
      exclusions: "Assumes existing ExpressRoute or VPN, restricted outbound connectivity and a private management path. Budget Entra licensing, CALs, backup, additional SQL capacity and security tooling separately.",
      nodes: [
        ["AD DS and DNS", "vm", -1, ["Windows domain controllers"], [313.9], "RE", "Ready"],
        ["Directory data disks", "disk", 0, ["Directory database and SYSVOL"], [39.42], "RE", "Manage"],
        ["Entra Connect Sync", "vm", 0, ["Windows sync servers"], [588.38], "SE", "Secure", true],
        ["Identity audit", "monitor", 0, ["Log Analytics ingestion"], [103.5], "OE", "Govern"],
      ],
    },
    assumption: "Two Windows D2s v5 domain controllers and two Windows D4s v5 sync servers run 730 hours each, with Windows licensing included. Each VM has a P10 OS disk. Each controller adds a separate P10 data disk. One sync server exports, the other stages changes. The starting audit volume is 50 GB per month.",
    inputs: [
      { label: "Azure domain controllers", initial: 2, min: 2, max: 10, step: 1 },
      { label: "Sync hosts (1 active, 2 includes standby)", initial: 2, min: 1, max: 2, step: 1 },
      { label: "Identity audit logs (GB/month)", initial: 50, min: 10, max: 2000, step: 10 },
    ],
    drafts: (region, [dc, sync, logs]) => [
      server(region, "Windows domain controllers", "Standard_D2s_v5", "windows", dc),
      {
        kind: "disk", role: "Directory database and SYSVOL", group: "Directory", region,
        series: "premium", size: "P10", redundancy: "LRS", count: dc, quantity: dc,
      },
      server(region, "Windows sync servers", "Standard_D4s_v5", "windows", sync),
      ingestion(region, logs),
    ],
    route: {
      source: "Scheduled directory import",
      steps: [
        { node: 2, boundary: "Sync subnet", action: "Start a delta import on a dedicated member server. Resolve a domain controller in the local AD site." },
        { node: 0, boundary: "Directory subnet", action: "Authenticate the connector and read the approved directory changes. Keep replication privileges restricted to the required accounts." },
        { node: 1, boundary: "Persistent database", action: "Read the local directory partition backed by a dedicated data disk. The active sync server evaluates the imported changes before cloud export." },
      ],
    },
    flow: {
      payloads: ["Directory reads and Kerberos tickets", "Directory database and SYSVOL", "Approved identity changes", "Directory security events"],
      gates: [
        ["Domain member", 0, "Site-aware DNS and Kerberos"],
        ["Sync service", 2, "Privileged host isolation"],
        ["Identity auditor", 3, "Read-only access to audit tables"],
      ],
    },
    operations: {
      security: "Use dedicated controller and sync subnets with no public IPs. Restrict management to privileged workstations and allow only the active connector to export changes to the tenant.",
      storage: "Place NTDS.dit, logs and SYSVOL on a separate persistent P10 with host caching set to None. Protect system state and keep encrypted sync configuration exports off the member servers.",
      ha: "Place controllers in separate zones where available. Configure both DNS addresses on the VNet and register its subnets in AD Sites and Services. A single sync host requires a rebuild during a host outage.",
      dr: "For regional loss, use healthy controllers in the surviving site. Rebuild clean replicas and verify replication before switching DNS. For forest compromise, activate the isolated forest recovery plan.",
    },
    network: {
      paths: [
        ["Spoke VM", "UDP/TCP 53", 0, "Private DNS", "Use both controller NICs as DNS servers",
          "Reserve static private addresses in Azure. Check domain service records from a spoke and repeat with the first resolver offline."],
        ["Domain member", "TCP/UDP 88", 0, "Authentication", "Permit Kerberos from enrolled subnets",
          "Obtain a new service ticket, verify the issuing controller belongs to the intended site and check clock skew."],
        [0, "RPC 135 + dynamic TCP", "On-premises DC", "Private WAN", "Constrain intersite replication to known controllers",
          "Verify the configured RPC range, DNS, Kerberos, LDAP and SMB paths between sites. Check inbound replication status on the Azure replica."],
        ["On-premises DC", "RPC over private WAN", 0, "Azure directory subnet", "Allow reciprocal replication only between peers",
          "Change a test group on the Azure replica, confirm it reaches the on-premises site and check SYSVOL health separately."],
        [2, "LDAP + RPC", 0, "Dedicated sync subnet", "Require protected directory binds and scoped replication rights",
          "Confirm the connector reads the intended forest and that a filtered test OU produces no export. Verify password hash synchronization separately from object sync."],
        [2, "HTTPS 443", "Microsoft Entra ID", "Controlled egress", "Allow published service endpoints through the egress policy",
          "Confirm the active server exports a test user and the staging host performs no exports. Verify password hash sync status without logging password material."],
      ],
      logs: ["AD security events and sync errors", "Azure Monitor Agent with restricted data collection rules",
        "Collect privileged group and connector changes. Limit log readers, redact account attributes in notifications and never record credentials."],
      monitor: ["Replication errors or stale imports", "Two consecutive failed cycles",
        "Notify identity operations. Check site routing, controller DNS, time service and the active connector before initiating a failover."],
    },
    update: {
      title: "Prove a single active Entra sync exporter",
      change: "Keep the standby configuration aligned with the active host. Compare pending exports, isolate the old active host and promote the staging host only after approval. A single-host quote needs an additional sync VM first.",
      reference: ["Microsoft Entra Connect staging and failover", "https://learn.microsoft.com/en-us/entra/identity/hybrid/connect/how-to-connect-sync-staging-server"],
      paths: [
        ["Privileged workstation", "RDP via private access", 2, "Identity management", "Review synchronization scope and pending changes",
          "Require a time-limited admin role. Compare connector versions, filtering and deletion safeguards on both hosts before switching."],
        [2, "HTTPS 443", 3, "Audit workspace", "Send sync health and role transition events",
          "Verify the old exporter stops before the first export from its replacement. Alert if exports originate from two hosts."],
      ],
      validate: "Change a pilot account during the switchover. Confirm a single export path, no unapproved deletions and a successful cloud sign-in after password synchronization catches up.",
      controls: [0, 0, 2, 0],
      basis: "Allow an extra 2 GB for connector and transition events at roughly one million 2 KB records per month. The default includes both sync hosts. Add private administration and backup separately.",
    },
    book: {
      security: [
        ["Directory clients", "Permit only approved member networks to use DNS and authentication services. Keep management ports isolated.", "Verify service discovery works from an enrolled spoke while an untrusted subnet cannot reach a controller."],
        ["Sync administration", "Protect both member servers as privileged infrastructure. Separate routine administration from tenant sync configuration.", "Confirm a help desk role cannot modify sync scope or access the connector database."],
        ["Audit readers", "Scope identity event access to a designated investigation team and log sensitive queries.", "Verify application administrators cannot read directory events or alter collection rules."],
      ],
      audit: [
        ["Domain controller logs", "Collect privileged group changes, directory modifications and Kerberos failures.", "Correlate the subject, target and originating host with an authorized identity change."],
        ["Replication health", "Retain partner, site, last successful replication and SYSVOL state.", "Identify whether failures are isolated to one controller or affect the private WAN."],
        ["Entra sync history", "Record connector run IDs, object counts, pending deletes and active host name.", "Investigate unexpected mass changes or missing password sync heartbeats before another export."],
      ],
      governance: [
        ["Directory owner", "Maintain site mappings, DNS forwarders and controller lifecycle.", "After each network change, verify controller selection from every spoke."],
        ["Identity lead", "Approve sync filters and connector privileges.", "Review the pending export report before every promotion and retain the approval."],
        ["Recovery lead", "Protect break-glass accounts and forest recovery materials separately.", "Run an isolated recovery exercise twice a year and record elapsed time."],
      ],
      data: "Replicate directory objects across sites. Protect system-state backups from ordinary administrators. Export sync settings after changes and escrow secrets independently.",
      availability: ["One DNS controller is unavailable", "Stop one test controller and request fresh tickets from two spokes.", "Both spokes resolve service records and authenticate through a surviving controller within five minutes."],
      recovery: [
        "Identify a healthy, trusted site and isolate failed sync hosts. Escalate suspected compromise to forest recovery.",
        "Recreate the directory subnet and promote fresh replicas from a healthy source. Restore connector configuration in staging mode.",
        "Verify DNS records, SYSVOL, replication and pilot sign-in. Review pending exports before enabling a single active server.",
        "Reintroduce client subnets in groups. Confirm local controller selection and keep the alternate sync server in staging mode.",
      ],
      extra: "A recovery VNet, duplicate connectivity, additional controllers, backup storage and isolated restore exercises require separate allowances.",
      scenario: { name: "Add a third domain controller", index: 0, value: 3, rationale: "Compare the extra Windows VM and both persistent disks for additional headroom during patching." },
    },
    controlSources: [2, 1],
  },
  {
    id: "vm-scale-set", category: "infrastructure", region: "eastus",
    design: {
      title: "Autoscaling Linux VM scale set",
      owner: "Application operations", environment: "production",
      purpose: "Serve an internal document API through a private Standard Load Balancer. Scale out stateless Linux instances during traffic peaks and keep documents in Blob Storage.",
      source: "https://learn.microsoft.com/en-us/azure/architecture/virtual-machines/baseline",
      waf: "Validate capacity after losing the largest zone. Measure readiness and image boot time before setting the autoscale cooldown.",
      caf: "Publish approved image versions through a controlled pipeline. Assign the network team ownership of the frontend and application operations ownership of probes and scaling rules.",
      lever: "Model instance-hours from the autoscale history. Compare the steady capacity floor with peak concurrency and check the cost of retaining idle OS disks.",
      exclusions: "Assumes an existing routed VNet, internal DNS and controlled egress for updates and Azure services. Add hub connectivity, traffic outside the load balancer, Blob operations, image replication, backup and standby capacity separately.",
      nodes: [
        ["Internal load balancer", "network", -1, ["Standard load balancer", "Load balancer data"], [18.25, 10], "RE", "Ready"],
        ["Linux scale set", "vm", 0, ["Linux application instances"], [269.37], "PE", "Adopt"],
        ["Application objects", "blob", 1, ["Document storage"], [10.4], "SE", "Secure"],
        ["Fleet telemetry", "monitor", 1, ["Log Analytics ingestion"], [80.5], "OE", "Manage"],
      ],
    },
    assumption: "Three average D2s v5 Linux instances each run for 730 hours with one P10 OS disk. One private Standard frontend uses the included rule block and processes 2,000 GB across both directions. The estimate includes 500 GB of documents and 40 GB of logs. Use average instance equivalents for monthly planning.",
    inputs: [
      { label: "Average running instances", initial: 3, min: 2, max: 100, step: 1 },
      { label: "Load balancer data (GB/month)", initial: 2000, min: 100, max: 100000, step: 100 },
      { label: "Fleet logs (GB/month)", initial: 40, min: 10, max: 5000, step: 10 },
    ],
    drafts(region, [instances, processed, logs]) {
      const lb = {
        kind: "meter", group: "Network", region: "Global", lockRegion: true, serviceName: "Load Balancer",
        serviceFamily: "Networking", skuEquals: "Standard", quantity: 1, hoursPerMonth: 730,
      };
      return [
        { ...lb, role: "Standard load balancer", meterName: "Standard Included LB Rules and Outbound Rules", usage: 1 },
        { ...lb, role: "Load balancer data", meterName: "Standard Data Processed", usage: processed },
        server(region, "Linux application instances", "Standard_D2s_v5", "linux", instances),
        { kind: "storage", role: "Document storage", group: "Documents", region, access: "Hot", redundancy: "LRS", gb: 500 },
        ingestion(region, logs),
      ];
    },
    route: {
      source: "Internal API client",
      steps: [
        { node: 0, boundary: "Private frontend", action: "Resolve the service name to the internal frontend. Map the new TCP flow to a healthy backend without terminating TLS." },
        { node: 1, boundary: "Scale set subnet", action: "Terminate TLS at the Linux service, validate the caller token and check that the caller can read the requested document." },
        { node: 2, boundary: "Document container", action: "Use the scale set managed identity to read the approved object. Return its bytes to the requesting client." },
      ],
    },
    flow: {
      payloads: ["Private TCP flow", "Authorized API request", "Document bytes", "Health and scaling events"],
      gates: [
        ["Internal caller", 0, "Private route and allowed subnet"],
        ["API client", 1, "TLS, token audience and document entitlement"],
        ["Scale set identity", 2, "Storage Blob Data Reader on the container"],
      ],
    },
    operations: {
      security: "Keep VM NICs private. Allow client traffic on the service port from approved networks and health probes from the platform. The load balancer operates at layer four, so the API enforces authentication.",
      storage: "The 500 GB Hot LRS account contains durable documents. Treat P10 OS disks as disposable during scale-in. Maintain a separate protected copy or a zone-resilient store when required.",
      ha: "Spread instances across available zones behind a zone-redundant private frontend. Keep enough healthy capacity after a zone loss. A storage outage can still interrupt reads from the LRS account.",
      dr: "Recreate the scale set and internal listener from a known image and infrastructure code. Restore documents, test permission boundaries and switch the private DNS record only after validation.",
    },
    network: {
      paths: [
        ["Corporate client", "DNS 53", "Internal DNS", "Connected networks", "Return only the private listener address",
          "Resolve from an authorized spoke, compare the result with the frontend IP and verify no external DNS record exposes the service."],
        ["Corporate client", "TCP 443", 0, "Internal frontend", "Expose one private load-balancing rule",
          "Confirm an approved client completes TLS and a disconnected network cannot route to the private address."],
        [0, "TCP 443", 1, "Backend pool", "Filter on the original client address",
          "Check the backend sees the original source IP. Confirm the application rejects an expired token even when the network allows the connection."],
        ["Azure health probe", "HTTP 8080", 1, "Readiness listener", "Allow the AzureLoadBalancer service tag",
          "Return HTTP 200 only after local initialization. Mark one node unready and verify new connections land on healthy peers."],
        [1, "HTTPS 443", 2, "Storage firewall", "Allow the application subnet via a Storage service endpoint",
          "Read a permitted object using the managed identity, then verify a write and a read from an unrelated subnet are denied."],
        [1, "HTTPS 443", 3, "Managed outbound path", "Permit the approved Monitor destinations",
          "Check heartbeat and image revision for a newly scaled instance before accepting the deployment."],
      ],
      logs: ["Backend request IDs and instance changes", "Azure Monitor Agent and Activity Log",
        "Correlate latency, instance ID, availability zone and image version with scaling events. Exclude tokens and document contents."],
      monitor: ["Healthy backend count", "Below two for more than two minutes",
        "Page application operations. Check probe status, allocation failures and autoscale history before rolling back an image."],
    },
    update: {
      title: "Repair failed instances without recycling the fleet",
      change: "Use the Application Health extension for automatic repair decisions on a Flexible scale set. Keep load balancer probes responsible for traffic admission. Test local process health separately from shared storage availability.",
      reference: ["Automatic repairs for VM scale sets", "https://learn.microsoft.com/en-us/azure/virtual-machine-scale-sets/virtual-machine-scale-sets-automatic-instance-repairs"],
      paths: [
        ["Application Health extension", "Loopback HTTP", 1, "Guest health endpoint", "Check local process health on a dedicated path",
          "Simulate a storage timeout. Verify the guest reports a dependency error without marking every process unhealthy."],
        ["Scale set repair service", "Control plane", 1, "Instance replacement", "Allow a measured startup grace period",
          "Set an initial 30-minute grace period and stop one mature test process. Confirm replacement uses the approved image and rejoins only after readiness succeeds."],
      ],
      validate: "During a single process failure, keep two healthy backends. Record the replacement instance ID and verify 100 new requests succeed after the failed node leaves rotation.",
      controls: [0, 0, 5, 0],
      basis: "Add 5 GB monthly for guest health and deployment diagnostics at roughly 2.5 million 2 KB records. Price any replacement overlap and image storage separately.",
    },
    book: {
      security: [
        ["Network reachability", "Use a private frontend and source-based backend NSG rules. Keep SSH and health listeners away from application clients.", "Verify the client can reach the API while direct administrative and probe ports remain closed."],
        ["Service authorization", "Validate issuer, audience and document access at each instance.", "Repeat the same unauthorized request across newly scaled hosts and require consistent denials."],
        ["Object access", "Grant the VM identity read access to the document container. Separate ingestion and deletion privileges.", "Confirm the instance can retrieve an approved blob but cannot upload a replacement."],
      ],
      audit: [
        ["Image rollout", "Record image version, approval, deployment time and instance IDs.", "Identify any host serving requests from a superseded image."],
        ["Autoscale history", "Keep threshold, observed metric, capacity change and allocation result.", "Compare repeated expansion and contraction with CPU, request latency and cooldown settings."],
        ["Object reads", "Collect storage service access events and application correlation IDs.", "Trace a document request to the serving instance and investigate unexpected write attempts."],
      ],
      governance: [
        ["Capacity owner", "Maintain a tested minimum, maximum and regional vCPU quota.", "Review the peak-day scale history monthly and after failures."],
        ["Release engineer", "Pin the approved image and retain the previous working version.", "Attach a canary result and rollback record to every rollout."],
        ["Data owner", "Define recovery and deletion requirements for the document container.", "Run a quarterly sample restore and compare object digests."],
      ],
      data: "Keep sessions and documents off instance-local disks. Write logs centrally and retain a reproducible image plus an independent copy of authoritative objects.",
      availability: ["One backend fails readiness", "Drain one backend under steady traffic and open new connections.", "After probe convergence no new flows reach the drained instance and healthy backends serve all 100 test requests."],
      recovery: [
        "Record the approved image, private DNS configuration, required quota and last recoverable object version.",
        "Create the recovery network, restore the container and deploy the frontend and scale set with the correct identity.",
        "Check probe health, verify allowed and denied documents, then exercise scale-out under test traffic.",
        "Switch the private record back after data reconciliation. Let old connections drain before removing temporary instances.",
      ],
      extra: "Include standby instances, a second private frontend, image distribution and cross-region object replication in a warm-site estimate.",
      scenario: { name: "Increase sustained capacity", index: 0, value: 5, rationale: "Price two extra Linux instances and their OS disks for a full month. Adjust processed bytes and logs independently if request volume grows." },
    },
    controlSources: [1, 2],
  },
];
