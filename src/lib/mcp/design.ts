import { randomUUID } from "node:crypto";
import { REGIONS } from "@/lib/azure/regions";
import { InputError, idOK, same, type Data, type Ref } from "./contract";
import { profile } from "./design-profile";

type Node = { componentId: string; name: string; boundary: string; required: boolean };
type Mapping = { componentId: string; lineIds: string[]; coverage: string };
type Step = {
  stepId: string; phase: string; task: string; ownerRole: string; dependsOn: string[];
  prerequisites: string[]; acceptance: string; rollback: string; approvalRequired: boolean;
  componentIds: string[]; lineIds: string[];
};
type Artifact = { result: Data; sections: Record<string, string> };
const ref = (kind: string): Ref => ({ kind, id: randomUUID(), version: 1 });
const bullets = (items: string[]) => items.map(item => "- " + item).join("\n");
// Customer text is a quoted value. It cannot supply Markdown, links or diagram syntax.
const value = (s: unknown) => String(s ?? "unknown").replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, " ")
  .replace(/[<>\x60\[\]\\*_~|!#]/g, c => "&#" + c.charCodeAt(0) + ";");
const lineItems = (e: Data): Data[] => Array.isArray(e.lines) ? e.lines : [];
const input = (e: Data, name: string) => e.inputs?.find((x: Data) => x.field === name)?.value;

function compose(a: Data, e: Data, recordId: string): Artifact {
  const id = a.architectureId;
  const pinned = e.architectureId ?? input(e, "architectureId");
  if ((pinned && pinned !== id) || (e.engine === "fabric" && id !== "fabric") || (e.engine === "avd" && id !== "avd")) {
    throw new InputError("The estimate belongs to a different architecture. Recalculate the intended design.");
  }
  const pricedRegion = input(e, "secondaryRegion");
  if (pricedRegion && a.secondaryRegion && pricedRegion !== a.secondaryRegion)
    throw new InputError("Recalculate the estimate before changing the priced recovery region.");
  const secondary = a.secondaryRegion ?? pricedRegion;
  if (secondary && (secondary === e.region || !REGIONS.some(r => r.id === secondary && r.id !== "global"))) {
    throw new InputError("Choose a distinct supported recovery region.");
  }
  const lines = lineItems(e).filter(l => l.status !== "redacted");
  if (new Set(lines.map(l => l.lineId)).size !== lines.length || lines.some(l => !idOK(l.lineId))) {
    throw new InputError("Supply distinct valid source line identifiers.");
  }
  const billedIds = new Set<string>(lines.map(l => l.componentId));
  const p = profile(id, billedIds);
  const components: Node[] = [];
  const costMapping: Mapping[] = [];
  const lineIds = new Set<string>();
  const add = (componentId: string, name: string, boundary: string, required: boolean, costs: Data[]) => {
    if (costs.length > 100 || components.length >= 500) throw new InputError("Split this estimate into smaller scenarios.");
    for (const l of costs) {
      if (!l.lineId || lineIds.has(l.lineId)) throw new InputError("Check cost line identifiers before designing.");
      lineIds.add(l.lineId);
    }
    const paid = costs.filter(l => ["priced","manual"].includes(l.status) && l.monthly != null);
    const included = costs.filter(l => ["included","allowance"].includes(l.status));
    let coverage = required ? "unpriced" : "excluded";
    if (costs.length && paid.length + included.length === costs.length) coverage = paid.length ? "priced" : "included";
    else if (paid.length || included.length) coverage = "partial";
    components.push({ componentId, name: name.slice(0,160), boundary, required });
    costMapping.push({ componentId, coverage, lineIds: costs.map(l => l.lineId) });
  };

  // Only the pricing engine assigns trusted component IDs. Never infer workbook
  // correspondence from a similar label, an amount or a row position.
  const native = a.estimateRef.kind === "estimate" && ["architecture","fabric","avd"].includes(e.engine);
  const gaps: string[] = [];
  p.nodes.forEach((name, i) => {
    const key = "node-" + i;
    if (id === "fabric" && i > 2 && !billedIds.has(key)) return;
    const boundary = p.paths.find(h => h[2] === i)?.[3] ?? p.paths.find(h => h[0] === i)?.[3] ?? p.owner;
    const costs = native ? lines.filter(l => l.componentId === key) : [];
    add(key, name, boundary, true, costs);
    if (id === "fabric" && i === 2 && !costs.length && e.engine === "fabric" && e.coverage === "complete" &&
        input(e,"publishers") <= (input(e,"coveredPublishers") ?? 0) &&
        (input(e,"capacityUnits") >= 64 || input(e,"viewers") <= (input(e,"coveredViewers") ?? 0))) {
      costMapping[costMapping.length-1].coverage = "included";
    }
  });
  const extras = new Map<string, Data[]>();
  for (const line of lines) {
    if (lineIds.has(line.lineId)) continue;
    const key = native && /^(carrier|control)-\d+$/.test(line.componentId) ? line.componentId : "extra-" + extras.size;
    if (!extras.has(key)) extras.set(key, []);
    extras.get(key)!.push(line);
  }
  for (const [key, rows] of extras) {
    const l = rows[0];
    const name = key.startsWith("carrier-") ? "Carrier " + key.slice(8) : [l.service,l.meter].filter(Boolean).join(" · ");
    add(key, name || "Unassigned cost", key.startsWith("extra-") ? "Awaiting assignment" : "Additional services", true, rows);
  }
  const actors = new Map<string,string>();
  const endpoint = (x: number | string, boundary: string) => {
    if (typeof x === "number") return "node-" + x;
    if (!actors.has(x)) {
      const key = "actor-" + actors.size;
      actors.set(x,key);
      add(key, x, boundary, false, []);
    }
    return actors.get(x)!;
  };
  const edges = [...p.paths, ...p.proposed].map(([src, protocol, dst, boundary, purpose, verify], index) => {
    const from = endpoint(src,boundary), to = endpoint(dst,boundary);
    const step = index + 1;
    const proposed = index >= p.paths.length;
    const reply = /\b(reply|response)\b/i.test(protocol + " " + boundary);
    const group = /replicat/i.test(protocol) ? "replication" : /failover|recovery|alternate/i.test(boundary) ? "failover"
      : /audit|monitor|diagnostic|telemetry/i.test(boundary) ? "telemetry"
      : /operator|control plane|management|administration|dns|bgp|directory/i.test([src,protocol,boundary].join(" ")) ? "control" : "data";
    return {
      id: "path-" + step, step, from, to, initiator: reply ? to : from, direction:reply ? "response" : "request", protocol,
      port: protocol.match(/\b\d{1,5}\b/)?.[0] ?? null, boundary, purpose, verify, proposed, group,
      dataClass: "Owner classification required", authentication: purpose,
      encryption: /https|tls|ssh|ipsec/i.test(protocol) ? "Verify " + protocol : "Confirm transport protection",
    };
  });
  const names = new Map(components.map(n => [n.componentId,n.name]));
  if (edges.some(edge => !names.has(edge.from) || !names.has(edge.to))) throw new InputError("A design path references a missing component.");
  const flows = edges.map(({step, from, to, protocol, purpose, proposed}) =>
    ({ step, from, to, protocol, purpose: (proposed ? "Proposed · " : "") + purpose }));
  if (secondary && !pricedRegion) gaps.push("The proposed recovery region " + secondary + " is a design target. Confirm eligibility and price the additional resources separately.");
  if (e.coverage !== "complete") gaps.push("Reconcile missing, unverified or restricted prices with the authorized source.");
  if (!native || Array.from(extras.keys()).some(k => k.startsWith("extra-"))) gaps.push("Map unassigned source lines to the selected architecture and confirm each allocation.");
  if (costMapping.some(m => ["unpriced","partial"].includes(m.coverage))) gaps.push("Resolve each unpriced or partially priced component before budget approval.");
  if (a.rtoMinutes == null || a.rpoMinutes == null) gaps.push("Agree the recovery time and recovery point objectives.");
  if (id === "expressroute") {
    if (!secondary) gaps.push("Identify an allowed recovery region and confirm subscription capacity.");
    const sites = lines.filter(l => /^carrier-/.test(l.componentId) && l.status === "manual").map(l => l.meter.trim().toLowerCase());
    if (sites.length > new Set(sites).size) gaps.push("Both carrier quotes specify the same peering location. Choose independent sites and confirm physical route diversity.");
    gaps.push("Price the secondary gateway, regional connections, endpoint, DNS, replica, recovery compute and rehearsal separately. Two circuits do not fund two regions.");
    if (Number(input(e, "circuits") ?? 1) < 2 || ![1,2].every(n => costMapping.some(m => m.componentId === "carrier-" + n && m.coverage === "priced"))) {
      gaps.push("Confirm two independent peering sites and both carrier quotes, including recurring and installation charges, currency, reference and expiry.");
    }
  }
  const { book } = p;
  const targets = { rtoMinutes:a.rtoMinutes ?? null, rpoMinutes:a.rpoMinutes ?? null, secondaryRegion:secondary ?? null };
  const controls = [
    "### DES-04 · Identity and security", p.security,
    bullets(book.security.map(([title,rule,test]) => title + " · " + rule + " " + test)),
    "### DES-05 · Data protection", p.storage, book.data,
    "### DES-07 · Monitoring and audit", p.logs.join(" · "), p.monitor.join(" · "),
    bullets(book.audit.map(item => item.join(" · "))),
    "### DES-08 · Governance", bullets(book.governance.map(item => item.join(" · "))),
  ].join("\n\n");
  const recovery = [
    "### DES-06 · Reliability and recovery",
    "Confirm targets in minutes. RTO " + (targets.rtoMinutes ?? "pending") + " · RPO " + (targets.rpoMinutes ?? "pending") +
      " · Recovery region " + (secondary ?? "unconfirmed") + ". Results require a measured rehearsal.",
    p.ha, ...book.availability, p.dr,
    ...book.recovery.map((s,i) => (i+1) + ". " + s), book.extra,
  ].join("\n\n");
  const connections = new Set(edges.flatMap(h => [h.from,h.to]));
  const diagram = edges.map(h => "    " + h.from + " -->|" + h.step + (h.proposed ? " proposed" : "") + "| " + h.to);
  const mermaid = ["flowchart TD", ...components.filter(c => connections.has(c.componentId)).map(c => "    " + c.componentId + '["' +
    c.name.replace(/[^a-zA-Z0-9 .()/-]/g, " ") + '"]'), ...diagram].join("\n");
  const trace = lines.map(l =>
    [l.lineId,l.service,l.sku,l.meter,l.region,l.quantity,l.unit,l.purchaseOption ?? "confirm term",
      l.status,"monthly " + (l.monthly ?? "unresolved"), "upfront " + (l.upfront ?? "unresolved"),
      l.source?.source, l.source?.sourceId, l.source?.asOf].map(value).join(" · "));
  const narrative = [
    "# " + p.title + " · Proposed design",
    "### DES-01 · Scope", "Reference scenario only. " + p.purpose,
    "Owner · " + p.owner + " · Region · " + value(e.region) + " · Price basis · " + value(e.basis),
    ...(a.requirements?.length ? ["Customer requirements", bullets(a.requirements.map(value))] : []),
    ...(e.inputs?.length ? ["Pinned sizing", bullets(e.inputs.map((x:Data) => value(x.field) + " · " + value(x.value)))] : []),
    "Reconcile examples and addresses with the selected environment. Quoted quantities take precedence over reference examples.",
    bullets((e.assumptions?.length ? e.assumptions : p.assumptions).map(value)),
    "### DES-02 · Logical transaction", p.transaction.join(" → "),
    "\x60\x60\x60mermaid\n" + mermaid + "\n\x60\x60\x60",
    "### DES-03 · Directed connections",
    "Arrows show traffic direction, including indicated return paths. Proposed paths need separate validation and cost review.",
    ...edges.map(h => h.step + ". " + (h.proposed ? "Proposed · " : "") + names.get(h.from) + " → " + names.get(h.to) +
      " · " + h.protocol + " · " + h.boundary + " · " + h.purpose + ". " + h.verify),
    controls, recovery, "### DES-09 · Component coverage and price evidence",
    "Currency · " + value(e.currency) + ". Excluded actors are logical endpoints outside the priced scope.",
    bullets(costMapping.map(c => c.componentId + " · " + value(names.get(c.componentId)) + " · " + c.coverage + " · " + c.lineIds.join(", "))),
    bullets(trace), bullets([...(e.warnings ?? []), ...(e.exclusions ?? [])].map(value)),
    "### DES-10 · Alternatives", p.alternative, p.lever, book.scenario.rationale,
    ...(gaps.length ? ["### Open items", bullets(gaps)] : []), "Microsoft reference · " + p.source,
  ].filter(Boolean).join("\n\n");
  const result = {status:"ready", designRef:ref("design"), recordId, estimateRef:a.estimateRef, architectureId:id, components, flows, costMapping, openQuestions:gaps};
  return {result, sections:{narrative, controls, recovery, topology:JSON.stringify({components, edges, costMapping, targets, transaction:p.transaction, mermaid})}};
}

function plan(a: Data, e: Data, d: Data, recordId: string): Artifact {
  const p = profile(d.architectureId, new Set<string>(d.components.map((n:Node) => n.componentId)));
  const {book} = p;
  const isER = d.architectureId === "expressroute";
  const {start,end} = a.changeWindow ?? {};
  if (a.changeWindow && !(Date.parse(start) < Date.parse(end))) throw new InputError("The change window must end after it starts.");
  const blockers = [...d.openQuestions];
  if (!a.changeWindow) blockers.push("Agree a change window and an escalation contact.");
  else if (Date.parse(end) <= Date.now()) blockers.push("The proposed change window has expired.");
  if (a.environment === "production") blockers.push("Obtain independent production change approval and verified quota, capacity and recovery evidence.");
  const steps: Step[] = [];
  const targets = d.topologyData?.targets;
  const recovery = targets ? " Target minutes · RTO " + (targets.rtoMinutes ?? "pending") + " · RPO " + (targets.rpoMinutes ?? "pending") + "." : "";
  const mapped: Mapping[] = d.costMapping.filter((c: Mapping) => c.coverage !== "excluded");
  const components = mapped.map(c => c.componentId);
  const ids = mapped.flatMap(c => c.lineIds);
  if (components.length > 100 || ids.length > 100) throw new InputError("Group the estimate into work packages of at most 100 components and 100 price lines.");
  function add(phase: string, ownerRole: string, task: string, acceptance: string, rollback: string, prerequisite: string) {
    const prev = steps.at(-1);
    steps.push({
      stepId: (isER ? "ER-" : "S-") + String(steps.length+1).padStart(2,"0"),
      phase, task, ownerRole, dependsOn: prev ? [prev.stepId] : [],
      prerequisites:[prerequisite], acceptance, rollback, approvalRequired:true,
      componentIds:components, lineIds:ids,
    });
  }
  add("Preflight", p.owner,
    "Confirm " + p.title + " in " + a.environment + ". Check regional service support, quota, source pricing, operator rights and a test window.",
    "The workload owner signs off the bill of materials, dependencies, approved target and spending ceiling.",
    "Hold deployment and retain the existing baseline.", "A named sponsor and an authorized target subscription.");
  add("Foundation", "Platform lead",
    "Prepare a separate scope with restricted deployment identities, approved policies, owner tags, budget alerts and diagnostic destinations. " + book.governance[0][1],
    book.governance[0][2] + " " + p.logs.join(" "),
    "Restore previous policies and assignments. Retain the audit trail.", "Versioned baseline for policy, access and diagnostic configuration.");
  add("Network", "Network lead",
    "Review the design path register. Validate non-overlapping address spaces, private DNS, route propagation, least-privilege egress and return paths. " + p.paths[0][4] + ".",
    p.paths[0][5] + " Record allowed and denied tests for every trust boundary.",
    "Restore approved route and DNS snapshots. Verify the original endpoint is reachable.", "Reviewed prefixes, firewall policy and DNS ownership.");
  add("Data and identity", "Security and data owners",
    p.security + " " + book.data, book.security.map(c => c[2]).join(" "),
    "Preserve the source. Revoke only the new grants and reconcile staged writes before retrying.", "Verified isolated restore and approved test identities.");
  add("Workload", "Application lead",
    "Stage a canary and trace the transaction through " + p.transaction[0] + ". " + p.monitor.join(" · ") +
      (isER ? " Verify the secondary private path and independent circuits before isolation." : ""),
    "Prove the expected transaction and denied control. " + book.audit[0][2],
    "Route canary users back to the last approved workload. Keep stateful recovery separate.", "Verified test data, health probes and incident contacts.");
  add("Resilience", isER ? "Network lead" : "Service owner",
    book.availability[1] + " " + book.recovery[0] + " Measure recovery time and age of recovered data." + recovery,
    book.availability[2] + " " + book.recovery[2],
    "Abort the exercise, reconcile test state and restore the original paths. " + book.recovery[3],
    "Isolated rehearsal, approved fault boundaries, independent copies and confirmed recovery capacity.");
  add("Cutover", "Change manager",
    "Hold until all blockers close. Transfer traffic incrementally in the authorized window. Keep the source until data reconciliation and rollback evidence are accepted.",
    "Prove sustained health and transaction integrity. Escalate any breach of the approved threshold for " + p.monitor[0] + ".",
    "Stop new writes before reversing a state transfer. " + book.recovery[3],
    "Separate change approval, business sign-off and a successful rehearsal. Saving this plan grants no execution rights.");
  add("Handover", "Operations and FinOps",
    "Transfer ownership of monitoring, recovery, audit and support. Reconcile temporary resources, recurring costs and provider charges. " + p.lever,
    "Remove temporary resources only after review. Obtain operations sign-off and an updated Calculator export.",
    "Retain incident coverage and reopen the change for outstanding work.", "Accepted health evidence and a named support rotation.");
  const result = {status:"ready", planRef:ref("plan"), recordId, designRef:a.designRef, estimateRef:a.estimateRef, executionEnabled:false, steps, blockers};
  const rollback = steps.map(s => "- " + s.stepId + " · " + s.rollback).join("\n");
  const handover = [steps[7].task, steps[7].acceptance, bullets(book.governance.map(item => item.join(" · ")))].join("\n\n");
  const runbook = [
    "# " + p.title + " · " + a.environment + " deployment plan",
    "Planning only. No steps have run. Each step owner collects the evidence and obtains approval before proceeding.",
    "Change window · " + (start ? start + " to " + end : "unconfirmed") + ". Estimate duration in an isolated rehearsal before booking cutover.",
    "Price basis · " + value(e.currency) + ". Confirm additional charges. " + book.extra,
    ...(a.constraints?.length ? ["Constraints", bullets(a.constraints.map(value))] : []),
    ...(blockers.length ? ["Open items", bullets(blockers)] : []),
    ...steps.map(s => ["## " + s.stepId + " · " + s.phase + " · " + s.ownerRole,
      "Prerequisite · " + s.prerequisites.join(" "), s.task, "Accept only with evidence · " + s.acceptance, "Rollback · " + s.rollback].join("\n\n")),
    "## Recovery rehearsal", ...book.recovery,
    "## Handover", handover,
  ].filter(Boolean).join("\n\n");
  return {result, sections:{runbook, rollback, handover, dependencies:JSON.stringify({environment:a.environment,changeWindow:a.changeWindow,steps})}};
}

// Validate the order actually presented to the reviewer. A dependency on
// a later step is unsafe even when a different topological ordering exists.
function checkReadiness(a: Data, e: Data, d: Data, plan: Data): Artifact {
  const checks: Data[] = [];
  const evidenceRefs = [a.estimateRef,a.designRef,a.planRef];
  function check(checkId:string, status:string, finding:string, remediation:string|null = null) {
    checks.push({checkId,status,finding,evidenceRefs,remediation});
  }
  const expected = new Set<string>(lineItems(e).map(l => l.lineId));
  const allocated = new Set<string>();
  const nodes = new Set<string>(d.components.map((n:Node) => n.componentId));
  const used = new Set<string>();
  let costs = e.coverage === "complete" && expected.size > 0;
  for (const c of d.costMapping as Mapping[]) {
    if (!nodes.has(c.componentId) || used.has(c.componentId) || ["partial","unpriced"].includes(c.coverage)) costs=false;
    used.add(c.componentId);
    for (const id of c.lineIds) {
      if (!expected.has(id) || allocated.has(id)) costs=false;
      allocated.add(id);
    }
  }
  if (costs && allocated.size === expected.size && used.size === nodes.size) check("cost","pass","Every source line is assigned once. Confirm agreement and rate validity before approval.");
  else check("cost","blocked","Incomplete pricing or allocation evidence.","Resolve gaps and reconcile each component to the authorized bill.");
  const validPaths = d.flows.length && d.flows.every((f:Data,i:number) => f.step === i+1 && nodes.has(f.from) && nodes.has(f.to));
  if (validPaths) check("paths","pass","Each numbered path has known endpoints. Connectivity still requires testing.");
  else check("paths","blocked","A path or its sequence is incomplete.","Regenerate the topology and verify direction.");
  const seen = new Set<string>();
  const ordered = plan.steps.length && plan.executionEnabled === false && (plan.steps as Step[]).every(s => {
    if (!s.stepId || seen.has(s.stepId) || !s.dependsOn.every(dep => seen.has(dep)) || !s.prerequisites.length ||
        !s.componentIds.every(id => nodes.has(id)) || !s.lineIds.every(id => expected.has(id)) ||
        ![s.ownerRole,s.acceptance,s.rollback,s.task,...s.prerequisites].every(v => v?.trim())) return false;
    seen.add(s.stepId);
    return true;
  });
  if (ordered) check("sequence","pass","Step order, references, responsibility, verification and rollback are present.");
  else check("sequence","blocked","Invalid dependency, missing work instructions or inconsistent references.","Regenerate and order all dependent steps after their prerequisites.");
  if (plan.blockers.length || d.openQuestions.length) check("decisions","blocked","Outstanding design decisions or approval requirements.","Resolve the plan blockers and design questions in new revisions.");
  check("capacity","unknown","Subscription quota, service availability and spare capacity were not measured.","Obtain dated regional evidence.");
  check("recovery","unknown","Recovery objectives require a measured rehearsal.","Capture data age, elapsed recovery time and successful failback.");
  check("controls","unknown","The proposed controls have no attached deployment evidence.","Test denied access, protection and log delivery before cutover.");
  const status = checks.some(c => c.status === "blocked") ? "blocked" : "needs_evidence";
  const result = {status,checkedAt:new Date().toISOString(),checks,policyVersion:"planning-v1",readinessRef:ref("readiness")};
  return {result, sections:{summary:status + " · Planning only. No deployment authorization.",findings:JSON.stringify(checks)}};
}

export function designTool(name:string, args:Data, estimate:Data, design:Data|undefined, deployment:Data|undefined, recordId:string): Artifact {
  if (!estimate || (estimate.estimateRef && !same(estimate.estimateRef,args.estimateRef)) ||
      (estimate.workbookRef && !same(estimate.workbookRef,args.estimateRef))) throw new InputError("Use the selected estimate revision.");
  if (name === "design_compose") return compose(args,estimate,recordId);
  if (!design || !same(design.designRef,args.designRef) || !same(design.estimateRef,args.estimateRef) || design.recordId !== recordId)
    throw new InputError("Select a design based on this exact estimate and destination.");
  if (name === "plan_compose") return plan(args,estimate,design,recordId);
  if (name !== "readiness_check" || !deployment || !same(deployment.planRef,args.planRef) ||
      !same(deployment.estimateRef,args.estimateRef) || !same(deployment.designRef,args.designRef) || deployment.recordId !== recordId)
    throw new InputError("Select a matching plan, design and estimate revision.");
  return checkReadiness(args,estimate,design,deployment);
}
