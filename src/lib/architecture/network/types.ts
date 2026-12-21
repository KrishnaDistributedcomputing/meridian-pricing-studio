import type { ReferenceUpdate } from "../reference/types";

// A number references a billed component in publicDesign.nodes. Text denotes
// an actor or logical endpoint and never creates an additional billable item.
export type NetworkHop = [
  from: string | number,
  protocol: string,
  to: string | number,
  boundary: string,
  rule: string,
  verify: string,
];
export type NetworkPlan = {
  update?: ReferenceUpdate;
  paths: NetworkHop[];
  logs: [events: string, collection: string, handling: string];
  monitor: [signal: string, trigger: string, response: string];
};
