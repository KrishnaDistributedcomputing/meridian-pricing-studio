import type { WorkDraft } from "@/lib/azure/resolve";
import { controlInputs } from "./controls";

// Supplement only the server's published meter selections. Never accept
// an Azure filter, SKU, raw role, custom unit rate or free tier from a client.
export function addControls(region: string, amounts: number[], drafts: WorkDraft[], labels: string[]) {
  const [links, vault, logs, storage] = amounts;
  function append(index: number, draft: WorkDraft) {
    const role = controlInputs[index].role;
    drafts.push({ region, group: "Protection and recovery", role, ...draft });
    labels.push(role);
  }
  const meter = { kind: "meter", quantity: 1, usage: 1, hoursPerMonth: 730 };
  if (links) append(0, { ...meter, region:"Global", lockRegion:true, serviceName:"Virtual Network", serviceFamily:"Networking",
    productName:"Virtual Network Private Link", meterName:"Standard Private Endpoint", skuEquals:"Standard", quantity:links });
  if (vault) append(1, { ...meter, serviceName:"Key Vault", serviceFamily:"Security", productName:"Key Vault", meterName:"Operations", skuEquals:"Standard", usage:vault });
  if (logs) {
    const existing = drafts.findIndex(d => d.serviceName === "Log Analytics" && d.meterName === "Analytics Logs Data Ingestion");
    if (existing === -1) append(2, { ...meter, serviceName:"Log Analytics", serviceFamily:"Management and Governance", meterName:"Analytics Logs Data Ingestion", usage:logs });
    else {
      const total = Number(drafts[existing].usage) + logs;
      drafts[existing] = { ...drafts[existing], usage:total };
      labels[existing] = "Log Analytics ingestion (" + total + " GB including " + logs + " GB extra audit logs)";
    }
  }
  if (storage) append(3, { kind:"storage", access:"Cool", redundancy:"GRS", gb:storage });
}
