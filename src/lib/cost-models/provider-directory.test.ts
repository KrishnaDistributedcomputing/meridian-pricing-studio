import { describe, expect, it } from "vitest";
import { directoryOptions, locationsByName, providerCount, providerName, quoteZoneConflict } from "./provider-directory";

const empty={provider:"",location:""};
describe("ExpressRoute handoffs",()=>{
  it("exposes only named commercial sites with known zones",()=>{
    expect(locationsByName.size).toBeGreaterThan(100);
    expect(providerCount).toBeGreaterThan(200);
    for (const site of locationsByName.values()) {
      expect([1,2,3,4]).toContain(site.zone);
      expect(site.location.trim()).toBeTruthy();
      expect([...site.providers,...site.via??[]].every(n=>n.trim().length>0)).toBe(true);
    }
  });
  it("filters in either direction, retaining the exchange channel",()=>{
    const toronto=directoryOptions({...empty,location:"Toronto"},"");
    expect(toronto.carriers.some(p=>p.key==="Bell Canada")).toBe(true);
    expect(toronto.exchanges.some(p=>p.key==="via:Rogers")).toBe(true);
    const rogers=directoryOptions({...empty,provider:"via:Rogers"},"");
    expect(rogers.sites.map(s=>s.location)).toEqual(expect.arrayContaining(["Montreal","Toronto"]));
    expect(rogers.sites.some(s=>s.location==="Abu Dhabi")).toBe(false);
    expect(providerName("via:Rogers")).toBe("Rogers (via exchange)");
    expect(directoryOptions(empty,"  montRéAL ").exchanges.some(p=>p.name==="Rogers")).toBe(true);
    expect(directoryOptions(empty,"no-such-name-123").matched).toBe(false);
  });
  it("keeps a selection visible when filtering and rejects mismatched billing zones",()=>{
    const first={provider:"via:Rogers",location:"Toronto"};
    const filtered=directoryOptions(first,"missing name");
    expect(filtered.exchanges.map(p=>p.key)).toContain("via:Rogers");
    expect(filtered.sites.map(s=>s.location)).toContain("Toronto");
    expect(quoteZoneConflict([empty,first],1)).toBe(false);
    expect(quoteZoneConflict([first],2)).toBe(true);
    expect(quoteZoneConflict([{provider:"via:Rogers",location:""}],2)).toBe(true);
    expect(quoteZoneConflict([first,{provider:"Etisalat UAE",location:"Abu Dhabi"}],1)).toBe(true);
  });
});
