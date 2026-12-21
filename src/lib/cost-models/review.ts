import { operations } from "../architecture/operations";

type Review = { security: string; storage: string; ha: string; dr: string };

// The scoped bills of materials have different failure modes and exclusions
// than their parent designs. Do not imply that the rest of the stack is priced.
const additional: Record<string, Review> = {
  "serverless-api": {
    security: "Validate issuer, audience and scope at API Management. Authorize the gateway identity at the Function and restrict access to Cosmos DB and Event Hubs by role.",
    storage: "The quote includes Cosmos DB data and 5 GB of Hot LRS blob capacity for the Functions host. Add transactions, other host storage, longer retention and backups as needed.",
    ha: "A single-region deployment has no end-to-end zone failover guarantee. Test retries, duplicate detection, and recovery from throttling before setting a service target.",
    dr: "A second region is outside the estimate. Test restoring the data, recreating the application and gateway, resuming processing and switching traffic back.",
  },
  "build-runners": {
    security: "Isolate untrusted builds from deployment credentials. Issue a short-lived workload identity per pipeline and erase workspaces after each run.",
    storage: "Separate temporary build output from release artifacts. Price durable artifact retention, pulls and cross-region replication separately.",
    ha: "Queue work and replace failed runners. Measure queue age with one worker unavailable and reserve enough quota to replace it.",
    dr: "Keep runner images and pipeline definitions reproducible. Rebuild the pool elsewhere and verify a signed build before releasing it.",
  },
  "branch-firewall": {
    security: "Separate branch routes from management traffic. Log denied sessions and test least-privilege egress rules at the firewall.",
    storage: "Estimate additional diagnostic ingestion and retention from actual network flows. Protect a versioned export of routing and firewall policy.",
    ha: "Check for a single branch router or carrier. Rehearse tunnel loss and confirm that return traffic follows the inspected path.",
    dr: "A second hub, alternate circuits and recovery traffic need a separate budget. Restore rules and routes, then validate reachability in both directions.",
  },
  "file-services": {
    security: "Use group-based share and file permissions. Restrict administrative protocols to management hosts and audit privileged changes.",
    storage: "Check the usable capacity and IOPS of the data disks. Size snapshots and an isolated backup vault from daily file churn.",
    ha: "Multiple file servers alone do not replicate data. Test namespace referrals and open file behavior during a server outage.",
    dr: "Restore a share with its permissions in an isolated network. Verify integrity and measure recovery time before redirecting clients.",
  },
  "blob-delivery": {
    security: "Keep containers private and scope access to the minimum object set. Test expiry and revocation of download permissions.",
    storage: "Account for object count, churn and read frequency. Add operations, recovery versions and early deletion charges when applicable.",
    ha: "Verify that the selected redundancy meets the failure target. Test request retries and check client behavior when an object is unavailable.",
    dr: "Plan a separately budgeted replica or backup. Restore the object inventory, compare content checksums and test switching download endpoints.",
  },
  "event-archive": {
    security: "Give publishers send-only access. Separate consumer identities and limit the archive writer to the target storage path.",
    storage: "Size the archive from event count, compressed payload size and retention. Include writes, readback and any additional capture charges in production.",
    ha: "Test partition reassignment and delayed consumers. Alert before the oldest unread message exceeds the retention window.",
    dr: "Keep recovery checkpoints with the archive. Rebuild consumers and replay a known time range, verifying that repeated events produce no duplicate records.",
  },
  "redis-cache": {
    security: "Limit application access to the cache data plane. Separate administrative rights and verify that cached keys cannot leak data across tenants.",
    storage: "Keep a durable system of record. Size memory for peak key count, value size and overhead. Persistence and source database costs require separate review.",
    ha: "Rehearse a primary transition and measure reconnection time. Bound simultaneous cache misses so the backing service can handle recovery.",
    dr: "Rebuild the cache from the source of truth and time a cold start. Price secondary-region capacity and replication if that delay is unacceptable.",
  },
};

export function workloadReview(id: string): Review {
  return operations[id] ?? additional[id];
}
