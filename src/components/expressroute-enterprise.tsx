"use client";

import { useEffect, useState } from "react";
import { useFlowMotion } from "./flow-motion";
import { enterpriseState, journeys, peeringFaults, recoverySteps, regionalFaults,
  gatewayFor, peerNames, peerTraffic, type CircuitSpeed, type PeerTraffic,
  type Journey, type PeeringState, type RegionalFault, type EnterpriseState } from "@/lib/architecture/expressroute-dr";
import { ReplicationTopology } from "./expressroute-replication";
import { EnterpriseTopology } from "./expressroute-topology";
import { ExpressRouteRouting } from "./expressroute-routing";
import { ExpressRouteRunbook } from "./expressroute-runbook";
import s from "./expressroute-enterprise.module.css";

function Choices<T extends string>({ label, options, value, select }: {
  label:string; options:readonly T[]; value:T; select:(choice:T)=>void;
}) {
  return <div role="group" aria-label={label} className={s.choices}>
    <span>{label}</span>
    {options.map(option=><button key={option} type="button" aria-pressed={option===value}
      onClick={()=>select(option)}>{option}</button>)}
  </div>;
}

function Distribution({load,state}:{load:PeerTraffic; state:EnterpriseState}) {
  const up=state.up;
  return <div className={s.loads} aria-live="polite" aria-atomic="true" data-er-demand={load.offered}>
    <div className={s.total}>
      <b>{load.carried ? load.carried+" Gbps" : "Traffic stopped"}</b>
      <span>{load.carried ? (load.single?"1 TCP flow":"7 TCP flows") : load.offered+" Gbps held"}</span>
    </div>
    {peerNames.map(peer=>{
      const rate=load.gbps(peer);
      const status=!up[peer]?"Down":load.selected(peer)?rate+" Gbps":state.circuit===Number(peer[0])?"Idle":"Ready";
      return <div key={peer} data-er-load={peer} data-er-rate={rate}
        className={!up[peer]?s.failed:rate?s.carrying:s.ready}>
        <span>Link {peer}</span><b>{status}</b>
        <div className={s.track} aria-hidden="true"><i style={{width:(load.flows[peer]*10)+"%"}}/></div>
      </div>;
    })}
  </div>;
}

function explain(view:Journey, t:EnterpriseState) {
  if(view==="Replication") {
    if(t.replication==="paused") return "Cross-region copies are interrupted. Inspect the last common checkpoint before promoting any replica. A healthy BGP session says nothing about data freshness.";
    if(t.replication==="reverse") return "Reprotect the VMs from secondary to primary. Reconcile the writable container separately to a clean primary target. Confirm both data sets agree before failback.";
    return "Site Recovery sends VM disk changes through a source cache to replica disks. Blob object replication copies eligible block blobs asynchronously. These paths stay within Azure.";
  }
  if(!t.circuit) return "No client path exists through either circuit. Validate Azure resources independently while the network team restores private connectivity.";
  const hub=t.dns===1?20:30;
  if(view==="Private DNS") return "A WAN forwarder queries the inbound resolver at 10."+hub+".2.4 over UDP or TCP 53. The regional storage name resolves through the linked private zone to 10."+hub+".1.4. Changing the app record is a separate action.";
  if(!t.active) return "No production request or reply is shown. Recover and validate the application before admitting clients. Private DNS can be checked independently.";
  const policy=t.circuit===1?200:100;
  if(view==="Return") return "The app returns the result over the gateway connection with weight "+policy+" for 10.10.0.0/16. The return path is selected independently. Check stateful devices for asymmetric flows.";
  return (t.readOnly?"Pilot clients":"Clients")+" prefer circuit "+t.circuit+" for equal prefixes (local preference "+policy+"). The internal load balancer at 10."+(hub+1)+".1.10 selects a healthy VM. The VM’s managed identity reads Blob over HTTPS through the hub private endpoint.";
}

export function ExpressRouteEnterprise({ circuits }:{ circuits:number }) {
  const [peering,setPeering]=useState<PeeringState>("All links up");
  const [region,setRegion]=useState<RegionalFault>("Healthy");
  const [step,setStep]=useState(0);
  const [view,setView]=useState<Journey>("Request");
  const [speed,setSpeed]=useState<CircuitSpeed>(10);
  const [single,setSingle]=useState(false);
  const [playing,toggle]=useFlowMotion();
  const converging=peering==="Converging";
  // Compress the handback for the animation only. A paused exercise keeps
  // both preferred routes out of service until the operator advances it.
  useEffect(()=>{
    if(!converging || !playing) return;
    const timer=window.setTimeout(()=>setPeering("Site 1 restored"),3500);
    return ()=>window.clearTimeout(timer);
  },[converging,playing]);
  const state=enterpriseState(peering,region,step);
  const load=peerTraffic(state,view,speed,single);
  const dataView=view==="Request" || view==="Return";
  const stage=recoverySteps[state.phase];
  const blocked=!state.circuit && step>=1 && step<5;
  function changeRegion(value:RegionalFault) {
    if(value!==region) { setRegion(value); setStep(0); }
  }
  function advance() {
    if(step===recoverySteps.length-1) changeRegion("Healthy");
    else setStep(step+1);
    setView(step===3?"Replication":"Request");
  }
  const health=state.links[1]+state.links[2];
  return <>
    <section id="expressroute-ecmp" className={s.panel} aria-labelledby="enterprise-title">
      <div className={s.head}>
        <div>
          <h2 id="enterprise-title">ExpressRoute enterprise failover</h2>
          <p>Active-active links · 2 peering sites · 2 Azure regions</p>
        </div>
        <div className={s.actions}>
          <button type="button" onClick={()=>{setPeering("All links up");changeRegion("Healthy");setView("Request");setSpeed(10);setSingle(false);}}>Reset drill</button>
          <button type="button" onClick={toggle} aria-label={playing?"Pause enterprise flow":"Play enterprise flow"}>
            <svg aria-hidden="true" width="12" height="12" viewBox="0 0 16 16" style={{verticalAlign:"-1px"}}>
              <path fill="currentColor" d={playing?"M3 2H6V14H3ZM10 2H13V14H10Z":"M3 1L15 8 3 15Z"}/>
            </svg>{" "}{playing?"Pause":"Play"}
          </button>
        </div>
      </div>
      <div className={s.controls}>
        <Choices label="Peering" options={peeringFaults} value={peering==="Site 1 restored"?"All links up":peering} select={setPeering}/>
        <Choices label="Azure" options={regionalFaults} value={region} select={changeRegion}/>
      </div>
      <div className={s.result} role="status" data-er-result={state.result}>
        <div>
          <strong>{state.result}</strong>
          <span>{health}/4 BGP sessions · {state.circuit?state.service:"WAN disconnected"}</span>
        </div>
        <p>{state.summary}</p>
        {peering==="Site 1 down" && <button type="button" onClick={()=>setPeering("Converging")}>Restore site 1</button>}
        {converging && <button type="button" onClick={()=>setPeering("Site 1 restored")}>Finish convergence</button>}
      </div>
      {state.drill && <div className={s.drill} data-er-phase={step}>
        <div aria-live="polite"><strong>{step+1} / {recoverySteps.length} · {stage.label}</strong>
          <p>{stage.gate}</p>
          {blocked && <p><b>Restore at least one site to verify the client path before continuing.</b></p>}
        </div>
        <button type="button" disabled={blocked} onClick={advance}>{stage.action} →</button>
      </div>}
      <div className={s.map} data-direction={view}>
        {dataView && <>
          <div className={s.samples}>
            <Choices label="Simulated circuit" options={["10 Gbps","1 Gbps"] as const} value={speed===10?"10 Gbps":"1 Gbps"}
              select={n=>setSpeed(n==="10 Gbps"?10:1)}/>
            <Choices label="Traffic" options={["Multiple flows","One TCP flow"] as const} value={single?"One TCP flow":"Multiple flows"}
              select={choice=>setSingle(choice==="One TCP flow")}/>
          </div>
          <Distribution load={load} state={state}/>
        </>}
        <div className={s.views}>
          <Choices label="Trace" options={journeys} value={view} select={setView}/>
          <div className={s.key} data-trace={view}>
            <span>{view==="Replication"?"Protection":"Selected"}</span><span>Available</span>{view!=="Private DNS" && <span>Replication</span>}<span>Down</span>
          </div>
        </div>
        {view==="Replication" ? <ReplicationTopology state={state} playing={playing}/> : <>
          <EnterpriseTopology state={state} load={load} view={view} playing={playing} small={false}/>
          <EnterpriseTopology state={state} load={load} view={view} playing={playing} small/>
        </>}
        <p className={s.explain} aria-live="polite">{explain(view,state)}</p>
      </div>
      {dataView && <div className={s.ecmp}>
        <b>Equal-cost multipath (ECMP)</b>
        <p>{single?"One TCP connection uses a single path while routes remain stable. Switch to Multiple flows to see concurrent use of both links.":"This example uses seven independent TCP connections. ECMP assigns each flow to one path. The split can be uneven."}
          {" "}The five-tuple identifies a flow by source and destination IP addresses, source and destination ports, and protocol.
          {" "}<a href="https://learn.microsoft.com/en-us/azure/expressroute/expressroute-faqs">ECMP guidance</a>
        </p>
        <p>Rates illustrate one direction of WAN traffic. Size <a href="https://learn.microsoft.com/en-us/azure/expressroute/designing-for-high-availability-with-expressroute">each link</a> for peak demand on its own.
          {" "}{state.circuit && state.active && <>The {speed} Gbps example leaves <b>{Math.round((speed-load.carried)*10)/10} Gbps</b> of headroom on a single link. </>}
          Check provider limits and gateway performance under load.</p>
      </div>}
      <div className={s.foundation}>
        <div><b>Regional availability</b><p>{gatewayFor(speed)}, zone-redundant Standard internal load balancer, two VMs in separate zones and Hot ZRS storage.</p></div>
        <div><b>Security boundaries</b><p>Filter prefixes at both edges. Limit spoke traffic with NSGs. Require TLS, managed identity and container-scoped access. Block public Blob access.</p></div>
        <div><b>Detection and audit</b><p>Correlate BGP and ARP by peer, gateway drops, private probes, ASR jobs and Blob change feed lag. Route alerts outside the affected region.</p></div>
      </div>
    </section>
    <div className={s.scope}>
      <strong>Simulation only</strong>
      <p>The <a href="#expressroute-peering">priced connection</a> covers {circuits===1?"one circuit":"two circuits"} at 1 Gbps and one regional Blob workload. The exercise always uses two circuits. The 10 Gbps example uses <a href="https://learn.microsoft.com/en-us/azure/expressroute/expressroute-about-virtual-network-gateways">ErGw3Az gateways</a> and does not change pricing. Price the second hub, DNS, peering, app tier, replication, backups, recovery tests and carrier services separately. Simulating failures leaves your estimate unchanged.</p>
    </div>
    <ExpressRouteRouting/>
    <ExpressRouteRunbook/>
  </>;
}
