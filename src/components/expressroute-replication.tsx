import type { EnterpriseState } from "@/lib/architecture/expressroute-dr";
import { Equipment, type EquipmentKind } from "./expressroute-equipment";
import { FlowArrow } from "./flow-motion";
import s from "./expressroute-replication.module.css";

type Props = { state: EnterpriseState; playing: boolean };
type Point = [number, number];
type Signal = "copy" | "ready" | "offline";
const mint = "#69ebd5", sky = "#86ccff", violet = "#c2adff", gold = "#ffcf84", red = "#ff9199";

// The vault coordinates the recovery plan. Only the two data lanes carry bytes.
// The secondary writable container is never the object replication destination.
function CopyMap({ state:t, playing, small }: Props & { small:boolean }) {
  const reverse = t.replication === "reverse", paused = t.replication === "paused";
  const vmRestored = t.primaryDown && t.phase >= 1;
  const writable = t.primaryDown && t.phase === 3;
  const at = (row:number, blob=false):Point => small
    ? [blob ? 263 : 89, [203,357,553,707][row]]
    : [[140,442,738,1040][row],blob ? 401 : 204];
  const src = reverse ? 3 : 0, cache = reverse ? 2 : 1, disks = reverse ? 1 : 2;
  function node(pos:Point, kind:EquipmentKind, title:string, sub:string, color:string, down=false) {
    return <g transform={`translate(${pos[0]} ${pos[1]})`} data-device={kind}>
      <g transform={small?"scale(.83)":undefined}><Equipment kind={kind} color={color} down={down}/></g>
      <text y={small ? 46 : 57} fill="white" fontSize={small?14:17} fontWeight="700">{title}</text>
      <text y={small ? 64 : 78} fill={down?red:color} fontSize={small?12.5:15}>{sub}</text>
    </g>;
  }
  function line(id:string, a:Point, b:Point, label:string, status:Signal, index:number) {
    const sign = reverse ? -1 : 1;
    const [x,y] = a, [u,v] = b;
    const d = small ? `M${x} ${y+(reverse?-35:72)} V${v+(reverse?72:-35)}`
      : `M${x+sign*47} ${y} H${u-sign*47}`;
    const color = status === "copy" ? gold : status === "offline" ? red : "#abc7e7";
    const cx = (x+u)/2, cy = (y+v)/2 + (small ? (id==="replication-4" ? 40 : 18) : -14);
    return <g data-er-wire={id} data-signal-state={status}>
      {status === "copy" ? <FlowArrow d={d} color={color} index={index} playing={playing} radius={3.2}
        duration={2.1} strokeWidth={2.7} arrowSize={9} strokeDasharray="6 3"/> :
        <path d={d} fill="none" stroke={color} strokeDasharray={status==="offline"?"3 6":"6 5"} strokeWidth="2"/>}
      {small && <rect x={cx-57} y={cy-11} width="114" height="22" rx="7" fill="#0c2440"/>}
      <text x={cx} y={cy+4} fontSize={small?12:14} fill={color} fontWeight="600">{label}</text>
    </g>;
  }
  const cross = paused ? "offline" : "copy";
  return <svg viewBox={small?"0 0 352 800":"0 0 1180 504"} textAnchor="middle" aria-hidden="true"
    className={small?s.small:s.wide} data-er-map={small?"narrow":"wide"}>
    <rect x="7" y="7" width={small?338:1166} height="79" rx="14" fill="#162f51" stroke="#49698e"/>
    <g transform="translate(49 47) scale(.77)"><Equipment kind="vault" color={violet}/></g>
    <g textAnchor="start">
      <text x="95" y="39" fontSize={small?14:17} fontWeight="700" fill="white">Recovery Services vault</text>
      <text x="95" y="61" fontSize={small?12:15} fill="#cee3ff">
        {small?"Plan orchestration only · No disk I/O":"Orchestrates VM recovery order and recovery points. Disk changes bypass the vault."}
      </text>
    </g>
    {!small && <text x="1140" y="51" textAnchor="end" fontSize="16" fontWeight="650" fill={paused?red:gold}>
      {paused?"Cross-region copy paused":reverse?"Reverse protection":"Forward protection"}
    </text>}
    {[false,true].map(second => {
      const down = second?t.secondaryDown:t.primaryDown;
      const color = down?red:second?violet:sky;
      const status = down?"Offline":second===reverse?"Source":vmRestored?"Recovery":"Target";
      const x = small?7:second?599:7, y = small && second ? 449 : 99;
      return <g key={x+y}>
        <rect x={x} y={y} width={small?338:574} height={small?342:396} rx="14" fill={color} fillOpacity=".04" stroke={color} strokeOpacity=".65"/>
        <text x={x+(small?169:287)} y={y+24} fontSize={small?14:16} fill={color} fontWeight="650">
          {small && second ? <><tspan x="176" y="469">Secondary</tspan><tspan x="176" y="487">{status}</tspan></> :
            (second?"Secondary":"Primary")+" region · "+status}
        </text>
      </g>;
    })}
    <path d={small?"M176 134V423 M176 499V773":"M24 307H562 M616 307H1156"} stroke="#6986a5" strokeDasharray="4 6"/>
    {line("vm-cache",at(src),at(cache),t.primaryDown?"Stopped":"Disk writes",t.primaryDown?"offline":"copy",0)}
    {line("replication-4",at(cache),at(disks),paused?"ASR paused":reverse?"Reprotect VMs":"Site Recovery",cross,1)}
    {line("replication-5",at(reverse?2:0,true),at(reverse?0:2,true),paused?"Copy paused":reverse?"Manual copy":"Async copy",cross,2)}
    {line("blob-release",at(reverse?3:2,true),at(reverse?2:3,true),reverse?"Check delta":writable?"Copy verified":t.readOnly?"Verify first":"Approval gate",
      reverse?"copy":t.secondaryDown?"offline":"ready",3)}
    {node(at(src),"app",reverse?"DR app VMs":"App VMs",t.zoneLoss?"1 VM healthy":"Managed disks",sky,t.primaryDown)}
    {node(at(cache),"blob","ASR cache","Source account",sky,t.primaryDown)}
    {node(at(disks),vmRestored?"app":"blob",vmRestored?"Recovered VMs":"Replica disks",
      vmRestored?"Booted from point":"Managed disks",violet,t.secondaryDown)}
    {node(at(0,true),"blob",reverse?"Clean target":"Block blobs",reverse?"Verify manifests":"Change feed on",mint,t.primaryDown)}
    {node(at(2,true),reverse?"dns":"blob",reverse?"Reconciliation":"Object replica",reverse?"Compare checksums":"Read only",violet,t.secondaryDown)}
    {node(at(3,true),"blob","Write container",writable||reverse?"Sole writer":"Separate · locked",mint,t.secondaryDown)}
    <g transform={small?(reverse?"translate(89 205)":"translate(89 720)"):(reverse?"translate(140 200)":"translate(1040 200)")}>
      <text fill={gold} fontSize={small?13:16} fontWeight="650">{reverse?"Planned failback":"VM recovery"}</text>
      <text fill="#d1e6ff" y="21" fontSize={small?12:14}>{vmRestored?"Test private probes":reverse?"Wait for sync":"Select a point"}</text>
    </g>
  </svg>;
}

export function ReplicationTopology(props:Props) {
  const { state:t } = props;
  const summary = t.replication === "reverse"
    ? "Site Recovery reprotects secondary VMs through a secondary cache to primary managed disks. Reconcile the writable container into a clean primary target separately."
    : "Site Recovery uses a primary cache for VM disk changes and secondary managed disk replicas. Separate accounts asynchronously replicate eligible versioned block blobs to a read-only container.";
  return <>
    <CopyMap {...props} small={false}/>
    <CopyMap {...props} small/>
    <span className={s.description}>{summary} The Recovery Services vault coordinates recovery.
      {t.replication==="paused" && " Cross-region transfers are paused."}
      {t.readOnly && " Validate and copy data before releasing secondary writes."}
      {t.phase===3 && " Only the separate secondary write container is open for writes."}
    </span>
  </>;
}
