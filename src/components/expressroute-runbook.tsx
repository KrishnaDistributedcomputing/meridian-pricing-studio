import s from "./expressroute-runbook.module.css";

const learn = "https://learn.microsoft.com/en-us/azure/";
const stages = [
  {
    title: "Prepare the secondary region",
    owner: "Platform and security",
    tasks: [
      "Protect both app VMs with Azure Site Recovery (ASR). Use a Recovery Services vault outside the source region, a source cache and target replica disks. Check VM size, zone capacity, quota and recovery points for every required disk.",
      "Map the spokes both ways. Precreate the zone-redundant Standard internal load balancer at 10.31.1.10 and its back-end pool. In Replicated Items, map the failover NICs to 10.31.1.0/24, NSGs and the pool. Set distinct target zones and verify capacity.",
      "Test each circuit to both hubs and both DNS resolvers. Provide explicit outbound HTTPS for Site Recovery, Entra ID, monitoring and the regional cache in each direction. Keep the cache separate from app storage.",
      "For asynchronous object replication, use separate Hot ZRS accounts with flat namespaces. Enable versioning on both and change feed on the source. Include existing block blobs in the rule. Keep an independent backup and test restores.",
      "Give responders time-limited Site Recovery Operator access and verify target resource permissions. Route replication health alerts to the on-call team. Alert on aging pending Blob operations and failed private probes.",
    ],
    gate: "Record the last healthy VM recovery points, the latest complete application checkpoint and the backup restore result. Store this evidence outside the primary region.",
    sources: [
      ["Replicate Azure VMs", "site-recovery/azure-to-azure-how-to-enable-replication"],
      ["Prepare failover networking", "site-recovery/azure-to-azure-customize-networking"],
      ["Map VNets", "site-recovery/azure-to-azure-network-mapping"],
      ["Operator access", "site-recovery/site-recovery-role-based-linked-access-control"],
      ["Monitor replication", "site-recovery/site-recovery-monitor-and-troubleshoot"],
    ],
  },
  {
    title: "Run an isolated test failover",
    owner: "Recovery operator",
    tasks: [
      "Create a test VNet in the secondary region with matching subnets, isolated DNS and a private test data copy. Block production peering, gateway transit, scheduled jobs and outbound integrations.",
      "Choose Test Failover in the vault. Select a recovery point and the test VNet. Verify VM boot, identities, secrets, TLS, load balancer probes and a full write and read using test data.",
      "Capture job IDs, timestamps and failed checks. Run Cleanup test failover, save observations and verify removal of test VMs. Account for separately provisioned test resources.",
    ],
    gate: "Confirm production replication stayed healthy. Test the real alternate ExpressRoute path separately in an approved change window. The isolated drill cannot prove that path.",
    sources: [
      ["Run a disaster recovery drill", "site-recovery/azure-to-azure-tutorial-dr-drill"],
      ["ExpressRoute site diversity", "expressroute/designing-for-disaster-recovery-with-expressroute-privatepeering"],
    ],
  },
  {
    title: "Decide whether to change regions",
    owner: "Incident commander",
    tasks: [
      "For a link or peering site failure, keep the primary app running if the surviving path works. Compare BGP events, private DNS answers and authenticated reads from both sites with in-region health probes.",
      "For a planned move, pause jobs, drain requests and stop writes. Save a final manifest of committed objects and checksums. Wait for the destination to match it before invoking failover.",
      "For an unplanned outage, record the first failed transaction in UTC. Confirm regional impact independently of the WAN. Fence primary writers, for example by stopping renewal of an exclusive app lease and verifying its expiry. ASR can continue even when source shutdown fails.",
    ],
    gate: "Obtain approval for regional recovery. If exclusive write ownership is uncertain, keep the recovery app read-only. If both circuits are down, changing regions alone cannot restore on-premises access.",
    sources: [
      ["Regional failover", "site-recovery/azure-to-azure-tutorial-failover-failback"],
      ["Private resolver failover", "dns/tutorial-dns-private-resolver-failover"],
    ],
  },
  {
    title: "Recover the VMs and reconcile Blob data",
    owner: "App and data owners",
    tasks: [
      "Choose a VM recovery point compatible with the verified Blob checkpoint. Latest processed prioritizes speed. Latest processes pending replicated data first. Use an application-consistent point if required. Run the ASR plan with traffic and workers disabled.",
      "Check both VM backends, health probes and access to secrets. Resolve the recovery storage account’s normal host name to 10.30.1.4. Test an authorized HTTPS read and a denied request from an unauthorized identity.",
      "Compare the replica with the last committed manifest held outside the failed region. Match application sequence numbers and checksums because Blob version IDs change on replication. Record missing writes and the last complete checkpoint shared by the app and data.",
    ],
    gate: "Get data-owner approval for the measured loss. Escalate missing evidence or a missed target. A successful VM boot alone cannot establish data consistency.",
    sources: [
      ["Choose a VM recovery point", "site-recovery/azure-to-azure-tutorial-failover-failback"],
      ["Blob replication limits", "storage/blobs/object-replication-overview"],
    ],
  },
  {
    title: "Verify the secondary path and resume writes",
    owner: "Service owner",
    tasks: [
      "Start with a read-only pilot. An active object replication rule blocks writes to its destination container. Copy the verified checkpoint to a separate writable container in the recovery account and verify its contents. Include copy time in the drill.",
      "Configure the app with the recovery account and container. Validate container-scoped permissions and confirm the former writers remain blocked. After approval, test one write and read it back through the secondary app.",
      "Change the private app DNS record from 10.21.1.10 to 10.31.1.10. Check cached answers and reconnect clients. Confirm transactions over the surviving circuit, then restore workers in stages and check for duplicate processing.",
    ],
    gate: "Record the first verified business transaction and the private return path. Commit the ASR failover only after validation and approval. Commit discards the other VM recovery points.",
    sources: [
      ["Destination write rules", "storage/blobs/object-replication-overview"],
      ["Copy Blob data", "storage/common/storage-use-azcopy-blobs-copy"],
      ["Commit failover", "site-recovery/azure-to-azure-tutorial-failover-failback"],
    ],
  },
  {
    title: "Reprotect and fail back to the primary region",
    owner: "Recovery and data teams",
    tasks: [
      "When the primary region is stable, check capacity and both network paths. After ASR commit, select Re-Protect from secondary to primary. Wait for initial synchronization and healthy incremental replication.",
      "Reconcile secondary writes separately into a clean primary container. Keep a backup of both histories. Pause secondary writers, copy the final changes and verify the complete manifest before authorizing failback.",
      "Fail the VMs back in an approved window. Check the primary app at 10.21.1.10 and the primary Blob endpoint at 10.20.1.4. Pilot one transaction, restore private DNS and resume traffic with only the primary enabled for writes.",
    ],
    gate: "Commit after validation. Reprotect VMs toward the secondary region and configure forward object replication for the current containers. Verify new recovery points, a replicated test object and incident closure sign-off.",
    sources: [
      ["Reprotect VMs", "site-recovery/azure-to-azure-how-to-reprotect"],
      ["Fail back", "site-recovery/azure-to-azure-tutorial-failback"],
      ["Configure object replication", "storage/blobs/object-replication-configure"],
    ],
  },
] as const;

export function ExpressRouteRunbook() {
  return <section id="expressroute-runbook" aria-labelledby="er-runbook-title" className={s.book}>
    <div className={s.header}>
      <h2 id="er-runbook-title">Regional recovery runbook</h2>
      <a href="#recovery">Score a recovery drill ↓</a>
    </div>
    <p>ExpressRoute carries private traffic. Azure Site Recovery protects the two app VMs. The data team recovers Blob storage separately and the network team controls DNS cutover. Budget these regional recovery resources separately from the base quote.</p>
    <dl className={s.targets}>
      <div><dt>Link recovery</dt><dd><b>60 sec</b> to the first successful private read</dd></div>
      <div><dt>Recovery time objective (RTO)</dt><dd><b>120 min</b> from outage to verified transaction</dd></div>
      <div><dt>Recovery point objective (RPO)</dt><dd><b>15 min</b> of acceptable data loss before the outage</dd></div>
    </dl>
    <p className={s.caption}>These are <a href={learn + "well-architected/reliability/metrics"}>example recovery targets</a>. Agree on limits with the service owner and measure them in a drill.</p>
    {stages.map(({ title, owner, tasks, gate, sources }, index) =>
      <details key={title}>
        <summary>
          <span className={s.index}>{index + 1}</span>
          <strong>{title}</strong>
          <span className={s.owner}>{owner}</span>
        </summary>
        <div className={s.body}>
          <ol>{tasks.map(task => <li key={task}>{task}</li>)}</ol>
          <div className={s.gate}>
            <b>Before you proceed</b>
            <p>{gate}</p>
            <div className={s.sources}>{sources.map(([label, path]) =>
              <a key={path} href={learn + path}>{label}</a>
            )}</div>
          </div>
        </div>
      </details>
    )}
  </section>;
}
