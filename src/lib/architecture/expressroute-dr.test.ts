import { describe, expect, it } from "vitest";
import { enterpriseState, peeringFaults, recoverySteps, regionalFaults, peerTraffic, peerNames, journeys, type PeeringState, type Journey, type CircuitSpeed } from "./expressroute-dr";

describe("ExpressRoute enterprise exercise", () => {
  it("distinguishes a link, a peering location and a region", () => {
    expect(enterpriseState("Link 1A down", "Healthy", 0)).toMatchObject({ links: {1:1, 2:2}, circuit:1, active:1 });
    expect(enterpriseState("Site 1 down", "Healthy", 0)).toMatchObject({ circuit:2, active:1 });
    expect(enterpriseState("Site 2 down", "Zone down", 0)).toMatchObject({ circuit:1, active:1, zoneLoss:true });
    expect(enterpriseState("All links up", "Secondary down", 0)).toMatchObject({ active:1, replication:"paused" });
  });
  it("does not route to unverified data or re-open primary on BGP recovery", () => {
    const phases = recoverySteps.map((_,i) => enterpriseState("Site 1 down","Primary down",i));
    expect(phases.map(s=>s.active)).toEqual([null,null,2,2,2,1]);
    expect(phases.map(s=>s.service)).toEqual(["Held","Held","Read only","Read / write","Read / write","Read / write"]);
    expect(phases.map(s=>s.replication)).toEqual(["paused","paused","paused","paused","reverse","forward"]);
    expect(phases.map(s=>s.circuit)).toEqual([2,2,2,2,2,2]);
    expect(enterpriseState("All links up","Primary down",3)).toMatchObject({ active:2, circuit:1 });
    expect(enterpriseState("All links up","Primary down",999).active).toBeNull();
  });
  it("keeps the WAN outage independent of Azure recovery", () => {
    for (const p of peeringFaults) for (const r of regionalFaults) for (let step=0; step<recoverySteps.length; step++) {
      const s=enterpriseState(p,r,step);
      expect(s.circuit === null).toBe(p === "Both sites down");
      if (!s.circuit) expect(s.result).toBe("No private route");
      if (s.circuit) expect(s.links[s.circuit]).toBeGreaterThan(0);
      if (s.primaryDown) expect(s.active).not.toBe(1);
      if (s.secondaryDown) expect(s.active).toBe(1);
      if (s.active) expect(s.dns).toBe(s.active);
      if (r !== "Primary down") expect(s.phase).toBe(0);
    }
  });
});

describe("per-flow ExpressRoute traffic",()=>{
  const trace = (p:PeeringState, view:Journey="Request", speed:CircuitSpeed=10, single=false) =>
    peerTraffic(enterpriseState(p,"Healthy",0),view,speed,single);
  it.each([
    ["All links up",[4,3,0,0]],
    ["Link 1A down",[0,7,0,0]],
    ["Link 1B down",[7,0,0,0]],
    ["Site 1 down",[0,0,4,3]],
    ["Converging",[0,0,4,3]],
    ["Site 1 restored",[4,3,0,0]],
    ["Site 2 down",[4,3,0,0]],
    ["Both sites down",[0,0,0,0]],
  ] as const)("keeps each flow on one healthy link during %s",(peering,expected)=>{
    for (const view of ["Request","Return"] as const) {
      const group=trace(peering,view);
      expect(peerNames.map(group.gbps)).toEqual(expected);
      expect(group.carried).toEqual(expected.reduce<number>((a,b)=>a+b,0));
      const one=trace(peering,view,1,true);
      expect(peerNames.filter(one.selected)).toHaveLength(group.carried?1:0);
      expect(one.carried).toBe(group.carried ? 0.1 : 0);
    }
  });
  it("keeps regional recovery separate from peering convergence",()=>{
    const pending=enterpriseState("Site 1 restored","Primary down",1);
    expect(peerTraffic(pending,"Request",10,false).carried).toBe(0);
    const recovered=enterpriseState("Site 1 restored","Primary down",3);
    const active=peerTraffic(recovered,"Request",1,false);
    expect(active.destination).toBe(2);
    expect(peerNames.map(active.gbps)).toEqual([.4,.3,0,0]);
    expect(active.carried).toBe(.7);
  });
  it("never sends traffic on a failed peer or treats DNS and ASR as client throughput",()=>{
    for(const p of peeringFaults) for(const r of regionalFaults) for(const view of journeys) {
      const state=enterpriseState(p,r,0);
      const demo=peerTraffic(state,view,10,false);
      for(const peer of peerNames) if(demo.selected(peer)) {
        expect(state.up[peer]).toBe(true);
        expect(Number(peer[0])).toBe(state.circuit);
      }
      if(view==="Private DNS"||view==="Replication") {
        expect(demo.carried).toBe(0);
        expect(peerNames.filter(demo.selected)).toHaveLength(view==="Private DNS"&&state.circuit?1:0);
      }
    }
  });
});
