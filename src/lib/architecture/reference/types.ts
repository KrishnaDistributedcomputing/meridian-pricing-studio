import type { NetworkHop } from "../network/types";

export type ReferenceUpdate = {
  /** Concise name of the workload-specific design pattern. */
  title: string;
  /** Concrete architectural change, including the workload problem it solves. */
  change: string;
  reference: [title: string, url: string];
  /** Additional directed connections to complete the baseline diagram. */
  paths: [NetworkHop, NetworkHop, ...NetworkHop[]];
  /** Measurable fault or access test for this pattern. */
  validate: string;
  /** Illustrative incremental controls in addition to the priced base, never duplicates. */
  controls: [privateEndpoints: number, vaultOperations10k: number, extraAuditGB: number, coolGrsGB: number];
  /** Explain each non-zero quantity. State material costs outside the comparison. */
  basis: string;
};
