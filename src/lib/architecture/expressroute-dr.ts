// The two fault domains are independent. Azure Site Recovery cannot bring up
// a BGP session, and the presence of a route alone never promotes a replica.
export const peeringFaults = ["All links up", "Link 1A down", "Link 1B down", "Site 1 down", "Site 2 down", "Both sites down"] as const;
export const regionalFaults = ["Healthy", "Zone down", "Primary down", "Secondary down"] as const;
export const journeys = ["Request", "Return", "Private DNS", "Replication"] as const;
export type PeeringFault = typeof peeringFaults[number];
export type PeeringState = PeeringFault | "Converging" | "Site 1 restored";
export const peerNames = ["1A","1B","2A","2B"] as const;
export type PeerName = typeof peerNames[number];
export type CircuitSpeed = 1 | 10;
export type RegionalFault = typeof regionalFaults[number];
export type Journey = typeof journeys[number];
export type Side = 1 | 2;

// State labels describe completed actions. An operator must explicitly advance
// the exercise past each gate. This simulation never calls the Azure control plane.
export const recoverySteps = [
  {
    label: "Primary isolated", action: "Start Site Recovery",
    gate: "Declare the incident and fence primary writers. Check the secondary hub, private DNS, quota and network mappings. Select a VM recovery point within the approved loss window. Keep client access closed.",
  },
  {
    label: "Validate recovered VMs", action: "Verify data and switch reads",
    gate: "The recovery plan boots the app VMs behind the secondary load balancer. Check the probes and test privately. Match the application checkpoint to the replicated Blob manifest and checksums. Stop if the loss exceeds the approved RPO.",
  },
  {
    label: "Secondary reads only", action: "Approve secondary writes",
    gate: "Point isolated pilot clients at 10.31.1.10 using a test DNS override. Verify private reads via each surviving path. Keep the object replica read-only. Copy verified data to a separate writable container, reconcile the journal and confirm primary fencing before approval.",
  },
  {
    label: "Secondary serving writes", action: "Restore primary and reprotect",
    gate: "After a verified write and read-back, switch production DNS to 10.31.1.10. Confirm TTL expiry and record the outage and data gap. Approve the Site Recovery commit, which discards alternative recovery points. Restore the primary infrastructure before reprotecting VMs from secondary to primary.",
  },
  {
    label: "Reverse protection", action: "Complete planned failback",
    gate: "Keep the secondary active while VM disks resynchronize. Copy changed objects separately. Quiesce writes, reconcile the final delta and verify clean primary routes. Complete planned failback, validate private probes and switch DNS before reopening writes. After validating the primary, commit and re-establish forward VM and object replication.",
  },
  {
    label: "Primary restored", action: "Finish drill",
    gate: "Confirm the primary is the sole writer. Verify new forward VM recovery points and a fresh replicated Blob checkpoint. Verify routes, DNS caches and monitoring. Record actual RTO and RPO. Peering faults remain independent.",
  },
] as const;

export function enterpriseState(peering: PeeringState, regional: RegionalFault, step: number) {
  const drill = regional === "Primary down";
  const phase = drill && Number.isInteger(step) && step >= 0 && step < recoverySteps.length ? step : 0;
  const site1 = peering !== "Site 1 down" && peering !== "Both sites down";
  const site2 = peering !== "Site 2 down" && peering !== "Both sites down";
  const up = {
    "1A": site1 && peering !== "Link 1A down",
    "1B": site1 && peering !== "Link 1B down",
    "2A": site2,
    "2B": site2,
  };
  const links = { 1: Number(up["1A"])+Number(up["1B"]), 2: Number(up["2A"])+Number(up["2B"]) };
  // Established sessions alone do not guarantee that preferred routes have
  // reached the forwarding tables at both ends of the connection.
  const circuit: Side | null = links[1] && peering !== "Converging" ? 1 : links[2] ? 2 : null;
  const primaryDown = drill && phase < 4;
  const secondaryDown = regional === "Secondary down";
  const active: Side | null = !drill || phase === 5 ? 1 : phase >= 2 ? 2 : null;
  const readOnly = drill && phase === 2;
  const dns: Side = primaryDown ? 2 : active ?? 1;
  const replication = primaryDown || secondaryDown ? "paused" : phase === 4 ? "reverse" : "forward";
  const regionName = active === 2 ? "Secondary" : "Primary";
  const result = !circuit ? "No private route" : !active ? "Client traffic held" :
    "Site " + circuit + " → " + regionName.toLowerCase() + (readOnly ? " · reads only" : "");
  const service = !active ? "Held" : readOnly ? "Read only" : "Read / write";
  const summary = !circuit
    ? "Neither peering location can reach Azure. Restore a carrier path or use a separately tested backup. Regional failover cannot repair this outage."
    : peering === "Converging" ? "Both Site 1 peers are up. Site 2 remains preferred in this exercise until the WAN and the Azure gateways have converged."
    : peering === "Site 1 restored" ? "Routes have converged. Circuit 1 is preferred again in both directions. Verify new flows, throughput and the return path."
    : !active ? "The surviving gateway can learn routes while the application is still closed. Confirm recovery readiness before you let clients reconnect."
    : readOnly ? "The application reads verified replicas through a private endpoint. The destination container rejects writes."
    : phase === 4 ? "Clients stay on the secondary during reverse synchronization. Only the secondary accepts writes."
    : active === 2 ? "The secondary application uses its own writable container. There is no automatic switch back to primary."
    : regional === "Zone down" ? "The zone-redundant gateway and internal load balancer remain in service. Health probes remove the failed VM. Verify the remaining VM can carry peak demand."
    : secondaryDown ? "The primary continues to serve. Recovery points age while replication is interrupted. Alert on lag and revalidate protection when the secondary returns."
    : peering === "Site 1 down" ? "Both Site 1 sessions are down. Circuit 2 now carries the same prefixes to the primary hub. Check the return route through Site 2."
    : peering === "Site 2 down" ? "The preferred circuit still serves both hubs. Site redundancy is lost until both alternate peerings recover."
    : links[1] === 1 ? "Link "+(up["1A"]?"1A":"1B")+" carries the load after convergence. Verify headroom on that path and check for client retries. Circuit 2 remains available."
    : "Each circuit has two active links. Route preferences select Circuit 1 for this workload. Circuit 2 can reach both Azure regions.";
  return { drill, phase, up, links, circuit, primaryDown, secondaryDown, active, readOnly, dns, replication,
    zoneLoss: regional === "Zone down", service, result, summary };
}

export type EnterpriseState = ReturnType<typeof enterpriseState>;

export function gatewayFor(speed:CircuitSpeed) {
  return speed===10 ? "ErGw3Az" : "ErGw2Az";
}

// Synthetic, equal-size TCP flows distributed across equal-cost links. This
// assignment illustrates a possible result, not a replica of a router's hash.
// Model one direction at a time. DNS and replication don't carry the app load.
export function peerTraffic(state:EnterpriseState, view:Journey, speed:CircuitSpeed, single:boolean) {
  const showData = view==="Request" || view==="Return";
  const destination = view==="Private DNS" ? state.dns : showData ? state.active : null;
  const site = destination && state.circuit;
  const paths = peerNames.filter(name=>state.up[name] && Number(name[0])===site);
  const offered = showData ? single ? 1 : 7 : 0;
  const flows:Record<PeerName,number>={"1A":0, "1B":0, "2A":0, "2B":0};
  if (paths.length) {
    for (let i=0;i<offered;i++) flows[paths[i%paths.length]]++;
  }
  const selected = (name:PeerName)=>flows[name]>0 || (view==="Private DNS" && name===paths[0]);
  const gbps = (name:PeerName)=>flows[name]*speed/10;
  const carried = paths.length ? offered*speed/10 : 0;
  return { selected, gbps, flows, offered:offered*speed/10, carried, speed, single, destination };
}
export type PeerTraffic = ReturnType<typeof peerTraffic>;
