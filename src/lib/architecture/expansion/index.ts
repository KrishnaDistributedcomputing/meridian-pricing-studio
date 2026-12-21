import { expressroute } from "./expressroute";
import { networks } from "./networks";
import { apps } from "./apps";
import { data } from "./data";
import { platform } from "./platform";
import type { Workload } from "./types";

// Append after the original catalog so shared model identifiers and the
// membership of existing public pricing batches stay stable.
export const additionalWorkloads: Workload[] = [
  ...expressroute, ...networks, ...apps, ...data, ...platform,
];

export function byWorkload<T>(select: (item: Workload) => T): Record<string, T> {
  return Object.fromEntries(additionalWorkloads.map(item => [item.id, select(item)]));
}
