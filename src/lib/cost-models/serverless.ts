// Values follow the same order as the validated serverless workload controls.
export const defaultApiProfile = { id: "growth", name: "Growth", values: [15, 10, 1, 3, 800, 25] };
export const apiProfiles = [
  { id: "starter", name: "Starter", values: [5, 1, 1, 1, 400, 10] },
  defaultApiProfile,
  { id: "high", name: "High traffic", values: [50, 50, 2, 10, 2000, 100] },
];

/** Share the same meter units between a template, an edited model and a restored quote.
 * The retail tiers apply free allowances after these gross quantities are calculated. */
export function apiUsage([logsGB, callsM, units, eventsPerCall, throughput, storageGB]: number[]) {
  return {
    logsGB, callsM, units, eventsPerCall, throughput, storageGB,
    gatewayBlocks: callsM * 100, // 10,000 calls per block
    executionBlocks: callsM * 100_000, // 10 invocations per block
    gbSeconds: callsM * 120_000, // 0.12 GB-s per invocation
    eventsM: callsM * eventsPerCall,
    throughputBlocks: throughput / 100,
  };
}
