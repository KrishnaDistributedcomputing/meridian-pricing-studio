import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AvdArchitecture } from "@/components/avd-architecture";
import { AvdCosting } from "@/components/avd-costing";
import { zoneCheck, zoneImpact } from "./architecture";
import { defaults, GUIDE, priceAvd } from "./model";

describe("AVD architecture and budget", () => {
  it("models losing the largest of three zones, rounded against the workload", () => {
    const pool = priceAvd(defaults, GUIDE).internal;
    expect(zoneCheck(pool)).toEqual({largestZone:4, surviving:6, remainingSeats:48, deficit:22, additional:4});
    const plan = priceAvd({...defaults,internal:{...defaults.internal,spare:5}}, GUIDE);
    expect(zoneCheck(plan.internal)).toMatchObject({remainingSeats:72, deficit:0, additional:0});
    expect(zoneCheck(plan.external).deficit).toBe(22);
  });
  it("finds the smallest fleet that can cover the modelled failure", () => {
    const base = priceAvd(defaults, GUIDE).external;
    for (let demand=1; demand<=1000; demand++) {
      const pool = {...base, hosts:demand, peak:demand, demand, density:1};
      const total = demand + zoneCheck(pool).additional;
      expect(zoneCheck({...pool,hosts:total}).deficit).toBe(0);
      expect(zoneCheck({...pool,hosts:total-1}).deficit).toBeGreaterThan(0);
    }
  });
  it("prices the incremental standby hosts and disks once at the selected term", () => {
    for (const plan of ["payg","baseline","savings","fleet"] as const) {
      const config = {...defaults,plan,extraSecurity:222};
      const estimate = priceAvd(config,GUIDE);
      const result = zoneImpact(config,GUIDE,"internal",estimate.internal);
      const hours = plan === "fleet" ? 730 : 220;
      const rate = plan === "fleet" ? GUIDE.reserved : GUIDE.payg;
      expect(result.increase).toBeCloseTo(4*(hours*rate+GUIDE.disk)*1.15,5);
      expect(result.spare).toBe(5);
    }
    const high = {...defaults,internal:{...defaults.internal,users:1000,peak:1000,density:1}};
    const pool = priceAvd(high,GUIDE).internal;
    expect(zoneImpact(high,GUIDE,"internal",pool).spare).toBe(500);
  });
  it("connects every control allowance to a real field and publishes the control guide", () => {
    const html = renderToStaticMarkup(createElement(AvdCosting,null,createElement(AvdArchitecture)));
    for (const area of ["network","security","audit","governance","recovery"]) {
      expect(html).toContain('href="#avd-allowance-'+area+'"');
      expect(html).toContain('id="avd-allowance-'+area+'"');
    }
    expect(html.match(/data-topology-part=/g)).toHaveLength(20);
    expect(html).toContain("WVDConnections");
    expect(html).toContain("22 seats short");
    expect(html).toContain("Governance and operating model");
  });
});
