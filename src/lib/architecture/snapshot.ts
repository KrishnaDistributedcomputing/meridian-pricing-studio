/** Date of the reference bill, used only when a current retail quote is unavailable. */
export function snapshotDay(id: string) {
  return ["serverless-api", "branch-firewall", "landing-zone"].includes(id) ? "2026-12-21" : "2026-12-20";
}
