import { additionalWorkloads } from "./expansion";

const current = new Set(additionalWorkloads.map(item => item.id));

/** Date of the reference bill, used only when a current retail quote is unavailable. */
export function snapshotDay(id: string) {
  return current.has(id) || ["serverless-api", "branch-firewall", "landing-zone"].includes(id) ? "2026-12-21" : "2026-12-20";
}
