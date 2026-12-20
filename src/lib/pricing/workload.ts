import type { BomLine } from "./types";

/** One HA instance can be billed as a pair, or as a dedicated HA meter. */
export function quantityMultiplier(line: BomLine): 1 | 2 {
  if (line.kind !== "redis" || !line.draft.ha) return 1;
  if (line.draft.unitsPerInstance != null) return line.draft.unitsPerInstance === 2 ? 2 : 1;
  // Legacy quotes saved the requested count and the resulting billable count.
  return line.quantity === 2 * Number(line.draft.quantity ?? 1) ? 2 : 1;
}

/** Share the same logical count across the editor, refresh and clone paths. */
export function logicalQuantity(line: BomLine): number {
  if (line.kind === "cassandra") {
    // The parent represents a single cluster. Older editor versions wrote
    // deliberate quantity changes onto that parent rather than the draft.
    if (line.quantity !== 1) return line.quantity;
    return Number(line.draft.quantity ?? line.components[0]?.quantity ?? 1);
  }
  return line.quantity / quantityMultiplier(line);
}

/** Apply edits to the logical count and its dependent billable quantities. */
export function withLogicalQuantity(line: BomLine, quantity: number): BomLine {
  const draft = { ...line.draft, quantity };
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
