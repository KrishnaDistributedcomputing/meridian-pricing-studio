import locations from "./expressroute-locations.json";

export const directoryUrl = "https://learn.microsoft.com/en-us/azure/expressroute/expressroute-locations-providers#partners";
export type Selection = { provider:string; location:string };
const collate = new Intl.Collator("en", { numeric:true });
const routes = locations.flatMap(site => [
  ...site.providers.map(name=>({ name, key:name, site, exchange:false })),
  ...(site.via??[]).map(name=>({ name, key:"via:"+name, site, exchange:true })),
]);
const providers = Array.from(new Map(routes.map(r=>[r.key,r])).values()).sort((a,b)=>collate.compare(a.name,b.name));
export const providerCount = new Set(providers.map(p=>p.name)).size;
export const locationsByName = new Map(locations.map(l=>[l.location,l]));
const searchKey = (word:string) => word.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();

// The handoff location, not the gateway's region, sets the circuit billing zone.
// Retain the exchange channel when a company appears under both arrangements.
export function directoryOptions({provider,location}:Selection, query:string) {
  const term=searchKey(query);
  const matches=routes.filter(r=>!term || searchKey(r.name).includes(term) || searchKey(r.site.location).includes(term));
  const names=new Set(matches.filter(r=>!location || r.site.location===location).map(r=>r.key));
  const sites=new Set(matches.filter(r=>!provider || r.key===provider).map(r=>r.site.location));
  const choices=providers.filter(p=>p.key===provider||names.has(p.key));
  return {
    carriers:choices.filter(p=>!p.exchange),
    exchanges:choices.filter(p=>p.exchange),
    sites:locations.filter(l=>l.location===location || sites.has(l.location) || (!provider && searchKey(l.location).includes(term))),
    matched:matches.some(r=>(!location||r.site.location===location) && (!provider||r.key===provider)),
  };
}

export function providerName(provider:string) {
  return provider.startsWith("via:") ? provider.slice(4)+" (via exchange)" : provider || "Unspecified";
}

export function quoteZoneConflict(sites:Selection[], zone:number) {
  return sites.some(row => row.location
    ? locationsByName.get(row.location)?.zone !== zone
    : !!row.provider && !routes.some(r=>r.key===row.provider && r.site.zone===zone));
}
