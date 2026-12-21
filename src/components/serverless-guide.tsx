"use client";

import { useState } from "react";
import { apiProfiles, defaultApiProfile } from "@/lib/cost-models/serverless";
import { Icon } from "./calculator/icons";
import { FlowArrow, useFlowMotion } from "./flow-motion";
import s from "./serverless-guide.module.css";

const learn = "https://learn.microsoft.com/en-us/azure/";
const sources = {
  edge: ["Gateway tiers", "api-management/api-management-features"],
  auth: ["Validate Entra tokens", "api-management/validate-azure-ad-token-policy"],
  identity: ["Gateway managed identity", "api-management/authentication-managed-identity-policy"],
  backend: ["Restrict calling applications", "app-service/configure-authentication-provider-aad"],
  network: ["Functions networking", "azure-functions/functions-networking-options"],
  functions: ["Functions hosting plans", "azure-functions/functions-scale"],
  cosmos: ["Request units", "cosmos-db/request-units"],
  outbox: ["Transactional outbox", "architecture/databases/guide/transactional-out-box-cosmos"],
  hubs: ["Event Hubs quotas", "event-hubs/event-hubs-quotas"],
  meters: ["Event metering", "event-hubs/event-hubs-faq"],
  replay: ["Checkpoints and retries", "azure-functions/functions-reliable-event-processing"],
  host: ["Functions host storage", "azure-functions/storage-considerations"],
  lrs: ["Storage redundancy", "storage/common/storage-redundancy"],
  backup: ["Cosmos DB restore", "cosmos-db/continuous-backup-restore-introduction"],
  logs: ["Log retention", "azure-monitor/logs/data-retention-configure"],
  gatewayHA: ["API Management reliability", "reliability/reliability-api-management"],
  functionsHA: ["Functions reliability", "reliability/reliability-functions"],
  eventsHA: ["Event Hubs recovery", "reliability/reliability-event-hubs"],
  dataHA: ["Cosmos DB recovery", "cosmos-db/disaster-recovery-guidance"],
};
type Source = keyof typeof sources;

function References({ items }: { items: Source[] }) {
  return <div className={s.references}>
    <strong>Microsoft Learn</strong>
    {items.map(key => <a key={key} href={learn + sources[key][1]}>{sources[key][0]}</a>)}
  </div>;
}

type Step = {
  label: string;
  boundary: string;
  icon: string;
  action: string;
  price: string;
  test: string;
  docs: Source[];
};
type Path = { name: string; summary: string; steps: Step[] };

const paths: Path[] = [
  {
    name: "API request",
    summary: "Follow a write request from an external caller to its durable record in the selected region.",
    steps: [
      {
        label: "API client", boundary: "External caller", icon: "app",
        action: "Send an HTTPS request with a Microsoft Entra access token, a unique operation ID and an idempotency key. Reuse that key when retrying the same operation.",
        price: "Growth starts at 10 million calls per month. Choose Starter for one million. Count retries, polling and rejected requests separately when reconciling gateway traffic.",
        test: "Repeat the same request after a timeout. The API should return the original operation ID. Reject a reused key with a different payload.",
        docs: ["auth"],
      },
      {
        label: "API Management", boundary: "Public edge", icon: "network",
        action: "Validate token issuer, audience, expiry and required scope. Enforce a payload limit, remove caller-supplied identity headers and pass only validated tenant context to the backend.",
        price: "Consumption bills calls. This design uses a public gateway. The tier lacks private inbound endpoints, virtual network access to isolated backends and built-in regional failover.",
        test: "Send an expired token and a token from the wrong tenant. Both must fail before the Function runs. Check gateway denials against backend invocation counts.",
        docs: ["edge", "auth", "identity"],
      },
      {
        label: "Azure Functions", boundary: "Application identity", icon: "app",
        action: "Require a backend token issued to the gateway’s managed identity. Authorize the requested tenant and object again. Validate the schema and derive a stable partition key before writing.",
        price: "Model one HTTP invocation per call on classic Consumption. Each uses an estimated 0.12 GB-s. For example, 0.5 GB for 240 ms gives 0.12 GB-s. Measure actual billed memory and duration.",
        test: "Call the Function directly without the gateway identity. Require denial. Check cold-start latency and dependency timeouts under a burst before setting client timeouts.",
        docs: ["backend", "functions", "network"],
      },
      {
        label: "Cosmos DB", boundary: "Operational data", icon: "sql",
        action: "Store the operation ID, request digest and pending event IDs in one logical partition. The Function reads these pending records to publish events and retry interrupted sends.",
        price: "Provision throughput independently of requests. Measure request units (RU) for the initial write, state update, reads and retries. A 1 KB point read costs about one RU. Writes and queries need their own measurements.",
        test: "Interrupt the Function after the database commit. A retry should resume the pending send. Alert on stranded records and budget a repair worker if callers cannot guarantee retries.",
        docs: ["cosmos", "outbox"],
      },
    ],
  },
  {
    name: "Async events",
    summary: "Acceptance confirms the handoff to Event Hubs. Track business completion separately through the consumer.",
    steps: [
      {
        label: "Publisher", boundary: "Same Function", icon: "app",
        action: "The Function publishes each event with a stable ID, sequence number and record reference. After Event Hubs acknowledges the send, the Function marks it sent and returns HTTP 202 with the operation ID. Scope send access to this hub.",
        price: "Starter emits one event per call, Growth emits three and High traffic emits ten. All use the same HTTP invocation for the send. A separate outbox relay adds compute, database reads and checkpoint storage.",
        test: "Drop the acknowledgement after a successful send. Replaying the operation can deliver the event twice. Reconcile pending operations against the IDs that consumers processed.",
        docs: ["outbox", "replay"],
      },
      {
        label: "Event Hubs", boundary: "Stream boundary", icon: "network",
        action: "Keep related events on the same partition when order matters. Scale for the busiest partition and measure both event count and bytes. Use separate consumer groups for independent readers.",
        price: "Standard charges for provisioned throughput units (TU) and ingress. Each event up to 64 KB consumes one billable ingress event. Larger messages consume multiple units. Capture and long-term exports cost extra.",
        test: "Load-test the peak, monitor throttling and compare each reader’s oldest unprocessed event with the retention window. A second full reader increases egress.",
        docs: ["hubs", "meters"],
      },
      {
        label: "Consumer", boundary: "Separate identity", icon: "aks",
        action: "Authorize only the reader identity. Validate the schema, deduplicate on event ID, apply the business change and record the processed ID atomically where possible. Use idempotent calls for external effects.",
        price: "The downstream worker, its target system and error handling sit outside the estimate. Price its execution count, batch size, duration, storage and replay traffic separately.",
        test: "Restart the reader after applying a change but before checkpointing. Replay 1,000 duplicates and require zero duplicate business effects. Quarantine invalid events with their IDs and failure reasons.",
        docs: ["replay"],
      },
      {
        label: "Checkpoint", boundary: "Recovery state", icon: "disk",
        action: "Advance the partition checkpoint only after processing succeeds or the event is safely quarantined. Give each consumer group a dedicated checkpoint location with scoped write access.",
        price: "Budget the consumer’s checkpoint account, leases, writes and quarantine separately. The Function host capacity allowance covers the HTTP app only.",
        test: "Recover from an older checkpoint, then compare business records with the accepted IDs. If the stream has expired, recover from the retained source records or a separately funded archive.",
        docs: ["replay", "eventsHA"],
      },
    ],
  },
  {
    name: "Runtime & logs",
    summary: "Follow runtime state read from storage by the Function host, then diagnostics sent to Log Analytics and alerts delivered to the on-call team.",
    steps: [
      {
        label: "Host storage", boundary: "Runtime state read", icon: "blob",
        action: "Keep the Function host account in the app region. Protect the containers the runtime manages and deploy immutable application packages from a separate release repository.",
        price: "Each profile includes 5 GB of Hot LRS blob capacity. Storage operations, any Azure Files content share, queues, tables, backups and a second account require additional estimates.",
        test: "Redeploy to an isolated test account and verify startup and trigger health. A lifecycle rule that deletes host data can disable the application.",
        docs: ["host", "lrs"],
      },
      {
        label: "Function host", boundary: "Telemetry producer", icon: "app",
        action: "Record a correlation ID, stage, outcome, elapsed time, dependency status and retry count. Suppress tokens, request bodies, secrets and personal data before exporting telemetry.",
        price: "Use the measured size of ingested records after filtering. Include failed calls and any additional dependency traces when estimating log volume.",
        test: "Send a synthetic request with a recognizable marker. Follow the operation ID across services and verify that sensitive marker values never arrive in logs.",
        docs: ["host", "logs"],
      },
      {
        label: "Log Analytics", boundary: "Diagnostics", icon: "monitor",
        action: "Route selected diagnostics into a restricted workspace. Correlate gateway failures, dependency latency, database throttles and consumer lag. Keep an independent source of accepted operation IDs.",
        price: "The reference profiles assume 5 GB, 15 GB and 50 GB of monthly ingestion. Verify available allowances across the billing scope. Price extended retention, export and alert rules separately.",
        test: "Measure daily ingestion by table and compare it with the monthly plan. Review retention by table because included periods can differ.",
        docs: ["logs"],
      },
      {
        label: "On-call team", boundary: "Operations", icon: "search",
        action: "Give responders read access to the required diagnostics. Separate incident investigation from permission to alter routing, replay events or restore production data.",
        price: "Budget synthetic probes, notifications, long-term audit storage and on-call coverage separately. Test each dependency from outside the primary region.",
        test: "Stop a test consumer. Check that the alert identifies the partition, last processed ID and time remaining before expiry. Record detection and recovery times.",
        docs: ["logs", "eventsHA"],
      },
    ],
  },
];

function FlowExplorer() {
  const [playing, toggle] = useFlowMotion();
  const [route, setRoute] = useState(0);
  const [selected, setSelected] = useState(1);
  const path = paths[route];
  const step = path.steps[selected];
  return <div className={s.explorer}>
    <div className={s.chart}>
      <div className={s.toolbar}>
        <div role="group" aria-label="Trace a serverless path" className={s.switches}>
          {paths.map((entry, i) =>
            <button key={entry.name} type="button" onClick={() => { setRoute(i); setSelected(0); }}
              aria-pressed={i === route}>{entry.name}</button>)}
        </div>
        <button type="button" onClick={toggle} className={s.play}>{playing ? "Pause animation" : "Play animation"}</button>
      </div>
      <p>{path.summary}</p>
      <ol className={s.flow} aria-label={path.name}>
        {path.steps.map((node, i) => <li key={node.label}>
          {i > 0 && <svg viewBox="0 0 32 14" aria-hidden="true" className={s.wire}>
            <FlowArrow d="M0 7H30" color="currentColor" dotColor="#69f5d2" playing={playing} index={i} duration={1.65} radius={2.6} />
          </svg>}
          <button type="button" aria-pressed={selected === i} aria-controls="api-inspector" onClick={() => setSelected(i)}>
            <span className={s.step}><Icon name={node.icon} size={20} />0{i + 1}</span>
            <strong>{node.label}</strong><small>{node.boundary}</small>
          </button>
        </li>)}
      </ol>
    </div>
    <div id="api-inspector" className={s.inspector} aria-live="polite">
      <h3>{step.label} <span>· {step.boundary}</span></h3>
      <div className={s.columns}>
        <div><h4>What happens</h4><p>{step.action}</p></div>
        <div><h4>What to price</h4><p>{step.price}</p></div>
        <div><h4>How to verify</h4><p>{step.test}</p></div>
      </div>
      <References items={step.docs} />
    </div>
  </div>;
}

const rate = (millions: number) => (millions * 1_000_000 / (30 * 86_400)).toFixed(2);
const profiles = apiProfiles.map(({ id, name, values: [gb, calls, units, events, throughput, storage] }) => ({
  id, name, url: "/?model=serverless-api&profile=" + id + "#cost-models",
  usage: {
    "API calls": calls + "M",
    "Mean calls/s": rate(calls),
    "Function executions": calls + "M",
    "Compute at 0.12 GB-s per call": calls < 10 ? calls * 120 + "K GB-s" : calls * 0.12 + "M GB-s",
    "Events per call": events,
    "Monthly events": calls * events + "M",
    "Mean events/s": rate(calls * events),
    "Event Hubs Standard": units + " TU",
    "Cosmos DB RU/s": throughput.toLocaleString("en-US"),
    "Data and indexes": storage + " GB",
    "Host blobs · Hot LRS": "5 GB",
    "Log ingestion": gb + " GB",
  },
}));
const metrics = Object.keys(profiles[0].usage) as (keyof typeof profiles[number]["usage"])[];

export function ServerlessGuide() {
  return <section className={s.guide} aria-labelledby="api-guide" id="serverless-guide">
    <div className={s.eyebrow}>Single-region design</div>
    <h2 id="api-guide">How does a request become a business event?</h2>
    <p className={s.intro}>Select a path and a component to inspect the trust boundary, cost assumptions and failure test. These controls describe a proposed deployment. The quote provisions no resources.</p>
    <FlowExplorer />
    <div className={s.notice}>
      <strong>What happens if a write succeeds but the event fails?</strong>
      <p>Cosmos DB and Event Hubs commit independently. Keep the operation pending, return a retryable failure and resume with the same key. For automatic background retries, store the event with the business record in the same container and logical partition, then run a monitored outbox relay. Price that worker separately.</p>
    </div>

    <h2>How does traffic volume affect the estimate?</h2>
    <p className={s.intro}>The default profile is {defaultApiProfile.name}. Select a column heading to price a different workload. Mean rates use a 30-day traffic window. The quote uses 730 hours for provisioned capacity. These starting quantities precede free allowances and stay fixed when you edit a quote.</p>
    <div className={s.sizing}>
      <table aria-label="Serverless reference workload assumptions">
        <thead><tr><th scope="col">Workload</th>{profiles.map(profile =>
          <th key={profile.id} scope="col"><a href={profile.url}>{profile.name}</a></th>)}</tr></thead>
        <tbody>{metrics.map(metric => <tr key={metric}><td>{metric}</td>
          {profiles.map(profile => <td key={profile.id}>{profile.usage[metric]}</td>)}</tr>)}</tbody>
      </table>
      <aside>
        <h3>Would two throughput units handle a burst?</h3>
        <p>Each Standard TU allows up to 1 MB/s or 1,000 events/s of ingress, whichever limit comes first. At ten times the High traffic average, about 1,929 events/s fit under the count limit of 2,000.</p>
        <p>At 2 KB per event, the same burst sends about <strong>3.86 MB/s</strong>. That exceeds 2 MB/s. Test at least four TUs before adding headroom. Check reader egress, partition skew and throttled requests too.</p>
        <p>For Cosmos DB, measure RU per operation at peak. At 193 calls/s and an illustrative 12 RU per call, the API alone needs 2,316 RU/s before retries. Test hot partitions even when the total appears to fit.</p>
        <References items={["hubs", "cosmos"]} />
      </aside>
    </div>

    <h2>How should the workload be protected?</h2>
    <p className={s.intro}>All three profiles use one region. A standby region and end-to-end zone protection require a different design.</p>
    <div className={s.chapters}>
      <details open>
        <summary>Storage lifecycle and recovery copies</summary>
        <dl>
          <dt>Function host</dt>
          <dd>Allow 5 GB of Hot LRS blob capacity in each profile. Keep runtime containers separate from application data. Exclude host blobs from automatic deletion and tiering. LRS replicates within a datacenter. Account loss can stop the host, so retain a deployable package and infrastructure definitions independently.</dd>
          <dt>Operational records</dt>
          <dd>Set an explicit business retention period. For example, keeping one 1 KB record per call for 30 days needs about 1 GB, 10 GB or 50 GB before indexes, event references and retry history. Check the 10 GB, 25 GB and 100 GB budgets against measured growth. Expire idempotency keys only after the longest supported retry and replay window.</dd>
          <dt>Stream and replay</dt>
          <dd>Start with a 24-hour replay window and alert when the oldest outstanding event reaches 12 hours. Standard retains events for up to seven days. Add Capture or another durable archive if recovery needs longer history. Limit access to checkpoints, archive and quarantine, and test replay before deleting old copies.</dd>
          <dt>Backups and logs</dt>
          <dd>For a seven-day recovery window, evaluate continuous backup for Cosmos DB and test a point-in-time restore into an isolated account. Verify the latest restorable timestamp and fund restore charges. Review log retention per table, set deletion dates and restrict audit exports. A database restore cannot recover expired events or recreate the gateway.</dd>
        </dl>
        <References items={["host", "lrs", "backup", "hubs", "logs"]} />
      </details>
      <details>
        <summary>Security boundaries and access tests</summary>
        <dl>
          <dt>Internet to gateway</dt>
          <dd>Terminate TLS at API Management. Require Entra tokens, validate tenant, audience and scopes, limit request size and apply abuse controls. Test an unauthorized tenant, oversized payload and replayed operation. A public gateway does not provide a Web Application Firewall by itself.</dd>
          <dt>Gateway to application</dt>
          <dd>Use a separate backend audience and allow the gateway’s managed identity as the calling application. Reject unauthenticated requests, user tokens for the wrong audience and calls that bypass the gateway. Do not trust tenant headers from the internet.</dd>
          <dt>Application to data</dt>
          <dd>Scope the runtime identity to required Cosmos DB containers and the Event Hubs sender role. Give the consumer a separate receiver identity and checkpoint permissions. Enforce tenant ownership in queries and partition keys. Test cross-tenant reads and writes with valid credentials.</dd>
          <dt>Network isolation</dt>
          <dd>These tiers use public service endpoints protected by identity and TLS. API Management Consumption cannot reach a virtual network isolated backend. Classic Functions Consumption lacks private endpoints. For private access, price compatible gateway and Functions tiers, virtual network integration, private endpoints, private DNS and a reachable host account together.</dd>
          <dt>Administration</dt>
          <dd>Separate deployment, runtime and support identities. Restrict role changes, exports and restores to approved operators. Rotate unavoidable credentials, redact logs before ingestion and alert on permission changes and failed authorization.</dd>
        </dl>
        <References items={["identity", "backend", "edge", "network"]} />
      </details>
      <details>
        <summary>High availability within one region</summary>
        <dl>
          <dt>Gateway and compute</dt>
          <dd>API Management Consumption and classic Functions Consumption lack configurable zone redundancy. Budget a zone-capable API Management tier, such as Premium classic, a zone-redundant Flex Consumption or Premium Functions deployment and ZRS host storage if the application must survive a zone failure.</dd>
          <dt>Stream and database</dt>
          <dd>Event Hubs Standard enables zone redundancy in supported regions. Verify the deployed namespace. Configure Cosmos DB zone redundancy per supported region and reprice it. A zone-resilient stream alone cannot keep the API available.</dd>
          <dt>Failure isolation</dt>
          <dd>Bound retries, add jitter, honor retry delays and use backpressure when the stream or database throttles. Verify behavior under dependency failures and cold starts. Test with diagnostic export unavailable so logging cannot block the business path.</dd>
        </dl>
        <References items={["gatewayHA", "functionsHA", "eventsHA", "dataHA"]} />
      </details>
      <details>
        <summary>Disaster recovery, failover and failback</summary>
        <p>The baseline has no regional standby. During a regional outage, suspend writes and communicate impact while the service recovers or a tested rebuild completes. Use the following runbook only after funding and testing a second region.</p>
        <ol className={s.runbook}>
          <li><strong>Prepare.</strong> Choose an approved recovery region with quota. Deploy an independent gateway, Function app and host account. Replicate signed packages, policies, identity grants and configuration. Prepare traffic steering, certificates and a health probe that exercises a safe write.</li>
          <li><strong>Protect state.</strong> Add a Cosmos DB region and rehearse a single-writer failover. Event Hubs Standard geo-disaster recovery replicates metadata only. Keep replayable events outside the failed region, or price event data geo-replication on Premium or Dedicated. Verify consumer permissions and checkpoint portability.</li>
          <li><strong>Declare and isolate.</strong> Confirm regional failure from independent probes. Have the incident lead authorize failover. Block original writes, pause consumers and record the latest accepted operation, database recovery point and offsets by partition. Escalate any gap beyond the agreed loss limit.</li>
          <li><strong>Recover and route.</strong> Verify the secondary database is writable and the old writer is fenced. Activate the secondary event path, reconcile by event ID and restore missing messages from the durable source. Never reuse raw offsets across independent streams. Test an authenticated write through to one business result before shifting traffic in stages.</li>
          <li><strong>Fail back.</strong> Rebuild redundancy first. Reconcile counts, event IDs, pending records and replication lag. Quiesce writes, switch the writer once, then gradually restore routing and consumers. Keep a rollback path and record actual data loss, restoration time and duplicate effects.</li>
        </ol>
        <References items={["gatewayHA", "dataHA", "eventsHA", "replay"]} />
      </details>
    </div>

    <h2>What should a recovery drill prove?</h2>
    <p className={s.intro}>Example engineering targets for review with the workload owner. These require validation and are independent of Azure service agreements.</p>
    <div className={s.targets}>
      <div><span>Availability SLO</span><strong>99.9%</strong><p>Each month, accept 99.9% of valid writes within two seconds. Include timeouts and server errors. At 10 million valid requests, up to 10,000 can miss the target.</p></div>
      <div><span>Recovery point · RPO</span><strong>≤ 15 min</strong><p>For a funded standby, compare the last contiguous recovered operation with the disruption time. Check stream and database gaps separately and use the larger loss window.</p></div>
      <div><span>Recovery time · RTO</span><strong>≤ 2 hours</strong><p>Time the drill from first service impact through detection, failover and a successful end-to-end write in the recovery region. Track backlog clearance separately.</p></div>
    </div>
    <p className={s.limit}>Rehearse quarterly and after topology changes. Record measured outcomes, owners and remediation dates. Quote standby capacity, traffic routing, cross-region replication, backup restores, replay workers, security controls and drill traffic separately.</p>
  </section>;
}
