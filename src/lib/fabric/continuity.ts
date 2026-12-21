import { calculateFabric, type FabricInput, type FabricRates } from "./engine";

/** Compare only the OneLake BCDR toggle against the same regional rate card.
 * No additional capacity, replicated cache or second copy of a subscription. */
export function compareOneLake(input: FabricInput, rates: FabricRates) {
  const primary = calculateFabric({ ...input, bcdr: false }, rates);
  const paired = calculateFabric({ ...input, bcdr: true }, rates);
  const tiers = (["hot","cool","cold"] as const).flatMap(tier => {
    const base = rates[tier];
    const geo = rates[`${tier}Dr`];
    const gb = input[tier];
    return gb && base !== null && geo !== null ? [{ tier, gb, base, geo, difference: gb * (geo - base) }] : [];
  });
  return {
    primary: primary.monthly, paired: paired.monthly, tiers, unpricedSeats: primary.unpricedSeats,
    gb: input.hot + input.cool + input.cold,
    difference: paired.dr,
  };
}

export const pilotGoals = { gap: 60, restore: 480 } as const;
export function drillResult(gap: string, restore: string) {
  if (!gap.trim() || !restore.trim()) return undefined;
  const minutes = [Number(gap), Number(restore)];
  if (!minutes.every(n => Number.isSafeInteger(n) && n >= 0)) return undefined;
  return { gap: minutes[0] - pilotGoals.gap, restore: minutes[1] - pilotGoals.restore };
}

export const fabricQueries = [
  {
    label: "Failed jobs",
    use: "Find a failed run, then inspect its batch ID and source manifest before replay. A retry may have a separate job ID.",
    query: `ItemJobEventLogs
| where Timestamp >= ago(24h) and JobStatus == "Failed"
| project Timestamp, WorkspaceName, ItemName, JobType, JobInstanceId
| order by Timestamp desc`,
  },
  {
    label: "Slow jobs",
    use: "Look for completed jobs that exceeded the 15-minute ingestion interval. Compare overlapping runs with capacity pressure and the report’s actual refresh time.",
    query: `ItemJobEventLogs
| where Timestamp >= ago(24h) and JobStatus == "Completed"
| where DurationMs > 900000
| project Timestamp, WorkspaceName, ItemName, JobInstanceId, DurationMs
| order by DurationMs desc`,
  },
  {
    label: "Job identities",
    use: "Compare job identities with the approved automation list. Investigate unexpected interactive users or service principals with the workspace owner.",
    query: `ItemJobEventLogs
| where Timestamp >= ago(7d)
| summarize Jobs = dcount(JobInstanceId), LastSeen = max(Timestamp)
    by WorkspaceId, ItemId, ExecutingPrincipalType, ExecutingPrincipalId
| order by LastSeen desc`,
  },
] as const;
