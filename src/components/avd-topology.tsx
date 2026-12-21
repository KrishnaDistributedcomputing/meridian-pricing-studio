"use client";

import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { FlowArrow, useFlowMotion } from "./flow-motion";
import { Dialog } from "./ui";
import s from "./avd-topology.module.css";

const docs = "https://learn.microsoft.com/en-us/azure/";
const avd = docs + "virtual-desktop/";
const files = docs + "storage/files/storage-files-networking-overview";
const landingZone = docs + "architecture/example-scenario/wvd/windows-virtual-desktop";
const recovery = avd + "disaster-recovery-concepts";
const hybrid = "https://learn.microsoft.com/en-us/entra/identity/hybrid/connect/";

// Each node links to the relevant estimate input. A visible service is a design
// recommendation, not a claim that an extra service is deployed or priced.
const items = {
  client: {
    title: "Windows App", sub: "Staff & customers", budget: "pools", reference: avd + "network-connectivity",
    role: "A user signs in from Windows App or a supported browser. The client requests its feed and initiates TLS to the AVD gateway over TCP 443.",
    check: "Review clipboard, drive, USB and printer redirection for each audience. Test a blocked device and confirm it cannot open the protected resource.",
  },
  entra: {
    title: "Microsoft Entra ID", sub: "Azure AD · MFA", budget: "allowance-security", reference: avd + "set-up-mfa",
    role: "Microsoft Entra ID, formerly Azure AD, authenticates staff and evaluates Conditional Access. Require MFA for Azure Virtual Desktop and review Windows Cloud Login when using single sign-on.",
    check: "Use the same identity for AVD and Windows. Inspect sign-in logs for an allowed user and a blocked device. For external identities, validate Entra join, single sign-on and supported OS updates separately.",
  },
  sync: {
    title: "Entra Connect Sync", sub: "Password hash sync", budget: "allowance-security", reference: hybrid + "how-to-connect-password-hash-synchronization",
    role: "A dedicated Microsoft Entra Connect Sync server reads scoped directory objects from AD DS and exports them to Microsoft Entra ID over outbound HTTPS on TCP 443. This example uses password hash synchronization. Plaintext passwords stay off the sync path.",
    check: "Harden the server as a Tier 0 asset. Limit administration, monitor sync and export errors and test a staging server takeover with only one active exporter. Budget server capacity and operations separately.",
  },
  staffGroup: {
    title: "Staff security group", sub: "Synced membership", budget: "allowance-governance", reference: hybrid + "how-to-connect-sync-configure-filtering",
    role: "Maintain the staff access group in AD DS. Include the security group and its intended members in the synchronization scope. Keep customer and privileged administrator assignments separate.",
    check: "Compare a pilot member and a removed member across both directories. Wait for a successful export and verify membership in Entra ID. Review unexpected additions and failed deletions.",
  },
  appGroup: {
    title: "Application group", sub: "Staff desktop · RBAC", budget: "allowance-governance", reference: avd + "delegated-access-virtual-desktop",
    role: "An administrator assigns the synchronized security group the Desktop Virtualization User role on the staff AVD application group. This grants access to the published resource. FSLogix share access and file permissions require separate configuration.",
    check: "Verify the role assignment at the application group scope. Test that an unassigned user cannot launch the desktop. Audit direct and inherited assignments and remove unapproved exceptions.",
  },
  workspace: {
    title: "Staff workspace", sub: "Published feed", budget: "pools", reference: avd + "deploy-azure-virtual-desktop",
    role: "Register the staff application group with its Azure Virtual Desktop workspace. Windows App retrieves the published resources available to each signed-in user.",
    check: "Refresh the feed after access changes propagate. Verify that a staff member sees the expected desktop and a customer cannot see or open it. Review existing sessions separately during offboarding.",
  },
  broker: {
    title: "AVD broker", sub: "Feed & assignment", budget: "pools", reference: avd + "service-architecture-resilience",
    role: "Microsoft operates the feed and broker. You associate application groups with workspaces, assign users and configure how each host pool distributes sessions.",
    check: "Sign in with each test account. Confirm the feed shows only its assigned desktop or RemoteApp and that new connections avoid a drained host.",
  },
  gateway: {
    title: "AVD gateway", sub: "TLS · TCP 443", budget: "allowance-network", reference: avd + "network-connectivity",
    role: "The client and the chosen session host both initiate outbound TLS connections to the gateway. The reverse-connect path relays the session without a public inbound RDP rule.",
    check: "Keep TCP 3389 closed to the internet. Use the Azure Virtual Desktop Agent URL Tool on each subnet. Test optional UDP Shortpath separately from this baseline.",
  },
  staffFiles: {
    title: "FSLogix profiles", sub: "Private endpoint", budget: "storage", reference: files,
    role: "The internal pool mounts its Azure Files share over SMB on TCP 445. A private DNS zone resolves the storage account’s file endpoint to its private IP.",
    check: "Restrict public network access, apply share and file permissions, then verify that a user can reattach their profile on a different host but cannot read another user’s container.",
  },
  staff: {
    title: "Session hosts", sub: "Staff subnet · NSG", budget: "pools", reference: avd + "required-fqdn-endpoint",
    role: "Place employee VMs without public IPs in a dedicated spoke subnet. Use a network security group (NSG) to restrict lateral traffic. Distribute hosts across zones where supported.",
    check: "Verify effective routes, required outbound endpoints and the internal application path. Remove one host from service and check peak headroom before patching.",
  },
  commercial: {
    title: "Session hosts", sub: "Customer subnet · NSG", budget: "pools", reference: avd + "licensing",
    role: "Separate the commercial host pool, app groups, NSGs and route tables from employee resources. Restrict application access and block direct traffic to the staff spoke.",
    check: "Test tenant separation within the application as well. Customers sharing a multi-session host are not isolated by a subscription boundary from one another.",
  },
  customerFiles: {
    title: "FSLogix profiles", sub: "Private endpoint", budget: "storage", reference: avd + "fslogix-profile-containers",
    role: "Use a separate storage account and Azure Files share for commercial users. Resolve the account to its private endpoint from the customer spoke and allow SMB on TCP 445.",
    check: "Validate the identity and Kerberos configuration with a real profile mount. Deny cross-pool access and test reconnects, container locks and peak sign-in IOPS.",
  },
  site: {
    title: "AD DS & DNS", sub: "Staff identities", budget: "allowance-security", reference: avd + "authentication",
    role: "On-premises Active Directory Domain Services owns the staff accounts and security group membership in this hybrid example. Match each hybrid user’s UPN or SID with the Entra identity.",
    check: "Check verified UPN suffixes and resolve duplicate accounts. Where domain access is needed, test private DNS and Kerberos from the staff subnet. External guest identities cannot use Kerberos or NTLM for on-premises resources.",
  },
  vpn: {
    title: "VPN Gateway", sub: "Site-to-site · optional", budget: "allowance-network", reference: docs + "vpn-gateway/vpn-gateway-about-vpngateways",
    role: "A site-to-site IPsec tunnel links the hub to approved on-premises networks. Configure gateway transit for the internal spoke only where needed.",
    check: "Check overlapping address ranges, return routes, DNS forwarding and tunnel failover. Ordinary AVD client connections do not need this tunnel.",
  },
  firewall: {
    title: "Azure Firewall", sub: "Egress & routes", budget: "allowance-network", reference: docs + "firewall/protect-azure-virtual-desktop",
    role: "Route general internet egress to the hub firewall. For this design, add a WindowsVirtualDesktop service-tag route with the Internet next hop for direct gateway and broker access.",
    check: "Allow required endpoints, exclude AVD traffic from TLS inspection and test effective routes. Block spoke-to-spoke transit unless an approved application requires it.",
  },
  policy: {
    title: "Policy & RBAC", sub: "PIM · least privilege", budget: "allowance-governance", reference: landingZone,
    role: "Apply Azure Policy at the management group or subscription scope. Separate host operators, app publishers, network engineers and auditors using scoped role assignments.",
    check: "Require time-limited elevation for privileged roles. Verify policy compliance, exception expiry and the audit trail for a test assignment change.",
  },
  monitor: {
    title: "Azure Monitor", sub: "Log Analytics", budget: "allowance-audit", reference: avd + "insights",
    role: "Send workspace, host pool and application group diagnostics to Log Analytics. Configure Azure Monitor Agent and data collection rules for guest events and performance.",
    check: "Collect Entra sign-ins, Azure Activity Logs and firewall logs separately. Correlate a test connection with its host and user. Budget for ingestion, export and retention.",
  },
  siem: {
    title: "Microsoft Sentinel", sub: "SIEM · optional", budget: "allowance-audit", reference: docs + "sentinel/connect-azure-virtual-desktop",
    role: "Enable Sentinel on the chosen Log Analytics workspace or use your existing SIEM. Correlate failed sign-ins, changes to privileged roles and host security alerts.",
    check: "Prove the security team receives a test incident. Limit query access to authorized analysts and avoid collecting the same security events twice.",
  },
  restore: {
    title: "Profile recovery", sub: "Isolated restore", budget: "allowance-recovery", reference: recovery,
    role: "The cost model uses locally redundant storage. Select a supported way to protect each share outside the primary region if regional recovery is required.",
    check: "Recover a sample container to an isolated target. Validate permissions and the last saved file, prevent simultaneous writers and record actual data loss.",
  },
  standby: {
    title: "Standby pools", sub: "Secondary region", budget: "allowance-recovery", reference: recovery,
    role: "Recreate separate pools from approved images in a supported secondary region. Prepare networking, private DNS, identity, quotas, application dependencies and assignments.",
    check: "Exercise a controlled cutover and failback. Measure recovery time from the outage to a working application with its profile attached. Price standby and test runs separately.",
  },
};
type Key = keyof typeof items;
const zones: [string, string, Key[]][] = [
  ["On-premises AD", "#ffbc86", ["site", "sync"]],
  ["Microsoft Entra tenant", "#6ccaff", ["entra", "staffGroup"]],
  ["Governance", "#f7d174", ["policy"]],
  ["Client devices", "#61dbe8", ["client"]],
  ["Staff access boundary", "#5ce7de", ["workspace", "appGroup"]],
  ["Microsoft-managed AVD", "#77bfff", ["broker", "gateway"]],
  ["Hub connectivity", "#ffbc86", ["vpn"]],
  ["Hub egress", "#ffbc86", ["firewall"]],
  ["Internal subscription", "#5ce7de", ["staffFiles", "staff"]],
  ["External subscription", "#cab6ff", ["commercial", "customerFiles"]],
  ["Audit & response", "#73d6fb", ["monitor", "siem"]],
  ["Optional recovery region", "#92e1ae", ["restore", "standby"]],
];
const order = zones.flatMap(([, , entries]) => entries);

type Edge = [Key, Key, string, number?];
const internal = "#60ece6", external = "#c5aaff", common = "#83c9ff", optional = "#ffbd83";
const traces: { name: string; explanation: string; edges: Edge[]; dashed?: boolean }[] = [
  {
    name: "Sign-in & session",
    explanation: "Windows App signs in through Entra ID. The gateway relays the client request to the broker and is the endpoint for the assigned host’s reverse connection. Both connect outbound on TCP 443. Each host mounts its own FSLogix share over private SMB on TCP 445.",
    edges: [
      ["client", "entra", common], ["client", "gateway", common, -2],
      ["gateway", "broker", common], ["staff", "gateway", internal, 1], ["commercial", "gateway", external, 2],
      ["staff", "staffFiles", internal], ["commercial", "customerFiles", external],
    ],
  },
  {
    name: "Identity sync",
    explanation: "Steps 1–3 show staff identity data moving from on-premises AD DS through Entra Connect Sync to Microsoft Entra ID (Azure AD). Steps 4–6 show group membership, the Desktop Virtualization User role and workspace publication. Administrators configure access separately. Users still sign in through Conditional Access and MFA.",
    edges: [
      ["site", "sync", optional], ["sync", "entra", common, 1], ["entra", "staffGroup", common],
      ["staffGroup", "appGroup", internal, 1], ["appGroup", "workspace", internal],
    ],
  },
  {
    name: "Private network",
    explanation: "Spoke NSGs isolate the pools. General egress uses the hub firewall. Keep a direct route for AVD gateway and broker traffic. The optional VPN reaches on-premises AD DS from the staff spoke only.",
    edges: [
      ["staff", "staffFiles", internal], ["commercial", "customerFiles", external],
      ["staff", "firewall", internal, 1], ["commercial", "firewall", external, 2],
      ["staff", "vpn", optional, -1], ["vpn", "site", optional],
    ],
  },
  {
    name: "Audit trail", dashed: true,
    explanation: "Correlate sign-in, AVD resource diagnostics and session host events in Log Analytics. The SIEM uses that evidence to alert the security team. Configure each source separately.",
    edges: [
      ["entra", "monitor", common, -2], ["broker", "monitor", common, -1],
      ["staff", "monitor", internal, 1], ["commercial", "monitor", external, 2],
      ["firewall", "monitor", optional, 3], ["monitor", "siem", common],
    ],
  },
  {
    name: "Governance", dashed: true,
    explanation: "Use Microsoft Entra groups and Privileged Identity Management (PIM) for administration. Apply role-based access control (RBAC) and Azure Policy independently to each subscription. Lines show control scope.",
    edges: [
      ["entra", "policy", common, 1], ["policy", "staff", internal, -1],
      ["policy", "commercial", external, 2], ["policy", "monitor", common, -2],
    ],
  },
  {
    name: "Recovery", dashed: true,
    explanation: "Plan separate recovery copies for both profile stores and rebuild the two pools in a secondary region. The paths show recovery dependencies. Locally redundant storage alone cannot cover a regional outage.",
    edges: [
      ["staffFiles", "restore", internal, -1], ["customerFiles", "restore", external, 1],
      ["restore", "standby", "#92e1ae"],
    ],
  },
];

// Number each directed branch independently. Rows and columns change on phones.
function pathLabels(edges: Edge[]) {
  const steps = new Map<Key, number>();
  // The incoming hop of each intermediate node precedes its outgoing hops.
  for (const [from, to] of edges) {
    const step = steps.get(from) ?? 1;
    steps.set(from, step);
    steps.set(to, step + 1);
  }
  const labels = new Map<Key, string>();
  for (const [node, step] of steps) {
    const continues = edges.some(([from]) => from === node);
    const role = step === 1 ? "Start" : !continues ? "End" : node === "gateway" ? "Relay / End" : "Handoff";
    labels.set(node, step + " · " + role);
  }
  return labels;
}

// Projected plinths keep protocol symbols and labels readable at phone sizes.
const glyphs = {
  client: <path d="M-18-14H18V9H-18ZM0 10v6m-9 0H9M-9-7h7v4h-7zm12 0h7v4H3zm-12 9h7v2h-7zm12 0h7v2H3z" />,
  entra: <g><path d="M0-19 18 4 0 18-18 4Z" fill="#62dbff" fillOpacity=".25"/><path d="M-18 4 0 0l18 4M0 0v-19M-13 2l13-21L0 0Z" fill="#90ddff"/></g>,
  sync: <path d="M-16-2a16 16 0 0 1 30-5M14-16v10H4m12 8a16 16 0 0 1-30 5M-14 16V6h10M-5 0l4 4 7-8" />,
  staffGroup: <g><circle cy="-8" r="7"/><path d="M-12 15v-4a12 10 0 0 1 24 0v4ZM-13-10a5 5 0 0 0 0 10m26-10a5 5 0 0 1 0 10M-19 12V8l4-4m34 8V8l-4-4"/></g>,
  appGroup: <path d="M-17-14h34v28h-34zM-17-6H17M-11-10h1M-5-10h1M-6 3l5 5L9-2" />,
  workspace: <path d="M-18-14h36v23h-36zM0 10v6m-9 0H9M-12-8h9V3h-9ZM3-7h9M3-2h9M3 3h5" />,
  broker: <path d="M-7-17H7V-5H-7ZM0-5v6m-12 5V1h24v5M-18 6h11v11h-11zM7 6h11v11H7z" />,
  gateway: <path d="M-10 15h-4c-11 0-10-17 0-18 0-14 22-16 25-3 14-1 15 21 2 21h-3M-8 4H9L5 0m3 11H-9l4 4" />,
  files: <g><path d="M-18-12H-5l5 5h18V15H-18zM-18-2H18" fill="currentColor" fillOpacity=".35"/><circle cx="-7" cy="6" r="2"/><path d="M0 6h10"/></g>,
  servers: <g>{[-14, -3, 8].map(y => <g key={y} transform={`translate(0 ${y})`}><path d="M-17 0H17V8H-17Z" fill="#184771"/><path d="M-12 4h1M-6 4h1M6 4h7" stroke="currentColor"/></g>)}</g>,
  site: <path d="M-18 16h36M-15 16v-31H5v31M5-6h10v22M-9-9h1m6 0h1m-8 7h1m6 0h1m-8 7h1m6 0h1m-5 11v-5" />,
  vpn: <path d="M-12-2H12V16H-12ZM-7-2v-7a7 7 0 1 1 14 0v7M0 5v5M-19 6h7m24 0h7" />,
  firewall: <path d="M-18-13H18v27H-18ZM-18-4H18M-18 5H18M-8-13v9M7-13v9M0-4v9M-8 5v9M7 5v9" />,
  policy: <path d="M0-17c4 3 10 5 15 6V0Q15 11 0 18-15 11-15 0v-11q8-1 15-6ZM-7-1l5 6 10-11" />,
  monitor: <path d="M-18-14H18V11H-18ZM-7 17H7M-13 0h6l4-8L2 6l4-6h7" />,
  siem: <g><circle cx="-3" cy="-3" r="13"/><path d="M7 7l10 10M-9-2l4 4 8-9"/></g>,
  restore: <path d="M-14-6a15 15 0 1 1 0 12m0-21v9h9M0-9V1l7 5" />,
  standby: <path d="M-16-10 0-18l16 8L0-2ZM-16-10V8l16 9 16-9v-18M0-2v19M-9 5h-10m4-5-5 5 5 5" />,
};

function Tower({ node }: { node: Key }) {
  const shared = node === "staff" || node === "commercial" ? "servers" :
    node === "staffFiles" || node === "customerFiles" ? "files" : node;
  return <svg className={s.art} viewBox="-57 -59 114 93" strokeLinejoin="round" aria-hidden="true">
    <path d="M-52 0 0-24 52 0v9L0 32-52 9z" stroke="currentColor" fill="#081c36" />
    <path d="M-52 0 0 23 52 0 0-24Z" fill="#1c4167" stroke="currentColor" strokeWidth="1.6" />
    <path d="M-52 5 0 28 52 5" fill="none" stroke="currentColor" opacity=".7" />
    <path d="M-43 0 0 19 43 0 0-20Z" fill="currentColor" opacity=".22" />
    <path d="M-30-40 0-55 30-40V0L0 15-30 0Z" fill="#103459" stroke="currentColor" strokeOpacity=".8"/>
    <path d="M-30-40 0-55 30-40 0-25Z" fill="currentColor" opacity=".78" />
    <path d="M-30-40 0-25V15L-30 0Z" fill="currentColor" opacity=".4"/>
    <path d="M30-40 0-25V15L30 0Z" fill="currentColor" opacity=".18"/>
    <g fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" transform="translate(0 -16) scale(.94)">{glyphs[shared]}</g>
  </svg>;
}

// Connect the same service IDs in both layouts. Changes of direction stay in
// the horizontal and vertical gutters, clear of the node captions.
function route([from, to, , lane = 0]: Edge, width: number, height: number) {
  const cols = width <= 720 ? 2 : 4;
  const cw = width / cols;
  const rh = height / (order.length / cols);
  function point(node: Key) {
    const id = order.indexOf(node);
    const row = Math.floor(id / cols);
    // A separate port per lane keeps paths with a common destination visible.
    return { row, x: ((id % cols) + .5) * cw, y: (row + .47) * rh + lane * (cols === 4 ? 9 : 7) };
  }
  const a = point(from), b = point(to);
  const dx = Math.sign(b.x - a.x);
  const dy = Math.sign(b.y - a.y);
  // The last leg always enters from its own gutter. Clip both ends outside
  // the illustration, including when a responsive reflow puts nodes in one column.
  const side = Math.sign(lane) || 1;
  const port = cols === 2 ? 36 : Math.min(114, Math.max(88, width*.098)) / 2;
  const start = `M${a.x + (dx || side) * port} ${a.y}`;
  const finish = `H${b.x + (-dx || side) * port}`;
  if (!dy && Math.abs(b.x - a.x) <= cw * 1.01) return start + finish;
  const gutter = (c: number) => Math.min(width - 6, Math.max(6, c + lane * 4));
  const first = gutter(a.x + (dx || side) * cw / 2);
  const last = gutter(b.x + (-dx || side) * cw / 2);
  if (Math.abs(first - last) < .1) return start + ` H${first} V${b.y}` + finish;
  const turn = Math.min(height - 6, Math.max(6, (b.row + (dy > 0 ? 0 : 1)) * rh + lane * 3));
  return start + ` H${first} V${turn} H${last} V${b.y}` + finish;
}

export function AvdTopology({ regionName }: { regionName: string }) {
  const [trace, setTrace] = useState(0);
  const [selected, inspect] = useState<Key | null>(null);
  const [playing, toggle] = useFlowMotion();
  const id = useId();
  const map = useRef<HTMLDivElement>(null);
  const [{ width, height }, resize] = useState({ width: 1120, height: 980 });
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width && height) resize({ width, height });
    });
    observer.observe(map.current!);
    return () => observer.disconnect();
  }, []);
  const current = traces[trace];
  const labels = pathLabels(current.edges);
  const detail = selected && items[selected];
  const owner = zones.find(([, , keys]) => selected && keys.includes(selected));
  return (<>
    <figure className={s.topology}>
      <figcaption>
        <div><strong>Network and trust boundaries</strong><span>{regionName} · Reference design for both subscriptions</span></div>
        <button type="button" onClick={toggle} aria-label={playing ? "Pause network flow" : "Play network flow"}>
          <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
            <path d={playing ? "M2 1h3v10H2zM7 1h3v10H7z" : "M2 1l9 5-9 5z"}/>
          </svg>{playing ? "Pause" : "Play"}
        </button>
      </figcaption>
      <div className={s.choices} role="group" aria-label="Trace an AVD path">
        {traces.map((item, index) => <button type="button" key={item.name} aria-controls={id}
          aria-pressed={index === trace} onClick={() => setTrace(index)}>{item.name}</button>)}
      </div>
      <div id={id}>
        <div className={s.explanation} aria-live="polite">
          <b>Each path starts at 1.</b> {current.explanation}
        </div>
        <div className={s.map} ref={map} role="group" aria-label="Select a component for configuration, checks and cost inputs">
          <svg aria-hidden="true" className={s.wires} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none">
            {current.edges.map((edge, index) => {
              const [a, b, color] = edge;
              const d = route(edge, width, height);
              return <g key={a + b} data-flow-from={a} data-flow-to={b} strokeLinejoin="round" fill="none">
                <path d={d} stroke={color} strokeOpacity=".12" strokeWidth="8"/>
                <FlowArrow d={d} index={index} color={color} strokeWidth={1.8} arrowSize={width>720 ? 10 : 8}
                  strokeDasharray={current.dashed || color === optional ? "5 4" : undefined}
                  dotColor="#fff" radius={width > 580 ? 3.7 : 2.8}
                  duration={Math.min(5, 1.6 + Math.abs(order.indexOf(a) - order.indexOf(b)) * .23)} playing={playing && !detail}/>
              </g>;
            })}
          </svg>
          {zones.map(([label, color, keys]) =>
            <div key={label} role="group" aria-label={label} className={s.zone} style={{ "--tone": color, gridColumn: "span " + keys.length } as CSSProperties}>
              <span className={s.name}>{label}</span>
              {keys.map(key =>
                <button type="button" className={s.node} key={key} data-topology-part={key} data-active={labels.has(key)}
                  aria-label={[label, items[key].title, items[key].sub, labels.get(key)].filter(Boolean).join(", ")}
                  aria-haspopup="dialog" onClick={() => inspect(key)}>
                  {labels.has(key) && <b className={s.stage}>{labels.get(key)}</b>}
                  <Tower node={key} />
                  <span>{items[key].title}<small>{items[key].sub}</small></span>
                </button>)}
            </div>)}
        </div>
      </div>
      <div className={s.hint}>Select any component for configuration, a validation step and its budget input. Optional services use separate allowances.</div>
    </figure>
    {detail && owner && <Dialog title={detail.title} open onClose={() => inspect(null)}>
      <div className={s.inspect}>
        <strong>{owner[0]} · {detail.sub}</strong>
        <p>{detail.role}</p>
        <h3>What to verify</h3>
        <p>{detail.check}</p>
        <div className="btn-row">
          <a href={"#avd-" + detail.budget} className="btn primary" onClick={() => inspect(null)}>View cost input</a>
          <a href={detail.reference} className="btn quiet" target="_blank" rel="noopener noreferrer">Microsoft Learn</a>
        </div>
      </div>
    </Dialog>}
  </>);
}
