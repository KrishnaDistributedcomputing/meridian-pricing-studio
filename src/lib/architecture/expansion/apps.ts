import type { WorkDraft } from "../../azure/resolve";
import type { Workload } from "./types";

function meter(
  region: string, role: string, serviceName: string, meterName: string, serviceFamily: string,
  group: string, usage: number, options: WorkDraft = {},
): WorkDraft {
  return { kind: "meter", region, role, serviceName, meterName, serviceFamily, group,
    usage, quantity: 1, hoursPerMonth: 730, ...options };
}

const logs = (region: string, gb: number) =>
  meter(region, "Log Analytics ingestion", "Log Analytics", "Analytics Logs Data Ingestion", "Management and Governance", "Operations", gb);
const blob = (region: string, role: string, gb: number): WorkDraft =>
  ({ kind: "storage", role, group: "Data", region, access: "Hot", redundancy: "LRS", gb });

// The Flex meters publish free tiers. Pass gross usage, with one execution unit
// per ten invocations. The app runs one job at a time per 2 GB instance.
function flex(region: string, count: number, billedMs: number) {
  const options = { productName: "Flex Consumption", skuEquals: "On Demand" };
  return [
    meter(region, "Flex worker GB-seconds", "Functions", "On Demand Execution Time", "Compute", "Processing", count * 2 * billedMs / 1000, options),
    meter(region, "Flex executions in tens", "Functions", "On Demand Total Executions", "Compute", "Processing", count / 10, options),
  ];
}

export const apps: Workload[] = [
  {
    id: "container-apps", category: "apps", region: "eastus",
    design: {
      title: "Container Apps product API", owner: "Product API team", environment: "production",
      purpose: "Serve product lookups from a versioned Blob catalogue. Scale the API to zero between bursts and release container revisions gradually.",
      source: "https://learn.microsoft.com/en-us/azure/well-architected/service-guides/azure-container-apps",
      waf: "Measure cold starts separately from warm response time. Exercise the scale limit with one slow Blob dependency.",
      caf: "Give the platform team the environment and registry. Delegate revision releases and service objectives to the API team.",
      lever: "Measure total active replica seconds across all revisions. Concurrency can reduce compute per request until it increases queueing.",
      exclusions: "Add standby replicas, extra image storage, Blob transactions, egress, WAF, DNS and any dedicated management features separately. Check remaining subscription grants.",
      nodes: [
        ["Container Apps API", "app", -1, ["Active vCPU-seconds", "Active GiB-seconds", "HTTP requests in millions"], [24.48, 6.12, 3.2], "PE", "Adopt"],
        ["Product catalogue", "blob", 0, ["Catalogue objects"], [2.08], "RE", "Ready"],
        ["Container Registry", "catalog", 0, ["Standard registry"], [0.6666 * 730 / 24], "SE", "Secure"],
        ["Log Analytics", "monitor", 0, ["Log Analytics ingestion"], [34.5], "OE", "Manage"],
      ],
    },
    assumption: "One vCPU and 2 GiB per active replica, zero minimum replicas and no idle hours. Total active seconds include scale-out and startup. Deduct the subscription’s unused monthly grants of 180,000 vCPU-seconds, 360,000 GiB-seconds and 2 million HTTP requests. Use one Standard registry for 730 hours and 100 GB of Hot LRS.",
    inputs: [
      { label: "HTTP requests (millions)", initial: 10, min: 1, max: 500, step: 1 },
      { label: "Active replica seconds", initial: 1200000, min: 10000, max: 50000000, step: 10000 },
      { label: "Log ingestion (GB)", initial: 20, min: 5, max: 5000, step: 5 },
    ],
    drafts(region, [requests, seconds, gb]) {
      // Container Apps returns flat retail rates, unlike Flex Consumption.
      // https://learn.microsoft.com/en-us/azure/container-apps/billing
      const active = (role: string, name: string, usage: number) =>
        meter(region, role, "Azure Container Apps", name, "Compute", "API", usage, { skuEquals: "Standard" });
      return [
        active("Active vCPU-seconds", "Standard vCPU Active Usage", Math.max(0, seconds - 180000)),
        active("Active GiB-seconds", "Standard Memory Active Usage", Math.max(0, 2 * seconds - 360000)),
        active("HTTP requests in millions", "Standard Requests", Math.max(0, requests - 2)),
        blob(region, "Catalogue objects", 100),
        meter(region, "Standard registry", "Container Registry", "Standard Registry Unit", "Containers", "Delivery", 1, { skuEquals: "Standard" }),
        logs(region, gb),
      ];
    },
    route: {
      source: "Shopping client",
      steps: [
        { node: 0, boundary: "HTTPS ingress", action: "Validate the caller and send the lookup to a ready replica of the selected revision." },
        { node: 1, boundary: "Catalogue container", action: "Read the published object version using the app identity and return only the requested product fields." },
      ],
    },
    flow: {
      payloads: ["Product lookup", "Versioned product record", "Image pull", "Revision diagnostics"],
      gates: [["API client", 0, "Token audience and scope"], ["API identity", 1, "Read published objects"], ["Pull identity", 2, "Pull approved images"]],
    },
    operations: {
      security: "Enforce HTTPS and validate tenant, audience and scope. Use separate managed identities for image pulls and read-only Blob access.",
      storage: "Keep the 100 GB Hot LRS catalogue outside replica filesystems. Publish immutable versions and move a small manifest to select the live release.",
      ha: "Enable zone redundancy on a supported environment at creation. A zero minimum allows cold starts. Budget continuously running replicas if the first request cannot wait.",
      dr: "Recreate the environment and identities elsewhere. Restore the catalogue manifest and its matching image digest before changing DNS.",
    },
    network: {
      paths: [
        ["Shopping client", "HTTPS 443", 0, "Public ingress", "Require authenticated HTTPS requests", "Test an expired token and verify the app makes no Blob call."],
        [0, "HTTPS 443", 1, "Published data", "Scope Blob Data Reader to the product container", "Read a published SKU and verify writes and access to draft products are denied."],
        [0, "HTTPS 443", 2, "Environment image pull", "Use managed identity for pull access", "Start a fresh revision by digest with registry admin credentials disabled."],
        [0, "HTTPS 443", 3, "Environment diagnostics", "Export platform and console events without tokens", "Correlate an ingress test with a revision name and replica ID in the workspace."],
      ],
      logs: ["Replica and ingress logs", "Correlate by revision and trace ID", "Sample successful reads and retain release failures."],
      monitor: ["Cold-start latency and 5xx", "Errors exceed 1% for five minutes", "Check replica limits and compare the two most recent revisions."],
    },
    update: {
      title: "Canary traffic for API revisions",
      change: "Keep the stable revision active. Direct 5% of traffic to a new revision and compare its errors and response times before promotion.",
      reference: ["Split traffic across Container Apps revisions", "https://learn.microsoft.com/en-us/azure/container-apps/traffic-splitting"],
      paths: [
        ["Release pipeline", "HTTPS 443", 2, "Build identity", "Publish a scanned image under a unique digest", "Check that the image writer cannot change the production traffic split."],
        ["Release controller", "HTTPS 443", 0, "Revision management", "Approve traffic weights separately from builds", "Verify both revisions pass readiness checks and that their traffic percentages sum to 100."],
      ],
      validate: "Run 10,000 independent requests. Confirm both revisions received traffic, then return the stable revision to 100% and check that new requests stop reaching the canary.",
      controls: [0, 0, 2, 0],
      basis: "Allow 2 GB of extra revision traces each month from one million sampled calls at 2 KB each. Add any overlap to the active replica seconds input.",
    },
    book: {
      security: [
        ["Client authorization", "Authorize the requested product scope in the API.", "Reject a token issued for another API."],
        ["Catalogue access", "Give the runtime read access to published objects only.", "Attempt to replace the manifest with the runtime identity and require denial."],
        ["Image supply", "Pin the release digest and separate image push from pull rights.", "Verify a replica can start but its pull identity cannot push a tag."],
      ],
      audit: [
        ["Revision history", "Record image digest, operator and traffic weights.", "Find which version accepted a failing trace."],
        ["Ingress", "Retain response status, replica and latency without bearer tokens.", "Compare first calls after scale-out with steady traffic."],
        ["Blob reads", "Record manifest version, caller and storage request ID.", "Trace stale responses to an image or catalogue release."],
      ],
      governance: [
        ["Product owner", "Approve the first-request latency target.", "Quarterly, archive cold-start samples from a zero-replica state."],
        ["Release manager", "Keep a known good image and manifest pair.", "Record the rollback test at each release."],
        ["Platform owner", "Set replica ceilings and reconcile subscription grants.", "Review active seconds against the bill monthly."],
      ],
      data: "Replica disk contents disappear on replacement. Keep images, manifests and source objects separately recoverable.",
      availability: ["A revision fails readiness.", "Deploy a test revision with a failed dependency check while the healthy version serves traffic.", "All 100 test lookups return the approved version without an error."],
      recovery: ["Export revision configuration, identities and the last approved digest.", "Rebuild the environment, grant new identities access and restore catalogue objects.", "Compare 100 known product records and measure cold-start latency.", "Move DNS back only after both environments serve the same manifest."],
      extra: "A second registry, independent data copies and warm replicas require additional budget.",
      scenario: { name: "Double active replica time", index: 1, value: 2400000, rationale: "Measure the compute impact of slower backend reads with request volume unchanged." },
    },
    controlSources: [0, 1],
  },
  {
    id: "app-service-sql", category: "apps", region: "eastus",
    design: {
      title: "Public website with App Service and SQL", owner: "Web publishing", environment: "production",
      purpose: "Host a public product website on Linux App Service. Read product details from Azure SQL and serve approved images from a separate Blob container.",
      source: "https://learn.microsoft.com/en-us/azure/architecture/web-apps/app-service/architectures/basic-web-app",
      waf: "Test product pages through the public hostname during an instance restart. Measure query latency, pool exhaustion and image failures independently.",
      caf: "Separate the production site, publishing identity and schema owner. Require approval for custom domains, outbound network access and schema changes.",
      lever: "Scale web workers for high HTTP concurrency. Inspect DTU saturation before increasing the database tier.",
      exclusions: "Budget domain registration, egress, Blob operations, extended SQL backups, WAF and additional databases separately. The base site uses direct public HTTPS ingress.",
      nodes: [
        ["App Service", "app", -1, ["Linux P1v3 workers"], [226.3], "PE", "Adopt"],
        ["SQL Database", "sql", 0, ["Standard S2 database"], [2.42 * 730 / 24], "RE", "Ready"],
        ["Product images", "blob", 0, ["Published images"], [2.08], "SE", "Secure"],
        ["Log Analytics", "monitor", 0, ["Log Analytics ingestion"], [34.5], "OE", "Manage"],
      ],
    },
    assumption: "Each P1v3 Linux worker runs for 730 hours. One provisioned Standard S2 database with 50 DTUs runs for 730 hours at the daily rate divided by 24. Keep SQL data within 250 GB. Media uses separate Hot LRS capacity.",
    inputs: [
      { label: "P1v3 workers", initial: 2, min: 1, max: 20, step: 1 },
      { label: "Image storage (GB)", initial: 100, min: 10, max: 10000, step: 10 },
      { label: "Log ingestion (GB)", initial: 20, min: 5, max: 5000, step: 5 },
    ],
    drafts(region, [workers, images, gb]) {
      return [
        meter(region, "Linux P1v3 workers", "Azure App Service", "P1 v3 App", "Compute", "Web", 1,
          { productName: "Azure App Service Premium v3 Plan - Linux", skuEquals: "P1 v3", quantity: workers }),
        meter(region, "Standard S2 database", "SQL Database", "S2 DTUs", "Databases", "Data", 1,
          { productName: "SQL Database Single Standard", skuEquals: "S2" }),
        blob(region, "Published images", images),
        logs(region, gb),
      ];
    },
    route: {
      source: "Website visitor",
      steps: [
        { node: 0, boundary: "Public site", action: "Terminate HTTPS at App Service. Validate the product identifier and route the page request to a healthy worker." },
        { node: 1, boundary: "SQL service endpoint", action: "Open an encrypted connection with managed identity. Execute a parameterized read against the published catalogue view." },
      ],
    },
    flow: {
      payloads: ["Product page request", "Published catalogue query", "Image stream", "HTTP and SQL telemetry"],
      gates: [["Visitor", 0, "Public read routes only"], ["Web identity", 1, "Read published views"], ["Media publisher", 2, "Write approved images"]],
    },
    operations: {
      security: "Integrate App Service outbound traffic with a delegated subnet. Permit SQL and Storage service endpoints from that subnet and disable anonymous Blob access.",
      storage: "Keep product metadata in the S2 database and 100 GB of images in Hot LRS. Retain recoverable image versions and record the matching database restore time.",
      ha: "Use Health Check and at least two workers for instance failure. One S2 database remains a shared dependency. The baseline makes no zone-resiliency claim.",
      dr: "Rebuild the web plan in the recovery region. Restore SQL and approved image versions, recreate subnet rules, then validate the custom hostname before DNS cutover.",
    },
    network: {
      paths: [
        ["Visitor", "HTTPS 443", 0, "Public hostname", "Redirect plain HTTP and require TLS", "Confirm an anonymous product read succeeds and a publishing request requires authorization."],
        [0, "TDS 1433", 1, "Integration subnet", "Use the SQL service endpoint and Proxy connection policy", "Query the published view with managed identity. Verify a client outside the allowed subnet cannot connect."],
        [0, "HTTPS 443", 2, "Media container", "Restrict Blob reads to the web identity", "Serve an image through the website and confirm direct anonymous Blob access fails."],
        ["Publisher", "HTTPS 443", 2, "Publishing subnet", "Allow writes only through the approved publishing path", "Upload a test object, inspect its content type and verify the publisher cannot change the storage firewall."],
        [0, "HTTPS 443", 3, "Diagnostic export", "Keep credentials and visitor identifiers out of logs", "Find a synthetic request by correlation ID and verify no session cookie appears."],
      ],
      logs: ["HTTP logs and SQL diagnostics", "Join route, status and dependency timing", "Use a test product ID to distinguish database waits from media delays."],
      monitor: ["Unhealthy worker count", "Any unhealthy worker for five minutes", "Inspect the health endpoint and SQL dependency before adding capacity."],
    },
    update: {
      title: "Warm and validate a staging slot",
      change: "Deploy to a restricted staging slot on the same plan. Use a separate identity, test database and slot-specific settings. Warm the candidate and rehearse the reverse swap.",
      reference: ["App Service deployment slots", "https://learn.microsoft.com/en-us/azure/app-service/deploy-staging-slots"],
      paths: [
        ["Release pipeline", "HTTPS 443", "Staging slot", "Restricted deployment endpoint", "Publish only to the candidate slot", "Confirm the build identity cannot swap production traffic without approval."],
        ["Staging slot", "TDS 1433", "Test SQL database", "Nonproduction data", "Use the slot identity and a masked dataset", "Verify access to the production database is denied before the swap."],
        ["Release approver", "HTTPS 443", 0, "Production control plane", "Approve a swap after smoke tests", "Test production settings during warm-up without issuing writes. Confirm each slot keeps the expected identity after swap."],
      ],
      validate: "Swap a candidate that can read both supported schema versions. Send 100 product requests and then swap back. Require all responses to match the release manifest and no writes from staging.",
      controls: [0, 0, 3, 0],
      basis: "Add 3 GB for monthly staging traces at 300,000 test requests of 10 KB each. The slot shares existing workers. Price its isolated test database and any extra worker capacity separately.",
    },
    book: {
      security: [
        ["Web entry", "Separate anonymous catalogue reads from privileged authoring actions.", "Check a signed-out visitor cannot invoke an administrative endpoint."],
        ["SQL permissions", "Grant the web identity permission to read published views only.", "Verify a query against unpublished inventory fails."],
        ["Media publishing", "Separate upload rights from the website’s read identity.", "Try replacing an image from the read-only website identity and require denial."],
      ],
      audit: [
        ["HTTP requests", "Retain route, status, worker and dependency duration.", "Find errors concentrated on one instance after deployment."],
        ["Database auditing", "Record grant changes, failed connections and publishing writes.", "Identify changes made outside the approved release window."],
        ["Storage logs", "Capture actor, operation, object path and version ID.", "Reconcile unexpected image replacements against publishing jobs."],
      ],
      governance: [
        ["Site owner", "Track domain and certificate validity.", "Test the public hostname monthly and after each binding change."],
        ["Database owner", "Require compatible schema changes.", "Archive old and new application test results with each migration."],
        ["Web operations", "Review worker demand alongside SQL consumption.", "Compare peak concurrent requests, DTUs and cost each month."],
      ],
      data: "Keep web workers stateless. Version catalogue images and retain database backups long enough to recover a consistent release.",
      availability: ["One web instance stops serving the health path.", "In a two-worker test plan, fail one instance and wait for Health Check to remove it.", "Verify 100 consecutive successful requests through the remaining worker."],
      recovery: ["Record the last good release, SQL restore time and image manifest.", "Recreate the plan and network, then restore SQL and the selected image versions.", "Compare product prices and image hashes for 50 known products.", "Reconcile edits in the recovery database and switch DNS back after checking certificate bindings."],
      extra: "A warm standby requires another plan, database and image replica. Check network and backup charges for a cold restore.",
      scenario: { name: "Add a third web worker", index: 0, value: 3, rationale: "Keep two workers available during maintenance while holding database and media capacity constant." },
    },
    controlSources: [0, 1],
  },
  {
    id: "queue-workers", category: "apps", region: "eastus",
    design: {
      title: "Service Bus queue and background workers", owner: "Order processing", environment: "production",
      purpose: "Absorb order bursts in a Service Bus queue. Competing Azure Functions workers produce one durable receipt per order and isolate failed jobs for review.",
      source: "https://learn.microsoft.com/en-us/azure/architecture/patterns/competing-consumers",
      waf: "Interrupt a worker between the Blob write and queue settlement. Confirm redelivery leaves exactly one valid receipt.",
      caf: "The order team owns message format and replay approval. The platform team manages queue access, capacity, diagnostics and worker identity.",
      lever: "Measure lock renewals and retries alongside execution time. Sending compact job references avoids multiple 64 KB billing units.",
      exclusions: "Add the upstream order system, empty polls, failed attempts, lock renewals, storage transactions, transfer and any standby workers. Basic queues use public service endpoints.",
      nodes: [
        ["Service Bus queue", "network", -1, ["Basic queue operations in millions"], [0.45], "RE", "Ready"],
        ["Functions workers", "app", 0, ["Flex worker GB-seconds", "Flex executions in tens"], [75.4, 1.1], "PE", "Adopt"],
        ["Order receipts", "blob", 1, ["Receipt objects"], [2.08], "SE", "Secure"],
        ["Host storage", "blob", 1, ["Function host objects"], [0.104], "RE", "Ready"],
        ["Log Analytics", "monitor", 1, ["Log Analytics ingestion"], [57.5], "OE", "Manage"],
      ],
    },
    assumption: "Each job of up to 64 KB uses one send, one locked receive and one completion. Assume one on-demand Flex execution per job, a 2 GB instance with concurrency one, and the full monthly execution and GB-second grants. Retain 100 GB of receipts and 5 GB of host objects in Hot LRS.",
    inputs: [
      { label: "Jobs per month (millions)", initial: 3, min: 1, max: 100, step: 1 },
      { label: "Billed time per job (ms)", initial: 500, min: 100, max: 30000, step: 100 },
      { label: "Log ingestion (GB)", initial: 30, min: 5, max: 5000, step: 5 },
    ],
    drafts(region, [jobs, duration, gb]) {
      return [
        meter(region, "Basic queue operations in millions", "Service Bus", "Basic Messaging Operations", "Integration", "Queue", 3 * jobs, { skuEquals: "Basic" }),
        ...flex(region, jobs * 1000000, duration),
        blob(region, "Receipt objects", 100),
        blob(region, "Function host objects", 5),
        logs(region, gb),
      ];
    },
    route: {
      source: "Order producer",
      steps: [
        { node: 0, boundary: "Order queue", action: "Send a compact job with a stable order ID and wait for the broker to acknowledge it." },
        { node: 1, boundary: "Locked delivery", action: "Deliver the job over the worker’s outbound AMQP connection. Keep the message locked while the worker processes it." },
        { node: 2, boundary: "Receipt container", action: "Create a receipt conditionally by order ID. Verify existing content on redelivery and complete the message only after a durable write." },
      ],
    },
    flow: {
      payloads: ["Order command", "Locked message", "Conditional receipt write", "Host state", "Job telemetry"],
      gates: [["Order producer", 0, "Queue sender only"], ["Worker identity", 0, "Queue receiver only"], ["Receipt writer", 2, "Create by job ID"]],
    },
    operations: {
      security: "Disable local key access and use queue-scoped sender and receiver roles. Grant the Function identity its host storage permissions separately from receipt writes.",
      storage: "Use a 100 GB Hot LRS receipt container and 5 GB of Hot LRS storage in a separate Functions host account. Keep the producer ledger for replay after expiry.",
      ha: "Bound worker concurrency to protect storage. Use Peek-Lock delivery and conditional writes so a replacement worker can safely retry a job after lock loss.",
      dr: "Recreate the queue and workers elsewhere. Recover receipts and resend only orders absent from the receipt ledger. Basic has no cross-region message replica.",
    },
    network: {
      paths: [
        ["Order producer", "AMQPS 5671", 0, "Queue namespace", "Authenticate the sender with Microsoft Entra ID", "Publish a synthetic order and verify that the sender cannot receive from the queue."],
        [1, "AMQPS 5671", 0, "Worker connection", "Receive with a lock and settle after storage confirms", "Stop a worker after its write and trace redelivery of the same job ID."],
        [1, "HTTPS 443", 2, "Receipt container", "Use a conditional create on a stable order key", "Submit the same job twice. Verify one receipt and compare its hash with both attempts."],
        [1, "HTTPS 443", 3, "Runtime storage", "Isolate host state from business objects", "Restart the Function and confirm the host can obtain its lease without expanding receipt permissions."],
        [1, "HTTPS 443", 4, "Job diagnostics", "Collect duration and delivery count without order contents", "Find a failed execution by job ID and verify no customer data was logged."],
      ],
      logs: ["Worker attempt records", "Group by job ID and delivery count", "Compare failed settlements with receipt writes before replaying orders."],
      monitor: ["Oldest unprocessed job", "Age exceeds five minutes", "Check storage throttling, worker exceptions and dead-letter growth before scaling."],
    },
    update: {
      title: "Controlled replay from the dead-letter queue",
      change: "Record the rejection reason and delivery count. Permit a separate recovery operator to inspect failed jobs, check receipts and resubmit corrected jobs under the original business ID.",
      reference: ["Service Bus dead-letter queues", "https://learn.microsoft.com/en-us/azure/service-bus-messaging/service-bus-dead-letter-queues"],
      paths: [
        ["Recovery operator", "AMQPS 5671", 0, "Dead-letter subqueue", "Use temporary recovery privileges", "Confirm ordinary producers cannot inspect quarantined messages. Retain the original until the replacement is acknowledged."],
        ["Replay tool", "HTTPS 443", 2, "Duplicate check", "Read the receipt before resubmission", "Withhold a completed order from replay and record the supporting receipt hash."],
      ],
      validate: "Process ten malformed jobs. Correct nine and resubmit them twice. Require nine unique receipts, one quarantined job and an audit record of every replay attempt.",
      controls: [0, 0, 1, 10],
      basis: "Add 1 GB for 100,000 monthly replay records at 10 KB each and 10 GB of Cool GRS manifest copies. Extra queue operations, validation runs and copy transactions are separate.",
    },
    book: {
      security: [
        ["Submission", "Restrict send rights to the order-producing identity.", "Verify that an unassigned identity cannot enqueue an order."],
        ["Processing", "Use a receiver identity limited to this queue.", "Test that the worker cannot send a replacement message."],
        ["Receipt integrity", "Use a scoped writer and conditional creation by immutable business ID.", "Test a conflicting payload with the same ID and retain the original receipt."],
      ],
      audit: [
        ["Producer ledger", "Retain order ID, accepted timestamp and broker acknowledgement.", "Find accepted orders missing a matching receipt."],
        ["Worker attempts", "Record execution ID, lock loss, delivery count and elapsed time.", "Separate slow processing from completion failures."],
        ["Dead-letter queue", "Collect failure category, replay decision and approver.", "Find jobs returned to quarantine after replay."],
      ],
      governance: [
        ["Order owner", "Define job expiry and schema compatibility.", "Test old messages on every worker release."],
        ["Operations", "Review dead-letter backlog and block automated replay loops.", "Record daily queue age and disposition of the oldest failed jobs."],
        ["Platform owner", "Set job concurrency and alert limits.", "Review retry cost and saturation monthly."],
      ],
      data: "Treat the producer ledger and validated receipts as the durable record. Queue expiry and settlement can remove the message itself.",
      availability: ["A worker fails after writing a receipt.", "Terminate a test worker before completion and wait for lock expiry.", "The replacement verifies the receipt, completes the job and creates no second output."],
      recovery: ["Pause consumers and preserve the last confirmed order sequence.", "Recreate the namespace, permissions, host account and workers in the target region.", "Restore receipts, replay gaps from the source and reconcile every accepted order.", "Drain the recovery queue and move producers back before enabling the original workers."],
      extra: "Price a secondary namespace, independent receipt copies, recovery compute and a durable upstream ledger if absent.",
      scenario: { name: "Process six million orders", index: 0, value: 6, rationale: "Double the queue operations and worker executions. Revisit the fixed storage and log assumptions if receipts accumulate." },
    },
    controlSources: [1, 2],
  },
  {
    id: "sftp-ingestion", category: "data", region: "eastus",
    design: {
      title: "Partner file intake over SFTP", owner: "Data exchange", environment: "production",
      purpose: "Accept partner files directly into Azure Blob Storage over SFTP. Validate committed uploads with Event Grid and Azure Functions before releasing them to downstream systems.",
      source: "https://learn.microsoft.com/en-us/azure/storage/blobs/secure-file-transfer-protocol-support",
      waf: "Test interrupted transfers and duplicate notifications. A file enters the accepted set only after its size, format and manifest match.",
      caf: "Assign a separate storage local user and SSH key to each partner. Record who can open transfer windows and change partner permissions.",
      lever: "Compare the enabled window with actual transfer times. Azure bills for enabled hours even when no partner is connected.",
      exclusions: "Budget storage transactions, retries, additional scanning, outbound transfers, private DNS and the scheduling mechanism separately. The recovery copy excludes replication and retrieval operations.",
      nodes: [
        ["Blob SFTP endpoint", "network", -1, ["SFTP enabled hours"], [72], "CO", "Plan"],
        ["Landing container", "blob", 0, ["Hierarchical namespace capacity"], [10.4], "SE", "Secure"],
        ["Event Grid", "network", 1, ["Event operations in 100K blocks"], [2.94], "RE", "Ready"],
        ["Validation function", "app", 2, ["Flex worker GB-seconds", "Flex executions in tens"], [23.4, 0.3], "PE", "Adopt"],
        ["Accepted files", "blob", 3, ["Validated objects"], [10.4], "SE", "Secure"],
        ["Host storage", "blob", 3, ["Function host objects"], [0.104], "RE", "Ready"],
        ["Log Analytics", "monitor", 3, ["Log Analytics ingestion"], [34.5], "OE", "Manage"],
      ],
    },
    assumption: "One hierarchical namespace account with SFTP enabled eight hours a day for 30 days by default. Each file generates two events, two advanced filter evaluations and one delivery, each under 64 KB. A single 2 GB Flex invocation runs for 500 billed ms per committed file. Assume unused monthly grants, equal landing and accepted capacity, 5 GB host storage and 20 GB logs.",
    inputs: [
      { label: "SFTP enabled hours", initial: 240, min: 1, max: 730, step: 1 },
      { label: "Uploads (100,000 files)", initial: 10, min: 1, max: 500, step: 1 },
      { label: "Average GB per copy", initial: 500, min: 10, max: 50000, step: 10 },
    ],
    drafts(region, [hours, files, gb]) {
      // Azure publishes the SFTP Hour Enabled meter as unit "1", so its
      // quantity is enabled hours in usage, independent of the 730-hour month.
      return [
        meter(region, "SFTP enabled hours", "Storage", "SSH File Transfer Protocol LRS Hour Enabled", "Storage", "Intake", hours,
          { productName: "Blob Features", skuEquals: "SSH File Transfer Protocol LRS" }),
        meter(region, "Hierarchical namespace capacity", "Storage", "Hot LRS Data Stored", "Storage", "Intake", gb,
          { productName: "Azure Data Lake Storage Gen2 Hierarchical Namespace", skuEquals: "Hot LRS" }),
        meter(region, "Event operations in 100K blocks", "Event Grid", "Standard Operations", "Internet of Things", "Routing", 5 * files,
          { productName: "Event Grid", skuEquals: "Standard" }),
        ...flex(region, files * 100000, 500),
        blob(region, "Validated objects", gb),
        blob(region, "Function host objects", 5),
        logs(region, 20),
      ];
    },
    route: {
      source: "Partner SFTP client",
      steps: [
        { node: 0, boundary: "Partner access", action: "Check the server host key. Authenticate as the partner’s storage local user and open a file in the assigned container." },
        { node: 1, boundary: "Landing account", action: "Write the payload to a unique name and close the file. The initial empty object remains ineligible for processing." },
        { node: 2, boundary: "Event subscription", action: "Select BlobCreated events where data.api is SftpCommit and the path belongs to the intake container." },
        { node: 3, boundary: "Validation worker", action: "Verify the event source, fetch the committed object by ETag and compare its checksum with the trusted manifest." },
        { node: 4, boundary: "Release account", action: "Create a validated output only once. Leave rejected files isolated and record the failed check." },
      ],
    },
    flow: {
      payloads: ["SSH session", "Uploaded file", "Commit event", "Validation request", "Verified file", "Host state", "Processing evidence"],
      gates: [["Partner", 0, "SSH key and source network"], ["Storage local user", 1, "Assigned container only"], ["Validator identity", 4, "Conditional output write"]],
    },
    operations: {
      security: "Restrict public SFTP access to approved partner IPs. Disable local-user password access and use a different key and container per partner. Reserve release writes for the validation identity.",
      storage: "Keep 500 GB of Hot LRS hierarchical landing data and 500 GB of Hot LRS accepted data in separate accounts. Reserve another 5 GB Hot LRS for the Functions host.",
      ha: "Retry delivery errors through Event Grid and check for missing notifications against a file manifest. LRS cannot protect the intake service against a zone outage.",
      dr: "Recreate partner identities and container scopes at the recovery account. Verify its host key with partners and request retransmission of any unverified files.",
    },
    network: {
      paths: [
        ["Partner client", "SFTP 22", 0, "Partner perimeter", "Require the approved key and source IP", "Verify the host key and confirm a connection from an unapproved network fails."],
        [0, "Storage service", 1, "Container scope", "Allow creation only within the partner’s assigned container", "Attempt access to another partner’s path. Confirm its name and data remain inaccessible."],
        [1, "Azure event", 2, "System topic", "Restrict the subscription to the intake account", "Trace an upload from initial creation through final commit and verify the source resource ID."],
        [2, "HTTPS 443", 3, "Function trigger", "Filter for completed files before invocation", "Pause a transfer and confirm no validation starts for the initial empty blob."],
        [3, "HTTPS 443", 1, "Intake read", "Read only the object version identified by the ETag", "Replace a test file before processing and require a failed precondition instead of validating changed bytes."],
        [3, "HTTPS 443", 4, "Accepted data", "Publish only validated output by unique file ID", "Replay a notification and verify that the accepted file is unchanged."],
        [3, "HTTPS 443", 5, "Host storage", "Separate function runtime state from partner data", "Verify the host can restart with no local partner credentials."],
        [3, "HTTPS 443", 6, "Audit export", "Record the validation result without file contents", "Find the validation for one client file ID and confirm no content was logged."],
      ],
      logs: ["Storage access and function outcomes", "Correlate partner, ETag and receipt ID", "Restrict access to paths and exclude customer file contents."],
      monitor: ["Unverified committed files", "A file remains unverified for 15 minutes", "Compare delivery failures with rejected checksums before requesting a resend."],
    },
    update: {
      title: "Reconcile committed uploads against receipts",
      change: "Run a scheduled reconciliation after every transfer window. Match committed files to validation receipts and replay missing work only after checking the trusted manifest.",
      reference: ["SFTP events in Azure Blob Storage", "https://learn.microsoft.com/en-us/azure/event-grid/event-schema-blob-storage"],
      paths: [
        ["Reconciliation job", "HTTPS 443", 1, "Intake inventory", "List completed files for one partner at a time", "Exclude incomplete files and compare settled ETags against the partner manifest."],
        ["Reconciliation job", "HTTPS 443", 4, "Receipt inventory", "Read release receipts without modifying accepted data", "Remove a synthetic receipt and check that the job flags exactly one missing item."],
      ],
      validate: "Interrupt one of 100 uploads. Suppress one completed file’s notification in the test environment. Reconcile the 99 completed files and require 99 unique receipts with no partial output.",
      controls: [0, 0, 1, 20],
      basis: "Allow 1 GB of extra audit ingestion for one million matching records at 1 KB each and 20 GB of Cool GRS manifests. Add reconciliation compute, list requests and copy operations separately.",
    },
    book: {
      security: [
        ["Partner connection", "Verify storage host keys and authorize SSH public keys by local user.", "Replace one partner’s key and ensure the old key no longer connects."],
        ["Landing isolation", "Assign the least possible local-user permissions per container. A home directory alone does not isolate data.", "Test another partner’s container by direct path and require denial."],
        ["Release identity", "Use managed identity to write the separate accepted account.", "Verify no SFTP user can create or replace a published file."],
      ],
      audit: [
        ["Storage diagnostics", "Record local user, source address, operation and commit time.", "Flag transfers outside scheduled windows."],
        ["Event delivery", "Capture failed delivery counts and dead-letter locations.", "Trace a missing receipt from the commit event to the Function invocation."],
        ["Validation receipts", "Store a stable file ID, ETag, manifest match and decision.", "Reconcile duplicate notifications and mismatched checksums before release."],
      ],
      governance: [
        ["Partner manager", "Maintain a register of user keys, IPs and expiry dates.", "Reconfirm ownership quarterly and remove terminated partners immediately."],
        ["Data custodian", "Approve landing and rejection retention periods.", "Review expired files and exception records monthly."],
        ["Integration owner", "Schedule and confirm SFTP enablement windows.", "Compare billed hours with approved windows after each month."],
      ],
      data: "Treat intake files as untrusted until validation. Protect receipts and manifests separately so retries cannot publish an incomplete upload.",
      availability: ["A client disconnects during upload.", "Stop a test transfer halfway and reconnect with a new file ID.", "Only the complete retransmission reaches the accepted account and receives one receipt."],
      recovery: ["Preserve partner contacts, authorized public keys, manifests and receipt IDs.", "Recover landing and release accounts, network rules, event filters and validation identity.", "Exchange the recovery endpoint and verified host key. Reconcile all files since the last checkpoint.", "Close the temporary transfer window, copy verified changes back and agree the cutback time with each partner."],
      extra: "Include the second account, any overlapping SFTP hours, independent data copies and partner retransmission costs.",
      scenario: { name: "Offer continuous SFTP access", index: 0, value: 730, rationale: "Compare the scheduled intake window with an always-enabled endpoint while keeping file counts and capacity constant." },
    },
    controlSources: [3, 4],
  },
];
