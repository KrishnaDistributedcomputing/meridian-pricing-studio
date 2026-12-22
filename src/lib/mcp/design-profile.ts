import { networkPlans } from "@/lib/architecture/network";
import type { NetworkHop } from "@/lib/architecture/network/types";
import { publicDesign } from "@/lib/architecture/public-design";
import { runbook } from "@/lib/architecture/runbooks";
import type { Runbook } from "@/lib/architecture/runbooks/types";
import { costModels } from "@/lib/cost-models/catalog";
import { workloadReview } from "@/lib/cost-models/review";
import { InputError } from "./contract";

export type Profile = {
  title: string; owner: string; purpose: string; source: string; assumptions: string[];
  nodes: string[]; paths: NetworkHop[]; proposed: NetworkHop[]; transaction: string[];
  security: string; storage: string; ha: string; dr: string;
  logs: string[]; monitor: string[]; book: Runbook; alternative: string; lever: string;
};

// Network paths describe the initiator of a connection. The transaction is
// a separate logical sequence. Cost-tree parents must never supply arrows.
export function profile(id: string, components: Set<string>): Profile {
  if (id === "fabric") return fabric(components);
  const model = costModels.find(item => item.id === id);
  if (!model) throw new InputError("Select an architecture from the current library.");
  const { design, route } = publicDesign(model);
  const { paths, logs, monitor, update } = networkPlans[id];
  const proposed = [...(update?.paths ?? [])];
  const base = paths.slice(0, paths.length - proposed.length);
  if (id === "expressroute") {
    proposed.push(
      ["Alternate circuit", "Private peering", "Recovery gateway", "Secondary hub", "Validate secondary prefixes", "Verify independent routes through both circuits."],
      ["Recovery gateway", "HTTPS 443", "Recovery endpoint", "Recovery spoke", "Use private DNS and test the return path", "Disable the public path and confirm an authenticated private probe."],
      ["Recovery endpoint", "Private Link", "Recovery storage", "Recovery account", "Keep the replica read-only", "Reconcile checkpoints before promoting a separate writable copy."],
      [3, "Object replication", "Recovery storage", "Regional replication", "Verify versioning, account support and policy scope", "Measure replication lag and reconcile the object manifest."],
    );
  }
  if (id === "avd") {
    base.push(["Desktop client", "HTTPS 443", "Microsoft Entra ID", "Sign-in", "Authenticate and enforce Conditional Access", "Verify an unassigned user is denied."]);
    proposed.push(
      ["On-premises AD DS", "Directory synchronization", "Microsoft Entra ID", "Optional hybrid identity", "Scope sync to approved identities", "Review sync health and test sign-in on a pilot account."],
      [0, "DNS and Kerberos", "On-premises AD DS", "Hybrid join only", "Use private routing and redundant domain controllers", "Verify domain discovery and sign-in with one controller unavailable."],
    );
  }
  return {
    title: model.title, owner: design.owner, source: design.source, nodes: design.nodes.map(n => n[0]),
    purpose: model.purpose, assumptions: model.assumptions, book: runbook(id), ...workloadReview(id),
    transaction: [route.source, ...route.steps.map(s => design.nodes[s.node][0] + " · " + s.action)],
    paths: base, proposed, logs, monitor, lever: design.lever,
    alternative: update ? [update.change, update.validate, update.basis, update.reference[1]].join(" ") : design.waf,
  };
}

// The dedicated Fabric calculator is separate from the 55 reference designs.
// Single-pool CU use is not charged again for individual pipeline stages.
function fabric(ids: Set<string>): Profile {
  const paths: NetworkHop[] = [
    ["Data Factory", "Source connector", "Approved sources", "Source boundary", "Read only approved tables and paths", "Test the gateway and reject unrelated datasets."],
    ["Data Factory", "OneLake API", 1, "Workspace", "Write to a scoped landing area", "Reconcile source counts and rejected records."],
    ["Semantic model", "Direct Lake or approved fallback", 1, "Curated tables", "Apply workspace and model permissions independently", "Verify the effective viewer and fallback behavior."],
    [2, "HTTPS 443", "Semantic model", "Report audience", "Require Entra groups and row-level security", "Test separate viewer roles and denied exports."],
    ["Fabric workspace", "Capacity assignment", 0, "Capacity management", "Separate workspace and capacity administration", "Confirm the intended capacity and region."],
  ];
  if (ids.has("node-3")) paths.push([3, "OneLake API", 1, "Spark job", "Scope identity to input and output folders", "Check lineage and autoscale CU-hours."]);
  if (ids.has("node-4")) paths.push([4, "KQL query", "Eventhouse", "Caching policy", "Restrict access to authorized tables", "Check cache retention and data residency."]);
  return {
    title: "Microsoft Fabric analytics", owner: "Data platform", purpose: "Load governed data into OneLake and publish reports to approved audiences.",
    source: "https://learn.microsoft.com/en-us/fabric/enterprise/plan-capacity",
    assumptions: ["Count shared capacity once. Check viewer and publisher licensing, private gateways, source transfer and auxiliary storage separately."],
    nodes: ["Shared Fabric capacity", "OneLake storage", "Power BI access", "Spark autoscale", "KQL cache"],
    paths, proposed: [[1, "Paired replication", "Recovery copy", "Residency", "Confirm eligible regional pairing and effective workspace settings", "Record replication age and test supported recovery independently of backup."]],
    transaction: ["Approved source", "Ingest", "OneLake", "Semantic model", "Power BI audience"],
    security: "Use scoped connections. Separate publisher, viewer, operator and workspace administrator roles.",
    storage: "Track hot, cool and cold storage, cache and external shortcuts separately.",
    ha: "Rehearse a failed refresh during the business peak. Verify retries do not duplicate loads.",
    dr: "Confirm eligible item types and the paired region. Keep independent exports of definitions and data protection evidence.",
    logs: ["Pipeline and report activity", "Fabric monitoring hub and audit export", "Keep sensitive query arguments out of logs."],
    monitor: ["Throttled operations", "Any rejected critical refresh", "Notify the capacity owner and review CU demand by workload."],
    alternative: "Separate ingestion and reporting capacity if overlapping peaks breach the refresh window.",
    lever: "Compare scheduled and reserved CU costs after measuring representative concurrent workloads.",
    book: {
      security: [["Workspace", "Assign groups by environment.", "Verify a viewer cannot edit pipelines."], ["Report", "Restrict audience and model access.", "Verify two identities receive different authorized rows."]],
      audit: [["Workspace activity", "Retain grants, exports and refresh outcomes.", "Trace permission changes to the approved change."]],
      governance: [["Data steward", "Review source lineage and report classification.", "Before publication, record affected workspaces and readers."]],
      data: "Capture source watermarks and reconciliation totals outside the failed workspace. Confirm how to recover each item type.",
      availability: ["Refresh fails midway.", "Replay an isolated batch after interruption.", "Row counts reconcile, no duplicate keys appear and the report refreshes within its agreed window."],
      recovery: ["Capture definitions, access lists and the last clean checkpoint.", "Restore supported items and rebind connections in an isolated workspace.", "Reconcile counts, lineage and viewer permissions.", "Reconcile new loads before reassigning the production audience."],
      extra: "Budget for recovery capacity, independent backup, network access and trial refreshes.",
      scenario: {name:"Separate refresh peaks", index:0, value:1, rationale:"Measure the impact of staggering ingestion and reporting."},
    },
  };
}
