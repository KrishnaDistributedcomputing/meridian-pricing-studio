import { billableDiskOperations } from "../disks";
import { decodeSku } from "../vm/decode";
import type { BomComponent, BomLine } from "./types";

/** One HA instance can be billed as a pair, or as a dedicated HA meter. */
export function quantityMultiplier(line: BomLine): 1 | 2 {
  if (line.kind !== "redis" || !line.draft.ha) return 1;
  if (line.draft.unitsPerInstance != null) return line.draft.unitsPerInstance === 2 ? 2 : 1;
  // Legacy quotes saved the requested count and the resulting billable count.
  return line.quantity === 2 * Number(line.draft.quantity ?? 1) ? 2 : 1;
}

/** Share the same logical count across the editor, refresh and clone paths. */
export function logicalQuantity(line: BomLine): number {
  if (line.kind === "aks") return Number(line.components.find(part => part.followParent)?.quantity ?? line.draft.nodes ?? 1);
  if (line.kind === "disk") return Number(line.components[0]?.quantity ?? line.draft.count ?? line.draft.quantity ?? 1);
  if (line.kind === "bandwidth") return Number(line.components[0]?.prices.standard.usage ?? line.draft.gb ?? line.draft.usage ?? 0);
  if (line.kind === "cassandra") {
    // The parent represents a single cluster. Older editor versions wrote
    // deliberate quantity changes onto that parent rather than the draft.
    if (line.quantity !== 1) return line.quantity;
    return Number(line.draft.quantity ?? line.components[0]?.quantity ?? 1);
  }
  return line.quantity / quantityMultiplier(line);
}

function withCount(part: BomComponent, quantity: number) {
  const count = quantity.toLocaleString("en-US") + " × ";
  return { ...part, quantity, label: part.label.replace(/^[\d,]+ × /, count), spec: part.spec.replace(/^[\d,]+ × /, count) };
}

/** AKS runtime affects node compute and Automatic vCPUs. Data disks remain provisioned. */
export function withRuntimeHours(line: BomLine, hoursPerMonth: number): BomLine {
  if (line.kind !== "aks" && line.kind !== "cassandra") return { ...line, hoursPerMonth };
  const components = line.components.map((part, index) =>
    (line.kind === "aks" ? part.followParent || part.label === "AKS Automatic vCPUs" : index === 0)
      ? { ...part, hoursPerMonth } : part);
  return { ...line, components, hoursPerMonth };
}

/** Apply edits to the logical count and its dependent billable quantities. */
export function withLogicalQuantity(line: BomLine, quantity: number): BomLine {
  const draft = { ...line.draft, quantity };
  if (line.kind === "disk") {
    const { size, redundancy, operations } = line.draft;
    const components = line.components.map((part, index) => {
      if (index === 0) return withCount(part, quantity);
      if (part.label !== "Disk operations" || !size || !operations) return part;
      const charged = billableDiskOperations(String(size), String(redundancy), Number(operations), quantity);
      return { ...part, spec: part.spec.replace(/^[\d,]+/, charged.toLocaleString("en-US")),
        prices: { ...part.prices, standard: { ...part.prices.standard, usage: charged / 10_000 } } };
    });
    return { ...line, quantity: 1, components, draft: { ...draft, count: quantity }, spec: components.map(part => part.spec).join("; ") };
  }
  if (line.kind === "aks") {
    const osDisk = line.draft.osDisk as { count?: number } | undefined;
    const components = line.components.map(part => {
      if (part.label === "AKS Automatic vCPUs") {
        const vcpus = quantity * (decodeSku(line.sku ?? "")?.vcpus ?? 1);
        return { ...part, quantity: vcpus, spec: part.spec.replace(/ × [\d,]+$/, " × " + vcpus) };
      }
      return part.followParent || (part.serviceName === "Storage" && osDisk?.count == null) ? withCount(part, quantity) : part;
    });
    return { ...line, quantity: 1, components, draft: { ...line.draft, nodes: quantity },
      spec: line.spec.replace(/[\d,]+ × /, quantity.toLocaleString("en-US") + " × ") };
  }
  if (line.kind === "bandwidth") {
    const components = line.components.map(part => ({
      ...part, spec: part.spec.replace(/[\d,.]+ GB outbound/, quantity + " GB outbound"),
      prices: { ...part.prices, standard: { ...part.prices.standard, usage: quantity } },
    }));
    return { ...line, components, quantity: 1, draft: { ...line.draft, gb: quantity }, spec: components[0]?.spec ?? line.spec };
  }
  if (line.kind === "redis") {
    const unitsPerInstance = quantityMultiplier(line);
    return { ...line, draft: { ...draft, unitsPerInstance }, quantity: quantity * unitsPerInstance };
  }
  if (line.kind !== "cassandra") return { ...line, quantity, draft };
  const diskCount = quantity * Number(line.draft.disksPerNode ?? 2);
  const components = line.components.map((part, index) => {
    if (index === 0) return { ...part, quantity };
    const label = part.label.replace(/^[\d,]+ × /, diskCount + " × ");
    const spec = part.spec.replace(/on each of [\d,]+ nodes/, "on each of " + quantity + " nodes")
      .replace(/^[\d,]+ × /, diskCount.toLocaleString("en-US") + " × ");
    return { ...part, label, spec, quantity: diskCount };
  });
  return { ...line, quantity: 1, draft, components, spec: line.spec.replace(/^[\d,]+ × /, quantity + " × ") };
}
