import type { EstimateDocument } from "./types";
import type { WorkDraft } from "../azure/resolve";

type Option = {
  key:string; name:string; why:string; unit:string; initial:number;
  build:(amount:number)=>WorkDraft;
};

// Proposals are never persisted or costed until explicitly added. Inspect
// nested VM and AKS charges too, so a bundled disk isn't suggested twice.
export function diagramOptions(doc:EstimateDocument):Option[] {
  if (!doc.items.length) return [];
  const inventory = doc.items.flatMap(line=>[
    [line.kind,line.serviceName,line.role,line.sku,line.spec,line.draft?.meterName,line.draft?.productName].join(" "),
    ...line.components.map(item=>[item.serviceName,item.label,item.spec].join(" ")),
  ]).join("\n");
  const region = doc.defaultRegion;
  const result:Option[] = [];
  if (/virtual machines|\bvm\b/i.test(inventory) && !/\bdisk\b|managed disks|premium ssd|standard ssd/i.test(inventory)) {
    result.push({key:"disk", name:"Managed disks", why:"Premium SSD P10 with local redundancy for VM storage. Check the number of disks across all hosts.", unit:"P10 disks", initial:1,
      build:count=>({kind:"disk",role:"VM storage · P10",group:"Storage",region,series:"premium",size:"P10",redundancy:"LRS",count,operations:0})});
  }
  if (!/log analytics|analytics logs data ingestion|monitor logs/i.test(inventory)) {
    result.push({key:"logs",name:"Log Analytics",why:"Collect application and platform logs. Enter monthly ingestion before allowances.",unit:"GB per month",initial:50,
      build:usage=>({kind:"meter",serviceName:"Log Analytics",meterName:"Analytics Logs Data Ingestion",serviceFamily:"Management and Governance",role:"Log Analytics ingestion",group:"Operations",region,usage,quantity:1,hoursPerMonth:730})});
  }
  if (!/key vault|keyvault/i.test(inventory)) {
    result.push({key:"vault",name:"Key Vault",why:"Store application secrets. Estimate Standard operations in billing units of 10,000 requests.",unit:"10K operations per month",initial:10,
      build:usage=>({kind:"meter",serviceName:"Key Vault",productIncludes:"Key Vault",skuEquals:"Standard",meterName:"Operations",serviceFamily:"Security",role:"Key Vault operations",group:"Security",region,usage,quantity:1,hoursPerMonth:730})});
  }
  if (/storage|sql database|cosmos db|app service|key vault|openai|postgresql/i.test(inventory) && !/private endpoint|private link/i.test(inventory)) {
    result.push({key:"endpoint", name:"Private endpoints",why:"Private access to supported services. Global endpoint hours only. Review data processing and DNS separately.",unit:"Endpoints at 730 h/month",initial:1,
      build:quantity=>({kind:"meter",role:"Private endpoints",group:"Network",region:"Global",serviceName:"Virtual Network",serviceFamily:"Networking",productName:"Virtual Network Private Link",skuEquals:"Standard",meterName:"Standard Private Endpoint",usage:1,quantity,hoursPerMonth:730})});
  }
  if (!/\bbandwidth\b|internet egress|outbound data transfer/i.test(inventory)) {
    result.push({key:"egress",name:"Internet egress",why:"Data sent to clients outside Azure. Review any shared free allowance.",unit:"GB per month",initial:500,
      build:gb=>({kind:"bandwidth",role:"Internet egress",group:"Network",region,mode:"internet",gb,destination:""})});
  }
  return result;
}
