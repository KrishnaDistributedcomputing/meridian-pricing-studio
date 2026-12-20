import { priceAvd, type Configuration, type Estimate, type Rates, type Side } from "./model";

/** A sizing exercise assuming an even distribution and a fully running peak fleet. */
export function zoneCheck(pool: Estimate["internal"]) {
  const largestZone = Math.ceil(pool.hosts / 3);
  const surviving = pool.hosts - largestZone;
  const remainingSeats = surviving * pool.density;
  const deficit = Math.max(0, pool.peak - remainingSeats);
  // The other two zones together must still supply at least demand hosts.
  const minFleet = Math.ceil(pool.demand * 3 / 2);
  return {largestZone, surviving, remainingSeats, deficit, additional: Math.max(0, minFleet - pool.hosts)};
}

/** Reprice the full pool using the selected commitment and reserve, without changing the quote. */
export function zoneImpact(config: Configuration, rates: Rates, side: Side, pool: Estimate["internal"]) {
  const result = zoneCheck(pool);
  const spare = pool.spare + result.additional;
  const after = result.additional
    ? priceAvd({ ...config, [side]: { ...config[side], spare } }, rates)[side]
    : pool;
  return { ...result, spare, increase: after.budget - pool.budget };
}

export const checks = [
  {
    label: "Connections", table: "WVDConnections",
    note: "Count distinct connected sessions by host and hour. Match a session’s correlation ID to checkpoints and errors when investigating an incident.",
    query: `WVDConnections
| where TimeGenerated >= ago(24h) and State == "Connected"
| summarize Connections = dcount(CorrelationId)
    by bin(TimeGenerated, 1h), SessionHostName
| order by TimeGenerated desc`,
  },
  {
    label: "Service errors", table: "WVDErrors",
    note: "Group errors by code and service flag. Multiple events can belong to one connection. Check affected sessions before declaring an outage.",
    query: `WVDErrors
| where TimeGenerated >= ago(24h)
| summarize Events = count(), Affected = dcount(CorrelationId)
    by CodeSymbolic, ServiceError
| order by Events desc`,
  },
  {
    label: "Admin changes", table: "AzureActivity",
    note: "Export subscription activity logs to this workspace. Inspect writes and deletes affecting AVD resources and role assignments, and match them to approved changes.",
    query: `AzureActivity
| where TimeGenerated >= ago(7d)
| where ResourceProviderValue in~ ("MICROSOFT.DESKTOPVIRTUALIZATION", "MICROSOFT.AUTHORIZATION")
| where OperationNameValue endswith "/write" or OperationNameValue endswith "/delete"
| project TimeGenerated, OperationNameValue, ActivityStatusValue, ResourceGroup, CorrelationId
| order by TimeGenerated desc`,
  },
];

export const references = [
  ["Landing zone design", "https://learn.microsoft.com/en-us/azure/architecture/landing-zones/azure-virtual-desktop/design-guide"],
  ["Identity and SSO", "https://learn.microsoft.com/en-us/azure/virtual-desktop/authentication"],
  ["Conditional Access", "https://learn.microsoft.com/en-us/azure/virtual-desktop/set-up-mfa"],
  ["Security controls", "https://learn.microsoft.com/en-us/azure/virtual-desktop/security-recommendations"],
  ["Network flow", "https://learn.microsoft.com/en-us/azure/virtual-desktop/network-connectivity"],
  ["Firewall routes", "https://learn.microsoft.com/en-us/azure/firewall/protect-azure-virtual-desktop"],
  ["Diagnostic settings", "https://learn.microsoft.com/en-us/azure/virtual-desktop/diagnostics-log-analytics"],
  ["AVD Insights", "https://learn.microsoft.com/en-us/azure/virtual-desktop/insights"],
  ["Profile recovery", "https://learn.microsoft.com/en-us/fslogix/concepts-container-recovery-business-continuity"],
  ["Regional failover", "https://learn.microsoft.com/en-us/azure/architecture/example-scenario/azure-virtual-desktop/azure-virtual-desktop-multi-region-bcdr"],
] as const;

export const controls = [
  {
    id:"security", title:"Security boundaries", intro:"Keep each audience in its own host pool, network segment and profile store. The application still authorizes every user.",
    rows:[
      ["Identity", "Assign Entra groups to the correct desktop or RemoteApp group. Require MFA through Conditional Access for AVD and, when using SSO, Windows Cloud Login. Pilot policies in report-only mode.", "Test one approved and one blocked device. Confirm the sign-in record shows the expected policy and the feed contains only permitted resources."],
      ["Session hosts", "Use versioned Windows 11 Enterprise multi-session images, endpoint protection and separate administrator identities. Block public IPs and inbound internet RDP. Restrict drive, clipboard, USB and printer redirection by use case.", "Verify image version and agent health before admitting users. Test file transfer and printing with a non-admin account."],
      ["Network", "Clients and hosts initiate outbound TCP 443 to the AVD gateway. Preserve required AVD service routes and avoid TLS inspection of AVD traffic. Filter other egress in the hub. Deny direct cross-pool traffic with network security groups.", "Validate the service endpoint list and outbound path. Resolve the private storage name from each subnet. Test that a customer session cannot reach the staff subnet."],
      ["Profiles and data", "Use separate Azure Files shares behind private endpoints with private DNS and SMB over TCP 445. Require supported identity-based access, share permissions and per-user file ACLs. Disable public storage access after validation.", "Mount an FSLogix container, sign out and reconnect on a second host. Verify the same profile loads and another user’s profile is denied."],
      ["Hybrid applications", "Use VPN or ExpressRoute and controlled DNS forwarding only for applications that need private connectivity. Validate the identity path to each SQL database and file share before rollout.", "Trace the same test identity through Entra, Windows, application, database and file access. Commercial access pricing does not establish a supported guest identity or grant downstream permissions."],
    ],
  },
  {
    id:"audit", title:"Auditing and investigation", intro:"Send the following evidence to a restricted Log Analytics workspace. Define the owner, retention period and permitted readers for each source.",
    rows:[
      ["Authentication", "Export Entra sign-in and audit logs. Capture the authentication result, Conditional Access outcome, device context and changes to user assignments.", "Identity team · Investigate unexpected access, MFA changes or a spike in failures. Match events by user and UTC time."],
      ["Broker and gateway", "Enable diagnostic settings on the host pools, application groups and workspaces. Collect connections, errors, checkpoints, registration and management events where supported.", "AVD operations · Trace a test connection by CorrelationId. Check client-side failures separately if no request reached AVD."],
      ["Host and profile", "Attach Azure Monitor Agent data collection rules to every session host. Collect performance counters and selected Windows Security, FSLogix and application events. Configure Azure Files diagnostics separately.", "Service desk · Correlate a slow sign-in with profile mount errors, share latency, capacity and host pressure. Check for missing agent heartbeats."],
      ["Administrative changes", "Route the Azure Activity Log and relevant policy events to the workspace. Alert on privileged grants, firewall changes, public access, deleted backups and disabled diagnostics.", "Security operations · Record the principal, target, time and approval in the incident. Forward selected events to Microsoft Sentinel if adopted."],
      ["Evidence retention", "Set table-level retention against policy. Limit access to identifiers, separate audit readers from administrators and archive required evidence to protected storage.", "Compliance owner · Test retrieval and review access quarterly. Event logs do not record screen contents or every action inside a full desktop."],
    ],
  },
  {
    id:"governance", title:"Governance and operating model", intro:"Use these example responsibilities and review intervals as a starting point. Assign named owners and approve exceptions before rollout.",
    rows:[
      ["Platform team", "Manage connectivity, private DNS, shared logging and policy at the landing-zone level. Separate production from test resources. Apply Azure Policy for regions, tags, diagnostics, encryption and network exposure.", "Before deployment · Audit first, remediate existing exceptions, then enforce. Record each exemption’s scope, owner and expiry."],
      ["Identity team", "Separate user assignment, session support, host-pool management, image publishing and audit access. Use least-privilege Azure roles and time-limited privileged access with approval.", "Monthly · Review role assignments and application-group membership. Remove stale access and test emergency access under supervision."],
      ["Desktop operations", "Keep infrastructure and image configuration in source control. Promote a tested image through pilot and production rings, drain hosts before patching and retain a known-good version.", "Each release · Record the change ID, deployment result, rollback test, agent health, profile mount and application launch time."],
      ["FinOps owner", "Tag costs by application, environment, pool, owner and cost center. Allocate shared costs once. Define budgets and anomaly alerts separately for infrastructure and per-user access.", "Weekly · Reconcile billed VM-hours, session peaks, distinct external users, profile usage and log volume. Check baseline utilization before committing to a term."],
    ],
  },
] as const;
