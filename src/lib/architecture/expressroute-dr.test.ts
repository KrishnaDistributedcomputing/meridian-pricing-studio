import { describe, expect, it } from "vitest";
import { enterpriseState, peeringFaults, recoverySteps, regionalFaults } from "./expressroute-dr";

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
