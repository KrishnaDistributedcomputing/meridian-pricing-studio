"use client";

import { useId, useRef, useState } from "react";
import { FlowArrow, useFlowMotion } from "./flow-motion";
import { ExpressRouteEnterprise } from "./expressroute-enterprise";
import s from "./expressroute-design.module.css";

const modes = ["Blob request", "Blob response", "BGP exchange"] as const;
const states = ["Healthy", "Link A down", "Link B down", "Site 1 down"] as const;
type Mode = typeof modes[number];
type Failure = typeof states[number];
type Device = "office" | "router" | "carrier" | "edge" | "gateway" | "storage";
type Point = [x: number, y: number];
type Peer = {
  link: string;
  prefix: string;
  customer: string;
  microsoft: string;
  up: boolean;
};
const mint = "#65ead3", blue = "#86caff", lilac = "#c7b3ff", amber = "#ffcf85", red = "#ff9a9e";
const paints: Record<Device,string> = { office: mint, router: mint, carrier: amber, edge: blue, gateway: lilac, storage: blue };

function equipment(device: Device) {
  switch (device) {
    case "office":
      return <>
        <path d="M-28 7v-39l22-10 17 8V5L-10 16Z" fill="#134562" stroke="currentColor"/>
        <path d="M-28-32l18 8 21-10-17-8Z" fill="currentColor" opacity=".7"/>
        <path d="M-10-24v40L11 5v-39Z" fill="#09264a" stroke="currentColor"/>
        {[-22,-13,-4].map(y=><path key={y} d={`M-24 ${y}l10 4m8-1 13-6`} fill="none" stroke="currentColor" strokeWidth="3"/>)}
        <path d="M23 13v4H8v-4m8-4v6" stroke="#f6ffff" strokeWidth="2"/>
        <rect x="1" y="-16" width="30" height="25" rx="3" fill="#0a3557" stroke="currentColor" strokeWidth="2"/>
        <path d="m7-9 5 5-5 5m9 0h8" fill="none" stroke="white" strokeWidth="2.5"/>
      </>;
    case "router":
    case "edge":
      return <>
        <path d="M-31-23v23a31 12 0 0 0 62 0v-23" fill="#0f3d61" stroke="currentColor" strokeWidth="1.5"/>
        <ellipse cy="-23" rx="31" ry="12" fill="currentColor" stroke="#e4faff"/>
        <path d="M-18-23h36m-29-4-8 4 8 4m21 0 8-4-8-4M0-32v18" fill="none" stroke="#08335e" strokeWidth="2"/>
        <path d="M-31-12a31 12 0 0 0 62 0" fill="none" stroke="currentColor"/>
        <path d="M-22 1l4 1m3 1 4 1m3 0 4 1" stroke="#fff" strokeWidth="3"/>
        {device==="edge" ? <path d="M15-6h17v17H15Z" fill="#3c99fa" stroke="#e6f8ff"/> : null}
        {device==="edge" ? <path d="M24-6v17M15 3h17" stroke="#fff" strokeWidth="1.6"/> : <circle cx="14" cy="3" r="2.6" fill="currentColor"/>}
      </>;
    case "carrier":
      return <>
        <path d="M-32-5q-12-16 5-24 6-19 28-12 12-1 15 9 23-2 21 16 4 15-12 17H-23Z"
          fill="#614826" stroke="currentColor" strokeWidth="2"/>
        <path d="M-20-22h37l-6-5m9 15h-37l6 5" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round"/>
        <path d="M-18 7h36" stroke="currentColor" strokeWidth="3" strokeDasharray="4 4"/>
      </>;
    case "gateway":
      return <>
        <path d="m-30-23 30-16 30 16v24L0 16-30 1Z" fill="#423d7b" stroke="currentColor" strokeWidth="1.6"/>
        <path d="M-30-23 0-8l30-15L0-40Z" fill="currentColor" fillOpacity=".45" stroke="currentColor"/>
        <path d="M0-8v24L30 1v-24Z" fill="#211c57" stroke="currentColor"/>
        <path d="M-21-4v-10l12 6V2m18-10 12-6v10L9 2Z" stroke="currentColor" strokeWidth="2" fill="none"/>
        <path d="m0-46 15 22L0-15l-15-9Z" fill="#1e74df" stroke="#fff" strokeWidth="1.6"/>
        <path d="m-12-24 24 0m-18-6-6 6 6 4m12-10 6 6-6 4" stroke="#fff" strokeWidth="1.8" fill="none"/>
      </>;
    case "storage":
      return <>
        <path d="M-25-31V2a25 10 0 0 0 50 0v-33" fill="#18548a" stroke="currentColor" strokeWidth="2"/>
        <ellipse cy="-31" rx="25" ry="10" fill="currentColor" stroke="#e5fcff"/>
        {[-20,-9].map(y=><path key={y} d={`M-25 ${y}a25 10 0 0 0 50 0`} fill="none" stroke="currentColor" strokeWidth="1.6"/>)}
        <rect x="8" y="-6" width="23" height="19" rx="3" fill="#065861" stroke={mint} strokeWidth="2"/>
        <path d="M13-6v-5a6.5 6.5 0 0 1 13 0v5M19 0v6" fill="none" stroke="#fff" strokeWidth="2.5"/>
      </>;
  }
}

function Station({ at:[x,y], device, number, title, sub, small, unavailable }: {
  at: Point; device: Device; number: string; title: string; sub: string; small: boolean; unavailable?: boolean;
}) {
  const color=unavailable ? red : paints[device];
  return <g transform={`translate(${x} ${y})`} color={color} textAnchor="middle">
    <g transform={small ? "scale(.79)" : undefined} strokeLinejoin="round" opacity={unavailable ? ".55" : "1"}>
      <path d="M-47 5 0-17 47 5v7L0 34-47 12Z" fill="#061932" stroke={color}/>
      <path d="M-47 5 0 27 47 5 0-17Z" stroke={color} strokeWidth="1.7" fill="#18365c"/>
      <path d="M-38 5 0 23 38 5 0-12Z" fill={color} fillOpacity=".2"/>
      {equipment(device)}
    </g>
    <g transform={small ? "translate(-41 -23)" : "translate(-46 -30)"}>
      <circle r="14" fill={color}/>
      <text y="4.7" fill="#08213e" fontSize={number.length>1?12:14} fontWeight="800">{number}</text>
    </g>
    <text y={small?44:55} fontSize={small?15:16} fontWeight="700" fill="white">{title}</text>
    <text y={small?62:74} fontSize={small?13.5:15} fontWeight="550" fill={color}>{sub}</text>
  </g>;
}

// Curves use the same control points in reverse for the response journey.
function path(start: Point, end: Point, vertical: boolean) {
  const [x,y]=start, [a,b]=end;
  const mid=vertical?(y+b)/2:(x+a)/2;
  return vertical ? `M${x} ${y}C${x} ${mid} ${a} ${mid} ${a} ${b}` : `M${x} ${y}C${mid} ${y} ${mid} ${b} ${a} ${b}`;
}

type Topology = { peers: Peer[]; mode: Mode; vlan:number; site:number; playing:boolean };
function Connection({ peers, mode, vlan, site, playing, small }: Topology & {small:boolean}) {
  const reply=mode==="Blob response", bgp=mode==="BGP exchange";
  const point=(col:number,row=0):Point=>small
    ? [row ? (row===1?86:254) : 170, 78+col*152]
    : [89+col*179, row ? (row===1?104:275) : 190];
  const zones = small ? [
    [7,6,326,292,"Customer network · AS 65010"],
    [7,304,326,146,bgp?"3 · Layer 2":"Layer 2 provider"],
    [7,455,326,150,bgp?`Site ${site}`:`Peering site ${site}`],
    [7,610,326,319,"Azure VNet · 10.20.0.0/16"],
  ] as const : [
    [8,8,344,358,"Customer network · AS 65010"],
    [360,8,174,358,bgp?"3 · Layer 2 provider":"Layer 2 provider"],
    [542,8,174,358,`Peering site ${site}`],
    [724,8,348,358,"Azure VNet · 10.20.0.0/16"],
  ] as const;
  function wire(i:number, up:boolean, branch=0) {
    const [x,y]=point(i, i===0||i===4?0:branch);
    const [a,b]=point(i+1,i>=3?0:branch);
    // Give each branch its own arrowhead where the paths fork or merge.
    const offset=branch===1?-10:10;
    const from=i===0?offset:0, to=i===3?offset:0;
    const start:Point=small?[x+from,y+68]:[x+51,y+from], end:Point=small?[a+to,b-44]:[a-51,b+to];
    const d=reply?path(end,start,small):path(start,end,small);
    if (!up || bgp) return <path key={i} d={d} fill="none" stroke={!up && i<4 ? red : "#809eba"} strokeWidth="2" strokeDasharray="5 5" opacity=".72"/>;
    return <FlowArrow key={i} d={d} index={branch===2?i+2:i} color={branch===2?blue:reply?lilac:mint} playing={playing} strokeWidth={2.75} radius={3.5} arrowSize={10} duration={1.8}/>;
  }
  const step=(i:number,peer="")=>String(reply ? 7-i : i)+peer;
  const bothUp=peers.every(p=>p.up);
  return <svg aria-hidden="true" className={small?s.small:s.wide} viewBox={small?"0 0 340 936":"0 0 1080 375"}>
    {zones.map(([x,y,w,h,label],i)=><g key={label}>
      <rect x={x} y={y} width={w} height={h} rx={16} fill={["#2d9c9b","#9a793f","#3767b9","#646ab3"][i]} fillOpacity=".09" stroke={["#56acb2","#b49e70","#76a3d9","#8e9bd8"][i]} strokeDasharray="5 5" strokeOpacity=".68"/>
      <text x={x+w/2} y={small && i===3 ? y+h-9 : y+21} textAnchor="middle" fontSize={small?13:15} fontWeight="600" fill="#ddedff">{label}</text>
    </g>)}
    {peers.map((p,i)=>{
      const row=i+1;
      const [x,y]=point(2,row);
      const [cx,cy]=point(1,row),[mx,my]=point(3,row);
      return <g key={p.link} data-er-peer={site+p.link}>
        {wire(0,p.up,row)}
        {wire(3,p.up,row)}
        {bgp ? <>
          {[false,true].map(back=>{
            const from:Point=small?[cx+(back?39:-39),cy+68]:[cx+51,cy+(back?10:-10)];
            const to:Point=small?[mx+(back?39:-39),my-44]:[mx-51,my+(back?10:-10)];
            const d=back?path(to,from,small):path(from,to,small);
            return p.up ? <FlowArrow key={String(back)} d={d} index={row+Number(back)} color={back?blue:mint} playing={playing} arrowSize={10} strokeWidth={2.5}/> :
              <path key={String(back)} d={d} stroke={red} strokeWidth="2" strokeDasharray="6 5" fill="none"/>;
          })}
          <text x={x} y={small?y-9:y-28} fill={amber} fontSize={small?13:15} textAnchor="middle">VLAN {vlan}</text>
          <text x={x} y={small?y+11:y+38} fontSize={small?13:15} fill={p.up?mint:red} fontWeight="700" textAnchor="middle">{p.up?"eBGP up":"Down"}</text>
        </> : <>
          {wire(1,p.up,row)}
          {wire(2,p.up,row)}
          <Station at={[x,y]} small={small} device="carrier" number={step(3,p.link)} title={`Link ${site}${p.link}`} sub={!p.up?"Offline":bothUp?"Active":"All flows"} unavailable={!p.up}/>
        </>}
        <Station at={[cx,cy]} small={small} device="router" number={step(2,p.link)} title={`Router ${p.link}`} sub={p.customer} unavailable={!p.up}/>
        <Station at={[mx,my]} small={small} device="edge" number={step(4,p.link)} title={`MSEE ${p.link}`} sub={p.microsoft} unavailable={!p.up}/>
      </g>;
    })}
    {wire(4,peers.some(p=>p.up))}
    <Station at={point(0)} small={small} device="office" number={step(1)} title="On-premises" sub="10.10.0.0/16"/>
    <Station at={point(4)} small={small} device="gateway" number={step(5)} title="VNet gateway" sub="ErGw2AZ"/>
    <Station at={point(5)} small={small} device="storage" number={step(6)} title="Blob endpoint" sub="10.20.1.4"/>
  </svg>;
}

const learn = "https://learn.microsoft.com/en-us/azure/expressroute/";
const setup = [
  {
    title:"Order the two links",
    text:"Confirm the provider offers two diverse Layer 2 handoffs at the chosen location. Verify single-site ordering is available there. Some providers require Metro. Request the service key only when ready for billing, share it securely with the carrier and wait for provider status Provisioned.",
    source:"Provision a circuit",
    link:learn+"expressroute-howto-circuit-portal-resource-manager",
  },{
    title:"Configure both peers",
    text:"Assign the two /30 networks shown above. Use the same VLAN on both links of one private peering. Allow TCP 179 between peer addresses and filter advertised prefixes. Check both BGP tables for 10.10.0.0/16 toward Microsoft and 10.20.0.0/16 toward the customer.",
    source:"Private peering requirements",
    link:learn+"expressroute-routing",
  },{
    title:"Connect the VNet",
    text:"Reserve GatewaySubnet 10.20.0.0/26 for ErGw2AZ. Keep BGP propagation enabled. Leave NSGs and default user-defined routes off this subnet. Create a gateway connection for each circuit. Across subscriptions, redeem one authorization per connection.",
    source:"Link the virtual network",
    link:learn+"expressroute-howto-linkvnet-portal-resource-manager",
  },{
    title:"Resolve and secure Blob",
    text:"Approve the Blob private endpoint in 10.20.1.0/24. Link privatelink.blob.core.windows.net to the resolver VNet. Forward blob.core.windows.net queries to its Azure DNS Private Resolver inbound endpoint. Confirm the normal storage name resolves to 10.20.1.4 from the LAN. Disable public access, enforce HTTPS and scope the Entra data role to the container.",
    source:"Hybrid DNS for private endpoints",
    link:"https://learn.microsoft.com/en-us/azure/private-link/private-endpoint-dns-integration",
  },{
    title:"Test the return route",
    text:"Read a test blob over TCP 443, validate its checksum and confirm an unauthorized identity cannot read it. Inspect learned prefixes, ARP and BGP availability per peer, traffic in both directions and drops. Test each link separately during an approved change window. Restore the route and repeat the read after convergence.",
    source:"ExpressRoute monitoring",
    link:learn+"monitor-expressroute-reference",
  },{
    title:"Rehearse site recovery",
    text:"For site redundancy, provision a second circuit at another peering location. Verify carrier and last-mile diversity. Advertise the required routes across both sites. Measure recovery after removing one site from a test path. Both circuits still share a gateway and region. Regional recovery needs a separately planned destination.",
    source:"Resiliency design",
    link:learn+"design-architecture-for-resiliency",
  },
];

export function ExpressRouteDesign({circuits=1,billingZone=1}:{circuits?:number;billingZone?:number}) {
  const id=useId();
  const healthy=useRef<HTMLButtonElement>(null);
  const [playing,toggle]=useFlowMotion();
  const [mode,setMode]=useState<Mode>("Blob request");
  const [failure,setFailure]=useState<Failure>("Healthy");
  const alternate=circuits===2;
  const site=failure==="Site 1 down" && alternate?2:1;
  const vlan=site===2?220:210;
  const peers:Peer[]=["A","B"].map((link,i)=>{
    const base=(site-1)*8+i*4;
    const up=site===2 || (failure!=="Site 1 down" && failure!==`Link ${link} down`);
    return {link, prefix:`10.254.0.${base}/30`,customer:`10.254.0.${base+1}`,microsoft:`10.254.0.${base+2}`,up};
  });
  const active=peers.filter(peer=>peer.up);
  const topology={mode,peers,vlan,site,playing};
  const headline=!active.length?"Site 1 isolated":site===2?"Rerouted via site 2":active.length===1?`Link ${active[0].link} carries traffic`:"Both links active";
  const outcome=!active.length
    ? "Both peerings are down. There is no second site in this estimate. The Azure endpoint remains available locally, but the on-premises client has lost its private route."
    : site===2
    ? "Links 2A and 2B carry separate flows after site 1 loses both peers. Restore links to see the preferred circuit resume traffic after route convergence."
    : active.length===1
    ? "After convergence, all flows use the surviving link. Verify it can carry peak demand. Interrupted sessions may need to reconnect."
    : "Equal-cost multipath (ECMP) distributes concurrent flows across links 1A and 1B. A TCP session normally follows one path per direction. The split can be uneven, and replies can use a different link.";
  return <div id="expressroute-connection" className={s.shell}>
    <ExpressRouteEnterprise circuits={circuits}/>
    <section id="expressroute-peering" aria-labelledby={id} style={{scrollMarginTop:95}}>
    <div className={s.figure}>
      <div className={s.heading}>
        <div>
          <h2 id={id}>Priced design · Private peering</h2>
          <p>{circuits===1?"1 circuit":"2 circuits"} · 1 Gbps each · Standard metered · <span>Billing zone {billingZone}</span></p>
        </div>
        <button type="button" onClick={toggle} aria-label={playing?"Pause ExpressRoute flow":"Play ExpressRoute flow"}>
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16"><path fill="currentColor" d={playing?"M3 2H6.5V14H3ZM9.5 2H13V14H9.5Z":"M3 1L15 8 3 15Z"}/></svg>
          {playing?"Pause":"Play"}
        </button>
      </div>
      <div className={s.toolbar}>
        <div role="group" aria-label="ExpressRoute traffic direction">
          {modes.map(m=><button key={m} type="button" aria-pressed={mode===m} onClick={()=>setMode(m)}>{m}</button>)}
        </div>
        <div role="group" aria-label="Simulate a failure on circuit 1">
          {states.map(f=><button key={f} type="button" ref={f==="Healthy"?healthy:undefined} aria-pressed={failure===f} onClick={()=>setFailure(f)}>{f}</button>)}
        </div>
      </div>
      <div className={s.canvas}>
        <div className={s.caption} aria-live="polite">
          <strong>{mode==="BGP exchange"?"Control plane":mode==="Blob request"?"HTTPS request":"HTTPS response"}</strong>
          {!active.length ? <span>Both links at site 1 are down. No route to the private endpoint.</span>
            : mode==="BGP exchange"
            ? <span><b>On-premises prefix → Microsoft</b> · <em>Azure prefix → Customer</em> · TCP 179</span>
            : mode==="Blob request"
            ? <span>LAN → Customer router → Provider → Microsoft edge → VNet gateway → Blob</span>
            : <span>Blob → VNet gateway → Microsoft edge → Provider → Customer router → LAN</span>}
        </div>
        <Connection {...topology} small={false}/>
        <Connection {...topology} small/>
      </div>
      <div className={s.status} aria-live="polite" aria-atomic="true" data-er-status={failure}>
        <div>
          <span>Simulation · Site {site}</span>
          <strong style={{color:!active.length?red:failure==="Healthy"?mint:amber}}>{headline}</strong>
        </div>
        <p>{outcome}</p>
        {failure!=="Healthy" && <button type="button" onClick={()=>{setFailure("Healthy");healthy.current?.focus();}}>Restore links</button>}
      </div>
      <div className={s.sessions}>
        {peers.map(peer=><div key={peer.link}>
          <strong>Link {site}{peer.link} · {peer.prefix}</strong>
          <span>VLAN {vlan} · <b style={{color:peer.up?mint:red}}>{peer.up?"BGP established":"BGP down"}</b></span>
          <span>AS 65010 · {peer.customer}</span><span>AS 12076 · {peer.microsoft}</span>
        </div>)}
      </div>
      <p className={s.note}>
        Each customer router peers with a Microsoft Enterprise Edge router (MSEE) over a provider link.
        {" "}{alternate?"The diagram follows one of the two sites. Select Site 1 down to inspect the second circuit.":"For site redundancy, compare two circuits at different peering locations."}
        {" "}<a href="#scenario">Change circuit count →</a>
      </p>
    </div>
    <details className={s.setup}>
      <summary>Connection checklist · Six steps from provider order to failover</summary>
      <p>These are example addresses. Check for overlapping prefixes and confirm the VLAN with the provider. ExpressRoute provides private connectivity. Use TLS to encrypt the storage connection.</p>
      <ol>{setup.map(({title,text,source,link})=><li key={title}><strong>{title}</strong><p>{text}</p>
        <a href={link} target="_blank" rel="noopener noreferrer">Microsoft Learn · {source}</a></li>)}</ol>
    </details>
    <p className={s.scope}>The peering location determines the billing zone independently of the Azure region. Each additional circuit in the estimate uses the same billing zone. Include access and cross-connect charges under <a href="#provider-costs">provider fees</a>. Budget separately for customer routers and DNS infrastructure. Simulating an outage leaves the quote unchanged.</p>
    </section>
  </div>;
}
