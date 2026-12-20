const LABELS: Record<string, string> = {
  created: "Estimate created",
  imported: "Imported from Excel",
  tagged: "Tags changed",
  pricing_refreshed: "Azure pricing refreshed",
  version_added: "New version uploaded",
  version_conflict: "Version conflict",
  url_set: "Costing URL updated",
  url_cleared: "Costing URL cleared",
  file_downloaded: "File downloaded",
  scenario_copied: "Copied as scenario",
  restored: "Restored",
  transferred: "Ownership transferred",
  deleted: "Deleted",
  archived: "Archived",
  shared: "Access shared",
  share_updated: "Access updated",
  share_revoked: "Access revoked",
};

export function auditActionLabel(event: string): string {
  return LABELS[event] ?? event.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function auditOutcomeTone(outcome: string): "success" | "conflict" | "neutral" {
  if (outcome === "success") return "success";
  if (outcome === "conflict") return "conflict";
  return "neutral";
}
