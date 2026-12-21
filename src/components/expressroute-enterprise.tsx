"use client";

import { useState } from "react";
import { useFlowMotion } from "./flow-motion";
import { enterpriseState, journeys, peeringFaults, recoverySteps, regionalFaults,
  type Journey, type PeeringFault, type RegionalFault, type EnterpriseState } from "@/lib/architecture/expressroute-dr";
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
  if(view==="Return") return "The app returns the result over the gateway connection with weight "+policy+" for 10.10.0.0/16. The illustrated reply uses link "+t.circuit+"B. Check stateful devices for asymmetric flows.";
  return (t.readOnly?"Pilot clients":"Clients")+" prefer circuit "+t.circuit+" for equal prefixes (local preference "+policy+"). The internal load balancer at 10."+(hub+1)+".1.10 selects a healthy VM. The VM’s managed identity reads Blob over HTTPS through the hub private endpoint.";
}

export function ExpressRouteEnterprise({ circuits }:{ circuits:number }) {
  const [peering,setPeering]=useState<PeeringFault>("All links up");
  const [region,setRegion]=useState<RegionalFault>("Healthy");
  const [step,setStep]=useState(0);
  const [view,setView]=useState<Journey>("Request");
  const [playing,toggle]=useFlowMotion();
  const state=enterpriseState(peering,region,step);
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
    <section className={s.panel} aria-labelledby="enterprise-title">
      <div className={s.head}>
        <div>
          <h2 id="enterprise-title">ExpressRoute enterprise failover</h2>
          <p>2 peering sites · 2 Azure regions · 4 gateway connections</p>
        </div>
        <div className={s.actions}>
          <button type="button" onClick={()=>{setPeering("All links up");changeRegion("Healthy");setView("Request");}}>Reset drill</button>
          <button type="button" onClick={toggle} aria-label={playing?"Pause enterprise flow":"Play enterprise flow"}>
            {playing?"Ⅱ  Pause":"▷  Play"}
          </button>
        </div>
      </div>
      <div className={s.controls}>
        <Choices label="Peering" options={peeringFaults} value={peering} select={setPeering}/>
        <Choices label="Azure" options={regionalFaults} value={region} select={changeRegion}/>
      </div>
      <div className={s.result} role="status" data-er-result={state.result}>
        <div>
          <strong>{state.result}</strong>
          <span>{health}/4 BGP sessions · {state.circuit?state.service:"WAN disconnected"}</span>
        </div>
        <p>{state.summary}</p>
      </div>
      {state.drill && <div className={s.drill} data-er-phase={step}>
        <div aria-live="polite"><strong>{step+1} / {recoverySteps.length} · {stage.label}</strong>
          <p>{stage.gate}</p>
          {blocked && <p><b>Restore at least one site to verify the client path before continuing.</b></p>}
        </div>
        <button type="button" disabled={blocked} onClick={advance}>{stage.action} →</button>
      </div>}
      <div className={s.map}>
        <div className={s.views}>
          <Choices label="Trace" options={journeys} value={view} select={setView}/>
          <div className={s.key} data-trace={view}>
            <span>{view==="Replication"?"Protection":"Selected"}</span><span>Available</span>{view!=="Private DNS" && <span>Replication</span>}<span>Down</span>
          </div>
        </div>
        {view==="Replication" ? <ReplicationTopology state={state} playing={playing}/> : <>
          <EnterpriseTopology state={state} view={view} playing={playing} small={false}/>
          <EnterpriseTopology state={state} view={view} playing={playing} small/>
        </>}
        <p className={s.explain} aria-live="polite">{explain(view,state)}</p>
      </div>
      <div className={s.foundation}>
        <div><b>Regional availability</b><p>ErGw2AZ, zone-redundant Standard internal load balancer, two VMs in separate zones and Hot ZRS storage.</p></div>
        <div><b>Security boundaries</b><p>Filter prefixes at both edges. Limit spoke traffic with NSGs. Require TLS, managed identity and container-scoped access. Block public Blob access.</p></div>
        <div><b>Detection and audit</b><p>Correlate BGP and ARP by peer, gateway drops, private probes, ASR jobs and Blob change feed lag. Route alerts outside the affected region.</p></div>
      </div>
    </section>
    <div className={s.scope}>
      <strong>Simulation only</strong>
      <p>The <a href="#expressroute-peering">priced connection</a> covers {circuits===1?"one circuit":"two circuits"} and one regional Blob workload. The exercise always uses two circuits. Price the second hub, DNS, peering, app tier, replication, backups, recovery tests and carrier services separately. Simulating failures leaves your estimate unchanged.</p>
    </div>
    <ExpressRouteRouting/>
    <ExpressRouteRunbook/>
  </>;
}
