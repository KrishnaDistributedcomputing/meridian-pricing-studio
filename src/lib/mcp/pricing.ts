import { randomUUID } from "node:crypto";
import { publicDesign } from "@/lib/architecture/public-design";
import { costModels } from "@/lib/cost-models/catalog";
import { controlInputs, validInputs, withControls } from "@/lib/cost-models/controls";
import { IncompleteRates, priceModel } from "@/lib/cost-models/pricing";
import { placementIssue } from "@/lib/cost-models/region-guide";
import { locate } from "@/lib/cost-models/regions";
import type { CostModel } from "@/lib/cost-models/types";
import { decimalAdd } from "@/lib/estimates/money";
import { billedHours, costLine, modelRate, pickBook, wantsHybridBenefit } from "@/lib/pricing/engine";
import { digest, InputError, tools } from "./contract";
import { conversion, decimal, engineLine, market, rate, source, type Args, type Breakdown, type Line } from "./pricing-core";
import { ai, avd, fabric } from "./pricing-workloads";
import { page, rates, services } from "./pricing-services";

const calculation = tools.find(t => t.name === "estimate_calculate")!.inputSchema;
const branches: Args[] = calculation.oneOf.find((s: Args) => s.properties.engine.const === "architecture").oneOf;
const catalogVersion = digest({ costModels, calculation, controlInputs });
const controls = ["privateEndpoints", "keyVaultBlocks", "auditGB", "recoveryGB"];

function fields(model: CostModel) {
  const properties = branches.find(b => b.properties.architectureId.const === model.id)?.properties.quantities.properties;
  if (!properties || Object.keys(properties).length !== model.inputs.length) throw new InputError("Catalog requires an update.");
  return model.inputs.map(({ label, min, max, step, initial }) => {
    // Never rely on JSON object insertion order to assign paid quantities.
    const keys = Object.keys(properties).filter(k => properties[k].description === label);
    const key = keys[0], f = properties[key];
    if (keys.length !== 1 || f.minimum !== min || f.maximum !== max || f.multipleOf !== step || f.default !== initial) {
      throw new InputError("Refresh the workload input contract before pricing.");
    }
    return { key, label, default: initial, minimum: min, maximum: max, step };
  });
}
function find(id: string) {
  const model = costModels.find(item => item.id === id);
  if (!model) throw new InputError("Choose a listed architecture.");
  return model;
}

function search(a: Args) {
  const terms = String(a.query ?? "").trim().toLowerCase().split(/\s+/);
  const hits = costModels.filter(m => {
    const index = [m.id,m.category,m.title,m.purpose,...Object.keys(m.meterSites)].join(" ").toLowerCase();
    return terms.every(term => index.includes(term));
  });
  const { items,nextCursor } = page(hits,a);
  const architectures = items.map(m => {
    const candidate = locate(m,a.region);
    return { architectureId: m.id, title: m.title, purpose: m.purpose, catalogVersion,
      regionStatus: !candidate || placementIssue(candidate) ? "unavailable" : "unverified" };
  });
  return { architectures,nextCursor };
}

function details(model: CostModel) {
  const { design, route } = publicDesign(model);
  const components = design.nodes.map(([name],i) => ({
    name, componentId: "node-" + i, required: true,
    boundary: route.steps.find(s => s.node === i)?.boundary ?? "Supporting service · verify boundary",
  }));
  components.unshift({ name: route.source, componentId: "source", required: true, boundary: "Request origin" });
  const flows = route.steps.map(({ via, node, action },i) => {
    const previous = via ?? (i ? route.steps[i-1].node : "source");
    return { step: i+1, from: previous === "source" ? "source" : "node-" + previous, to: "node-" + node, purpose: action,
      protocol: action.match(/\b(?:HTTPS|TLS|SMB|RDP|BGP|IPsec|DNS|SSH|SFTP)\b/i)?.[0] ?? "Confirm with workload owner" };
  });
  return { architectureId: model.id, title: model.title, catalogVersion, primaryRegion: model.region,
    secondaryRegion: model.secondaryRegion ?? null, fields: fields(model), components, flows,
    assumptions: [model.assumptions[0]], exclusions: [model.assumptions[1]].filter(Boolean) };
}

function carrierLines(a: Args, lines: Line[], warnings: string[]) {
  const quotes: Args[] = a.providerQuotes ?? [];
  if (quotes.some(q => q.circuit > a.quantities.circuits || q.currency !== a.currency || Date.parse(q.quotedAt) > Date.now() ||
    q.expiresAt && Date.parse(q.expiresAt) <= Date.now()) || new Set(quotes.map(q => q.circuit)).size !== quotes.length) {
    throw new InputError("Supply one current quote per selected circuit in the estimate currency.");
  }
  for (let circuit = 1; circuit <= a.quantities.circuits; circuit++) {
    const q = quotes.find(q => q.circuit === circuit);
    const label = "Carrier access for circuit " + circuit;
    // A provider name and source ID are unverified client input. Keep both
    // the partial flag and the original source visible to the reviewer.
    warnings.push(label + (q ? " requires independent verification." : " is unpriced."));
    lines.push({
      lineId: "carrier-" + circuit, componentId: "carrier-" + circuit, service: label,
      sku: q?.provider ?? "Provider required", meter: q?.peeringLocation ?? "Peering location required",
      region: "zone" + a.quantities.billingZone, unit: "contract", quantity: "1", unitPrice: null,
      monthly: q?.monthly ?? null, upfront: q?.upfront ?? null, status: q ? "manual" : "unavailable",
      formula: q ? "Declared carrier fee and one-time installation. Verify the source before acceptance." : "Obtain a provider quote.",
      source: q ? source(q.sourceId, q.quotedAt, "unverified", "user_input") : source("carrier",new Date().toISOString(),"missing","engine_rule"),
    });
  }
  if (a.quantities.circuits === 2) warnings.push("The second circuit does not include a second regional gateway, workload or replication. Validate site diversity and price regional recovery.");
}

async function architecture(a: Args): Promise<Breakdown> {
  const base = find(a.architectureId);
  const regional = locate(base,a.region,a.secondaryRegion);
  if (!regional) throw new InputError("Choose valid, distinct locations for this architecture.");
  const model = a.additionalControls ? withControls(regional) : regional;
  const values = fields(regional).map(f => a.quantities[f.key]);
  if (a.additionalControls) values.push(...controls.map(k => a.additionalControls[k] ?? 0));
  if (!validInputs(model, values)) throw new InputError("Check architecture quantities.");
  const issue = placementIssue(model);
  if (issue) throw new InputError(issue);
  const assumptions = model.assumptions.filter((s,i) => i !== 1 && s);
  const exclusions = [model.assumptions[1]].filter(Boolean);
  const warnings: string[] = [];
  const { design } = publicDesign(base);
  const { quote, document } = await priceModel(model,values);
  const factor = await conversion("USD",a.currency,assumptions);
  const lines = quote.lines.map((item,i) => {
    const entry = document.items[i];
    const upfront = costLine(entry,document).upfront;
    const node = design.lines.find(l => l.role === item.architectureRole)?.node;
    const extra = controlInputs.findIndex(c => c.role === item.architectureRole);
    const multiplier = factor === 1 ? "" : " × " + decimal(factor) + " " + a.currency + "/USD";
    const line = engineLine(i, item.service, entry.sku || item.detail || item.role, item.role, item.region.toLowerCase(), "configured units",
      entry.quantity, undefined, item.monthly * factor, "(" + item.usage + ")" + multiplier,
      source(item.architectureRole || item.role, entry.pricedAt ?? quote.pricedAt, quote.source + " · " + quote.fingerprint));
    // A composite VM or a graduated tariff has no single billable rate.
    // Its reviewed formula retains each charge and original billing unit.
    if (!entry.components.length) {
      const book = pickBook(entry.prices, wantsHybridBenefit(document.hybridBenefit,entry.hybridBenefit),document.devTest,entry.model);
      const reserved = entry.model.startsWith("ri-");
      const usage = reserved ? 1 : book.unit === "hour" ? billedHours(entry.model,entry.hoursPerMonth) :
        book.unit === "day" ? entry.hoursPerMonth / 24 : book.usage ?? 1;
      line.billedQuantity = decimal(entry.quantity * usage);
      line.unit = reserved ? "reservation term" : book.unit;
      const selected = modelRate(book,entry.model);
      if (selected && !book.tiers?.length && !book.commitmentLicenseHourly) line.unitPrice = rate(selected * factor);
    }
    line.upfront = decimal(upfront * factor);
    if (upfront) line.status = "priced";
    if (node !== undefined) line.componentId = "node-" + node;
    else if (extra >= 0) line.componentId = "control-" + extra;
    else warnings.push("Review unmapped architecture charge " + item.role + ".");
    line.purchaseOption = ({ "ri-1":"reservation_1y", "ri-3":"reservation_3y", "sp-1":"savings_1y", "sp-3":"savings_3y",
      "ri-1m":"reservation_1m", payg:"payg", spot:"spot", low:"low" })[entry.model];
    return line;
  });
  if (base.id === "expressroute") carrierLines(a,lines,warnings);
  return { lines, assumptions, exclusions, warnings };
}

function trace(a: Args) {
  const origin = source("estimate-input", new Date().toISOString(), catalogVersion, "user_input");
  const result: { field: string; value: unknown; origin: typeof origin }[] = [];
  function add(field: string, value: unknown) {
    if (value && typeof value === "object") {
      for (const [key,v] of Object.entries(value)) add(field + "." + key,v);
    } else if (value !== undefined) result.push({ field, value, origin });
  }
  for (const k of ["architectureId","secondaryRegion","additionalControls","providerQuotes"]) add(k,a[k]);
  for (const [k,v] of Object.entries(a.quantities)) add(k,v);
  return result;
}

async function calculate(a: Args, recordId: string) {
  market(a.region,a.currency);
  const engines: Record<string, (args: Args) => Promise<Breakdown>> = { architecture, services, fabric, avd, ai };
  let result: Breakdown;
  try {
    result = await engines[a.engine](a);
  } catch (e) {
    if (e instanceof InputError) throw e;
    result = { lines: [], assumptions: [], exclusions: [], warnings: [e instanceof IncompleteRates ? e.message :
      "Unable to verify required " + a.engine + " rates for " + a.region + ". Retry the price lookup. No region or currency was substituted."] };
  }
  const { lines, warnings } = result;
  const priced = lines.filter(l => l.monthly !== null);
  const complete = priced.length === lines.length && priced.length > 0 && !warnings.length;
  const pricedSubtotal = priced.length ? decimalAdd(priced.map(l => l.monthly!)) : null;
  const totals = complete ? { monthly: pricedSubtotal, upfront: decimalAdd(lines.map(l => l.upfront!)), annual: decimalAdd(Array<string>(12).fill(pricedSubtotal!)) } :
    { monthly:null, upfront:null, annual:null };
  return {
    status: "ready", basis: "planning", catalogVersion, recordId, engine: a.engine, region: a.region, currency: a.currency,
    estimateRef: { kind: "estimate", id: randomUUID(), version: 1 }, inputs: trace(a),
    coverage: complete ? "complete" : priced.length ? "partial" : "unavailable", totals, pricedSubtotal, ...result,
  };
}

export async function priceTool(name: string, args: Args, recordId: string): Promise<any> {
  if (args.catalogVersion !== undefined && args.catalogVersion !== catalogVersion) throw new InputError("Catalog changed. Review the workload again.");
  switch (name) {
    case "architecture_search": return search(args);
    case "architecture_get": return details(find(args.architectureId));
    case "rates_lookup": return rates(args);
    case "estimate_calculate": return calculate(args,recordId);
    default: throw new InputError("Unknown pricing tool.");
  }
}
