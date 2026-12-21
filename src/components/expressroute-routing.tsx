import s from "./expressroute-routing.module.css";

const learn = "https://learn.microsoft.com/en-us/azure/";
const er = learn + "expressroute/";

const peers = [
  ["1A", "210", "10.254.0.0/30", "10.254.0.1", "10.254.0.2"],
  ["1B", "210", "10.254.0.4/30", "10.254.0.5", "10.254.0.6"],
  ["2A", "220", "10.254.0.8/30", "10.254.0.9", "10.254.0.10"],
  ["2B", "220", "10.254.0.12/30", "10.254.0.13", "10.254.0.14"],
];

const policies = [
  ["WAN → both Azure regions", "Local preference 200", "Local preference 100", "Import only the two hubs and two spokes. Distribute preferences within AS 65010 via iBGP."],
  ["Both Azure regions → WAN", "Connection weight 200", "Connection weight 100", "Advertise 10.10.0.0/16 while reachable. Apply weights on both gateways, one per circuit connection."],
];

function Matrix({ title, columns, rows }: { title: string; columns: string[]; rows: string[][] }) {
  return <table className={s.matrix}>
    <caption>{title}</caption>
    <thead><tr>{columns.map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
    <tbody>{rows.map(([name, ...cells]) => <tr key={name}>
      <th scope="row">{name}</th>
      {cells.map((value, i) => <td key={columns[i + 1]}>
        <span aria-hidden="true">{columns[i + 1]}</span>{value}
      </td>)}
    </tr>)}</tbody>
  </table>;
}

export function ExpressRouteRouting() {
  return <details id="expressroute-routing" className={s.routing}>
    <summary>Routing policy · Four BGP sessions, return paths and DNS</summary>
    <div className={s.content}>
      <p>Connect each regional gateway to both circuits for <a href={er + "expressroute-howto-linkvnet-portal-resource-manager"}>four gateway connections</a>.
        {" "}Keep the two Standard circuits and both hubs in one geopolitical region. Verify separate peering locations, access fiber, power and WAN paths.
        Size either circuit and its surviving link for peak demand.</p>
      <Matrix title="Private peering at two sites · Example addresses" rows={peers}
        columns={["Site / link", "VLAN", "Peering subnet", "Customer · AS 65010", "MSEE · AS 12076"]} />
      <p>Check <a href={er + "expressroute-routing"}>address allocations</a> against the network inventory. On each Layer 2 handoff, verify ARP and eBGP over TCP 179.
        {" "}Keep A and B active on each circuit. Bind <a href={er + "expressroute-bfd"}>BFD</a> to all four sessions for faster link detection.
        Measure route convergence and application recovery separately.</p>
      <Matrix title="Preferred and alternate routes · Example values for equal prefixes" rows={policies}
        columns={["Direction", "Circuit 1", "Circuit 2", "Policy"]} />
      <p><a href={er + "designing-for-disaster-recovery-with-expressroute-privatepeering"}>Higher values win in each direction</a> for matching prefixes under this policy.
        {" "}A more specific route can divert traffic. Reject unexpected defaults and leaked routes.
        Check firewall session logs and router counters because individual return links can differ.</p>

      <div className={s.checks}>
        <div>
          <h3>Gateway transit</h3>
          <p>Peer hub 10.20.0.0/16 with spoke 10.21.0.0/16 and hub 10.30.0.0/16 with spoke 10.31.0.0/16.
            {" "}Allow <a href={learn + "virtual-network/virtual-network-peering-overview"}>gateway transit</a> on each hub. Use the remote gateway on each spoke.
            {" "}On each <a href={er + "expressroute-about-virtual-network-gateways"}>GatewaySubnet</a>, retain BGP propagation and omit NSGs and default user routes.
            Confirm the app NIC learns 10.10.0.0/16 through the virtual network gateway.</p>
        </div>
        <div>
          <h3>Private DNS and access</h3>
          <p>Forward <code>blob.core.windows.net</code> over UDP/TCP 53 to 10.20.2.4 and 10.30.2.4. Reserve a <a href={learn + "dns/dns-private-resolver-overview"}>delegated subnet</a> in each hub.
            {" "}Link <code>privatelink.blob.core.windows.net</code> to both hubs and spokes. Query each <a href={learn + "private-link/private-endpoint-dns-integration"}>inbound resolver</a> for both accounts.
            Expect 10.20.1.4 for primary and 10.30.1.4 for recovery. Restrict HTTPS to approved sources, enable <a href={learn + "private-link/disable-private-endpoint-network-policy"}>endpoint NSG policies</a> and test a denied read.</p>
        </div>
        <div>
          <h3>Link and site drills</h3>
          <p>In an approved test, withdraw 1A and verify 1B carries the full demand. Restore and repeat with 1B withdrawn. Verify both peers before isolating Site 1. Check new flows over 2A and 2B to the same app at 10.21.1.10.
            Restore and retest through site 1 before isolating site 2. Losing both sites cuts private WAN access to both regions. A regional cutover alone cannot restore it.</p>
        </div>
        <div>
          <h3>Regional recovery</h3>
          <p>Both circuits can stay healthy during a regional outage. From the WAN, probe the recovered app through 10.31.1.10 using the app hostname for TLS.
            Confirm <a href={learn + "load-balancer/load-balancer-custom-probe-overview"}>load balancer probes</a>, a private Blob read and the route back to the client.
            Switch app DNS only after recovery approval. Repeat via circuit 2 and verify fresh client connections.</p>
        </div>
      </div>
      <p className={s.evidence}><strong>Capture evidence in UTC.</strong> Split <a href={er + "monitor-expressroute-reference"}>Azure Monitor metrics</a> by private peering and peer on each circuit.
        Alert when ARP or BGP availability drops below 100% over five minutes. Correlate route counts, throughput and dropped bits with the last failed request and first successful response.
        Page the application team if probes fail while BGP stays up.</p>
    </div>
  </details>;
}
