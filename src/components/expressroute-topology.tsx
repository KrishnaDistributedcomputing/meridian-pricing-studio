import type { ReactNode } from "react";
import { Equipment, type EquipmentKind } from "./expressroute-equipment";
import { FlowArrow } from "./flow-motion";
import { gatewayFor, type EnterpriseState, type Journey, type Side, type PeerName, type PeerTraffic } from "@/lib/architecture/expressroute-dr";
import s from "./expressroute-enterprise.module.css";

const mint = "#69ebd5", sky = "#86ccff", violet = "#c2adff", gold = "#ffcf84", red = "#ff9199";
type Point = [number,number];
const sides: Side[] = [1,2];
type Props = { state:EnterpriseState; load:PeerTraffic; view:Exclude<Journey,"Replication">; playing:boolean; small:boolean };
type Signal = "traffic" | "ready" | "offline" | "copy";
const paint = { traffic:mint, ready:"#7297bc", offline:red, copy:gold };

function curve(from:Point,to:Point,vertical:boolean) {
  const [x,y]=from, [a,b]=to;
  const xMid=(x+a)/2,yMid=(y+b)/2;
  return vertical ? `M${x} ${y} C${x} ${yMid} ${a} ${yMid} ${a} ${b}`
    : `M${x} ${y} C${xMid} ${y} ${xMid} ${b} ${a} ${b}`;
}

// Both layouts share the same route decisions. On mobile the WAN feeds two
// columns. On desktop the same two sites and regions form horizontal lanes.
export function EnterpriseTopology({ state:t, load, view, playing, small }:Props) {
  const reply=view==="Return", dns=view==="Private DNS";
  const target=load.destination;
  const focus=dns?sky:reply?violet:mint;
  const lane=(side:Side)=>small ? (side===1?87:265) : (side===1?99:372);
  const at=(col:number,side:Side):Point=>small
    ? [col===0?176:lane(side),[52,216,368,569,722,875][col]]
    : [[86,259,425,677,866,1065][col],col===0?214:lane(side)];
  const down=(n:Side)=>n===1?t.primaryDown:t.secondaryDown;
  function wire(name:string, from:Point, to:Point, status:Signal, i:number, vertical=small, reverse=reply) {
    const d=reverse?curve(to,from,vertical):curve(from,to,vertical);
    const color=status==="traffic"?focus:paint[status];
    const motion=status==="traffic" || status==="copy";
    return <g key={name} data-er-wire={name} data-signal-state={status}>
      {motion ? <>
        <path d={d} stroke={color} strokeOpacity=".13" strokeWidth="8" fill="none"/>
        <FlowArrow d={d} color={color} duration={1.85} index={name.endsWith("B")?i+3:i} strokeWidth={2.7} arrowSize={9}
          radius={3.1} playing={playing} strokeDasharray={status==="copy"?"6 3":undefined}/>
      </> : <path d={d} stroke={color} opacity={status==="offline" ? .73 : .8} strokeWidth="1.8" fill="none" strokeDasharray={status==="offline"?"3 6":"6 5"}/>}
    </g>;
  }
  function segment(col:number, side:Side, other:Side, status:Signal, name:string, offset=0) {
    const [x,y]=at(col,side),[a,b]=at(col+1,other);
    return wire(name,small?[x+offset,y+67]:[x+46,y+offset],
      small?[a+offset,b-36]:[a-46,b+offset],status,col);
  }
  const headers:ReactNode[]=[];
  function border(x:number,y:number,w:number,h:number,label:string,color:string,selected=false,sub?:string) {
    // Place labels above cross-connections and keep both replication lanes clear.
    const mid=sub?x+154:x+w/2;
    headers.push(<g key={x+"-"+y} fill={color} fontSize={small?13:15} fontWeight="650">
      {small && <rect x={mid-78} y={y+5} width="156" height="23" rx="7" fill="#102e50"/>}
      <text x={mid} y={y+22}>{label}</text>
      {sub && <text x={x+408} y={y+22}>{sub}</text>}
    </g>);
    return <rect x={x} y={y} width={w} height={h} rx={15} fill={color} fillOpacity={selected ? .07 : .025}
      stroke={color} strokeOpacity={selected ? .8 : .52} strokeDasharray={selected?undefined:"5 4"}/>;
  }
  function station(col:number, side:Side, kind:EquipmentKind, title:string, sub:string, color:string, offline=false) {
    const [x,y]=at(col,side);
    const selected=t.circuit && target && (col===0 || (col<3 ? t.circuit===side : target===side));
    const number=reply?6-col:col+1;
    return <g transform={`translate(${x} ${y})`} data-device={kind} data-side={side}>
      <g transform={small?"scale(.84)":undefined}>
        <Equipment kind={kind} color={color} down={offline}/>
      </g>
      {selected && !offline && <g transform={small?"translate(-35 -19)":"translate(-39 -27)"}>
        <circle r="11.5" fill={focus} stroke="#09243e" strokeWidth="1.3"/>
        <text y="4.4" fontSize="13" fontWeight="800" fill="#09243e">{number}</text>
      </g>}
      <text y={small?45:57} fontSize={small?14:16} fontWeight="700" fill="#f6faff">{title}</text>
      <text y={small?62:77} fontSize={small?12.6:14.5} fontWeight="560" fill={offline?red:color}>{sub}</text>
    </g>;
  }
  const connection=(a:Side,b:Side):Signal=>!t.links[a]||down(b)?"offline":t.circuit===a&&target===b?"traffic":"ready";
  const mesh=sides.flatMap(a=>sides.map(b=>({a,b,signal:connection(a,b)})));
  // The highlighted diagonal is drawn last at intersections. A crossing is
  // never an additional router or a peering between the two circuits.
  mesh.sort((a,b)=>Number(a.signal==="traffic")-Number(b.signal==="traffic"));
  return <svg aria-hidden="true" className={small?s.small:s.wide} viewBox={small?"0 0 352 958":"0 0 1180 492"}
    textAnchor="middle" data-er-map={small?"narrow":"wide"}>
    {!small && border(8,8,155,472,"Enterprise",sky)}
    {sides.map(n=>{
      const left=small?lane(n)-82:179, y=small?126:lane(n)-91;
      const selected=t.circuit===n;
      const siteColor=!t.links[n]?red:selected?mint:sky;
      const regionColor=down(n)?red:t.active===n?mint:violet;
      const name=n===1?"Primary":"Secondary";
      const state=down(n)?"Offline":t.active===n?(t.readOnly?"Read only":n===1&&t.zoneLoss?"1 zone lost":"Serving"):
        n===1?"Syncing":t.drill&&t.phase===1?"Testing":"Standby";
      const hub=n===1?20:30;
      return <g key={n}>
        {border(left,y,small?164:326,small?314:199,
          small?`Site ${n} · ${t.links[n]}/2 up`:`Site ${n}   ·   Circuit ${n}   ·   ${t.links[n]}/2 links up`,siteColor,selected)}
        {border(small?left:586,small?451:y,small?164:585,small?501:199,
          small?`${name} · ${state}`:`${name} region · ${state}`,regionColor,t.active===n,small?undefined:`Hub 10.${hub}.0.0/16`)}
      </g>;
    })}
    {!small && <>
      <text x="86" y="62" fill={sky} fontSize="14">AS 65010</text>
      <text x="86" y="401" fill="#d1e6ff" fontSize="14">Diverse access</text>
      <text x="86" y="423" fill="#d1e6ff" fontSize="14">Prefix filters</text>
      <text x="86" y="445" fill="#d1e6ff" fontSize="14">TLS + Entra ID</text>
    </>}
    {mesh.map(({a,b,signal})=>segment(2,a,b,signal,`site-${a}-hub-${b}`))}
    {sides.map(n=>{
      const active=t.circuit===n && target!==null;
      const siteStatus:Signal=!t.links[n]?"offline":active?"traffic":"ready";
      const regionStatus:Signal=down(n)?"offline":target===n&&t.circuit?"traffic":"ready";
      const peerA:PeerName = `${n}A`, peerB:PeerName = `${n}B`;
      const status=(peer:PeerName):Signal=>!t.up[peer]?"offline":load.selected(peer)?"traffic":"ready";
      const label=(peer:PeerName)=>peer+" "+(!t.up[peer]?"Down":load.selected(peer)?
        (dns?"DNS":load.gbps(peer)+" Gbps"):"Up");
      const region=n===1?20:30;
      const app=n===1?"Primary app":"DR app";
      const standby=n===2 && !down(n) && t.active!==n && t.phase!==1;
      const address=`10.${region+1}.1.10`;
      return <g key={n}>
        {segment(0,1,n,siteStatus,"wan-"+n)}
        {segment(1,n,n,status(peerA),"peering-"+peerA,small?-18:-10)}
        {segment(1,n,n,status(peerB),"peering-"+peerB,small?18:10)}
        {segment(3,n,n,regionStatus,"hub-"+n)}
        {segment(4,n,n,regionStatus,"service-"+n)}
        {station(1,n,"edge",small?`Edge ${n}A / ${n}B`:`Routers ${n}A / ${n}B`,`VLAN ${n===1?210:220}`,mint,!t.links[n])}
        {station(2,n,"msee","MSEE pair","AS 12076",sky,!t.links[n])}
        {station(3,n,"gateway",gatewayFor(load.speed),small?`10.${region}.0.0/26`:"GatewaySubnet",sky,down(n))}
        {station(4,n,dns?"dns":"app",dns?"DNS inbound":app,
          dns?`10.${region}.2.4`:standby?"VMs off · ASR":n===1&&t.zoneLoss?"1 VM healthy":`ILB ${address}`,violet,down(n))}
        {station(5,n,dns?"dns":"blob",dns?"Private zone":n===2&&t.readOnly?"Read replica":"Blob endpoint",
          `10.${region}.1.4`,mint,down(n))}
        {[peerA,peerB].map((peer,i)=><text key={peer} fontWeight="650"
          x={small?lane(n)+(i?26:-26):337} y={small?307:lane(n)+(i?32:-24)}
          textAnchor={small?(i?"start":"end"):"middle"}
          fill={!t.up[peer]?red:load.selected(peer)?focus:"#c7d9ef"} fontSize={small?12.5:12}>
          {small?peer:label(peer)}
        </text>)}
        {!small && <>
          <text x="772" y={lane(n)-13} fill="#d9e9ff" fontSize="13.5">{dns?"Port 53":"Peering"}</text>
          <text x="965" y={lane(n)-13} fill="#d9e9ff" fontSize="13.5">{dns?"Lookup":"TLS 443"}</text>
        </>}
      </g>;
    })}
    {station(0,1,"wan",small?"WAN · AS 65010":"Private WAN","10.10.0.0/16",mint,false)}
    {!dns && [4,5].map(col=>{
      const [x,y]=at(col,1), [a,b]=at(col,2);
      const reverse=t.replication==="reverse", paused=t.replication==="paused";
      const caption=col===4?"ASR":reverse?"Copy":"Blob";
      const label=col===4?"ASR · VM disks":reverse?"Reconcile data":"Object replication";
      const offset=small?0:32;
      return <g key={col}>
        {wire("replication-"+col,small?[x+39,y]:[x+offset,y+90],small?[a-39,b]:[a+offset,b-46],
          paused?"offline":"copy",col,!small,reverse)}
        <text x={small?176:x+16} y={small?y-9:259} textAnchor={small?"middle":"end"}
          fill={paused?red:gold} fontWeight="620" fontSize={small?12:14}>{small?caption:label}</text>
        {paused && <text x={small?176:x+16} y={small?y+18:277} textAnchor={small?"middle":"end"}
          fill={red} fontSize={small?11:12.5}>Paused</text>}
      </g>;
    })}
    {!small && <g fill="#b9d4f5" fontSize="14">
      <text x="342" y="236">Customer edge · Carrier · Microsoft</text>
      <text x="342" y="258">Independent last miles and power</text>
    </g>}
    {headers}
  </svg>;
}
