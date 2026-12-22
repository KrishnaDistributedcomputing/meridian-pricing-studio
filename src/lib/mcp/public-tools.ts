import { REGIONS } from "@/lib/azure/regions";
import { CURRENCIES } from "@/lib/pricing/types";
import { checked, InputError, isObject, matches, tools, type Data } from "./contract";
import { priceTool } from "./pricing";
import { designTool } from "./design";

// A separate, stateless catalog. Never route public requests through the
// workspace dispatcher, bind a principal or accept an existing record ID.
const input = (name: string): Data => tools.find(t => t.name === name)!.inputSchema;
const branches: Data[] = input("estimate_calculate").oneOf;
const engines = branches.map(b => b.properties.engine.const as string);
const architecture = branches.find(b => b.properties.engine.const === "architecture")!;
const settings = architecture.properties;
const design = input("design_compose").properties;
const region = { ...settings.region, description: "Azure region code, e.g. canadacentral or eastus." };
const currency = { type: "string", enum: CURRENCIES };
const architectureId = { type: "string", pattern: "^[a-z0-9-]+$", maxLength: 64,
  description: "Use an ID from architecture_search, e.g. expressroute, avd or serverless-api." };
const controls = settings.additionalControls;
const template = { architectureId, region, currency, catalogVersion: settings.catalogVersion,
  quantities: { type: "object", description: "Override named quantities from architecture_get. Other template fields use the reported defaults." },
  additionalControls: controls, secondaryRegion: { ...region, description: "Separate recovery region. On a single-region design it is an unpriced target in plan_workload only." } };
const lookup = input("rates_lookup").properties;
const limit = { type: "integer", minimum: 1, maximum: 20, default: 10 };
const cursor = { type: "string", pattern: "^[0-9]{1,6}$" };
const maxLines = 5;

function tool(name: string, title: string, description: string, properties: Data, required: string[], remote = false) {
  return { name, title, description, inputSchema: { type: "object", properties, required, additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: remote } };
}

export const publicTools: Data[] = [
  tool("architecture_search", "Find an Azure workload",
    "Search public reference architectures by keywords. Repeat the filters with nextCursor to page. Confirm live rates before quoting.",
    { query: input("architecture_search").properties.query, region, cursor, limit }, []),
  tool("architecture_get", "Inspect a reference architecture",
    "Read components, numbered paths, placement, assumptions and adjustable fields with defaults, ranges and steps.",
    { architectureId, catalogVersion: settings.catalogVersion }, ["architectureId"]),
  tool("engine_inputs", "Get calculator fields",
    "Get the quantities schema for a standalone engine, available currencies and region codes. Use architecture_get for a reference architecture.",
    { engine: { type: "string", enum: engines.filter(e => e !== "architecture") } }, ["engine"]),
  tool("rates_lookup", "Look up Azure list prices",
    "Check an exact Azure service and SKU. Inspect unit, meter, purchase option and lookup status before using a rate.",
    { region, currency, service: lookup.service, sku: lookup.sku, meter: lookup.meter, purchaseOption: lookup.purchaseOption, cursor, limit },
    ["region", "currency", "service", "sku"], true),
  tool("estimate_calculate", "Calculate Azure planning costs",
    "For architecture, specify architectureId and optional sizing overrides. Other engines require quantities from engine_inputs. Up to five service lines. Check coverage and exclusions. No saved quotes or private data.",
    { ...template, engine: { type: "string", enum: engines },
      quantities: { type: "object", description: "Template overrides or a complete standalone engine input object from engine_inputs." } },
    ["engine", "region", "currency"], true),
  tool("plan_workload", "Price, design and plan an Azure workload",
    "Produce a single planning estimate, written architecture, numbered network paths, cost links, ordered steps, rollback and readiness checks. Review unpriced components. Never deploys or saves.",
    { ...template, rtoMinutes: design.rtoMinutes, rpoMinutes: design.rpoMinutes,
      environment: { ...input("plan_compose").properties.environment, default: "production" },
      section: { type: "string", enum: ["all", "summary", "estimate", "design", "plan", "readiness"], default: "all",
        description: "Choose summary for short results or a single section for detail. Each call recalculates current rates." } },
    ["architectureId", "region", "currency"], true),
];

function standalone(engine: string) {
  const branch = branches.find(b => b.properties.engine.const === engine);
  if (!branch || engine === "architecture") throw new InputError("Select an engine from engine_inputs.");
  const schema = branch.properties.quantities;
  if (engine !== "services") return schema;
  return { ...schema, properties: { lines: { ...schema.properties.lines, maxItems: maxLines } } };
}

const knownRegion = (id: string) => REGIONS.some(r => r.id === id && id !== "global");
const calculator = "https://azure.microsoft.com/en-us/pricing/calculator/";
const confirm = "Planning only. Confirm prices and commitments in Azure Pricing Calculator. Check coverage and exclusions before using a total.";

// T07 and the document builders use these identifiers only for in-memory
// consistency checks. No record is created or retrievable after this call.
const ephemeral = "public-preview";
async function inspect(id: string, catalogVersion?: string) {
  return checked("architecture_get", await priceTool("architecture_get", { architectureId: id, catalogVersion }, ephemeral));
}

async function calculate(a: Data, planning: boolean) {
  const engine = planning ? "architecture" : a.engine;
  const request: Data = { engine, region: a.region, currency: a.currency };
  if (a.catalogVersion) request.catalogVersion = a.catalogVersion;
  const defaultsUsed: string[] = [];
  if (engine === "architecture") {
    if (!a.architectureId) throw new InputError("Choose an architectureId returned by architecture_search.");
    const model = await inspect(a.architectureId, a.catalogVersion);
    const overrides = a.quantities ?? {};
    const quantities: Data = {};
    for (const field of model.fields) {
      if (!Object.hasOwn(overrides, field.key)) defaultsUsed.push(field.key);
      quantities[field.key] = Object.hasOwn(overrides, field.key) ? overrides[field.key] : field.default;
    }
    if (Object.keys(overrides).some(key => !Object.hasOwn(quantities, key)))
      throw new InputError("Use only the quantity keys returned by architecture_get.");
    request.architectureId = a.architectureId;
    request.quantities = quantities;
    if (a.additionalControls) request.additionalControls = a.additionalControls;
    if (!knownRegion(a.region) || a.secondaryRegion && (!knownRegion(a.secondaryRegion) || a.secondaryRegion === a.region))
      throw new InputError("Choose distinct Azure deployment regions.");
    if (model.secondaryRegion) {
      request.secondaryRegion = a.secondaryRegion ?? (model.secondaryRegion === a.region ? model.primaryRegion : model.secondaryRegion);
      if (!a.secondaryRegion) defaultsUsed.push("secondaryRegion");
    } else if (a.secondaryRegion && !planning) {
      throw new InputError("This estimate uses one priced region. Use plan_workload to propose a separate recovery region.");
    }
    const branch: Data = architecture.oneOf.find((b: Data) => b.properties.architectureId.const === a.architectureId);
    if (!branch || !matches(branch, request)) throw new InputError("Check the workload fields, ranges and increments with architecture_get.");
  } else {
    if (a.architectureId || a.secondaryRegion || a.additionalControls)
      throw new InputError("Architecture settings apply only to the architecture engine.");
    if (!matches(standalone(engine), a.quantities))
      throw new InputError("Check quantities against engine_inputs. Supply at most five service lines per call.");
    request.quantities = a.quantities;
  }
  const result = checked("estimate_calculate", await priceTool("estimate_calculate", request, ephemeral));
  const { coverage, totals, pricedSubtotal, lines, assumptions, exclusions, warnings, catalogVersion } = result;
  const estimate: Data = { ...request, catalogVersion, defaultsUsed, basis: "planning", coverage, totals, pricedSubtotal,
    lines, assumptions, exclusions, warnings, calculator, guidance: confirm };
  return { result, estimate };
}

async function packagePlan(a: Data) {
  const { result, estimate } = await calculate(a, true);
  const environment = a.environment ?? "production";
  const targets = { secondaryRegion: a.secondaryRegion ?? estimate.secondaryRegion ?? null,
    rtoMinutes: a.rtoMinutes ?? null, rpoMinutes: a.rpoMinutes ?? null };
  const first = { architectureId: a.architectureId, estimateRef: result.estimateRef, ...targets };
  const doc = designTool("design_compose", first, result, undefined, undefined, ephemeral);
  const graph = checked("design_compose", doc.result);
  const full = { ...graph, topologyData: JSON.parse(doc.sections.topology) };
  const second = { estimateRef: first.estimateRef, designRef: graph.designRef, environment };
  const rollout = designTool("plan_compose", second, result, full, undefined, ephemeral);
  const plan = checked("plan_compose", rollout.result);
  const final = { ...second, planRef: plan.planRef };
  const readiness = checked("readiness_check", designTool("readiness_check", final, result, full, plan, ephemeral).result);
  const { architectureId, components, flows, costMapping, openQuestions } = graph;
  const { status, checkedAt, policyVersion } = readiness;
  const section = a.section ?? "all";
  const common = {
    section, architectureId, region: estimate.region, currency: estimate.currency, environment, executionEnabled: false,
    coverage: estimate.coverage, warnings: estimate.warnings, exclusions: estimate.exclusions, guidance: confirm, calculator,
  };
  if (section === "summary") {
    const summary = {
      totals: estimate.totals, pricedSubtotal: estimate.pricedSubtotal, defaultsUsed: estimate.defaultsUsed,
      quantities: estimate.quantities, additionalControls: estimate.additionalControls ?? {}, targets,
      lines: estimate.lines.map((l: Data) => ({
        lineId: l.lineId, service: l.service, sku: l.sku, meter: l.meter, region: l.region,
        quantity: l.quantity, unit: l.unit, monthly: l.monthly, upfront: l.upfront, status: l.status,
        sourceId: l.source.sourceId, asOf: l.source.asOf,
      })),
      componentCount: components.length, flowCount: flows.length,
      steps: plan.steps.map(({ stepId, phase, ownerRole }: Data) => ({ stepId, phase, ownerRole })),
      readiness: status, blockers: plan.blockers,
    };
    return { ...common, summary };
  }
  const parts: Data = {
    estimate,
    design: { architectureId, components, flows, costMapping, openQuestions, targets, narrative: doc.sections.narrative },
    plan: { environment, executionEnabled: false, steps: plan.steps, blockers: plan.blockers, handover: rollout.sections.handover },
    readiness: { status, checkedAt, policyVersion,
      checks: readiness.checks.map(({ checkId, status, finding, remediation }: Data) => ({ checkId, status, finding, remediation })) },
  };
  return { ...common, ...(section === "all" ? parts : { [section]: parts[section] }) };
}

export async function publicCall(name: string, args: Data): Promise<Data> {
  const definition = publicTools.find(t => t.name === name);
  if (!definition) throw new InputError("Unknown public tool.", 404);
  if (!isObject(args) || !matches(definition.inputSchema, args)) throw new InputError("Check the public input schema for " + name + ".");
  switch (name) {
    case "architecture_get":
      return inspect(args.architectureId, args.catalogVersion);
    case "architecture_search":
      if (args.region && !knownRegion(args.region)) throw new InputError("Choose a listed Azure deployment region.");
      return checked(name, await priceTool(name, { limit: limit.default, ...args }, ephemeral));
    case "rates_lookup":
      return checked(name, await priceTool(name, { limit: limit.default, ...args }, ephemeral));
    case "engine_inputs":
      return { engine: args.engine, quantitiesSchema: standalone(args.engine), currencies: CURRENCIES,
        regions: REGIONS.map(r => r.id), guidance: "Check each requested service and SKU for availability in the chosen region.",
        ...(args.engine === "avd" && { hostSku: "Standard_D8s_v5" }) };
    case "estimate_calculate":
      return (await calculate(args, false)).estimate;
    case "plan_workload":
      return packagePlan(args);
    default:
      throw new InputError("Unknown public tool.", 404);
  }
}
