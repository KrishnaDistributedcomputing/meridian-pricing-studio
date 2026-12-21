import { REGIONS } from "../azure/regions";
import { newDraft, SERVICES, validateDraft, type Draft } from "../calculator-builder";
import { CURRENCIES } from "../pricing/types";
import { zoneLabels, type Zone } from "../topology";
import { origins, type Origin } from "./blueprint";
import { chargeTargets, type HubId } from "./hub";
import { networkError, type NetworkBox } from "./networks";

export type CanvasDraft = {
  name: string;
  currency: string;
  region: string;
  workbook?: true;
  resources: {
    id: string; draft: Draft; x: number; y: number;
    origin?: Origin; zone?: Zone; hubTarget?: HubId;
  }[];
  networks: NetworkBox[];
  edges: { from: string; to: string }[];
};

export const CANVAS_FILE_BYTES = 1024 * 1024;
const format = "meridian-canvas";
const version = 1;
const decimal = /^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

function checkSize(json: string) {
  if (typeof json !== "string") throw new Error("Choose a Meridian canvas JSON file.");
  if (json.length > CANVAS_FILE_BYTES || new TextEncoder().encode(json).length > CANVAS_FILE_BYTES) {
    throw new Error("The canvas exceeds the 1 MiB file limit.");
  }
}

function record(value: unknown, keys: string[], label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).some(key => !keys.includes(key))) throw new Error("Invalid or unsupported " + label + " fields.");
  return value as Record<string, unknown>;
}

function list(value: unknown, limit: number, label: string): unknown[] {
  if (!Array.isArray(value) || value.length > limit) throw new Error(`Provide a list of up to ${limit} ${label}.`);
  return value;
}

function text(value: unknown, label: string, limit = 180): string {
  if (typeof value !== "string" || !value.trim() || value.length > limit || /[\u0000-\u001f\u007f]/.test(value)) {
    throw new Error(`Check ${label}. Use 1–${limit} characters on one line.`);
  }
  return value;
}

function choice<T extends string>(value: unknown, options: readonly T[], label: string): T {
  if (!options.includes(value as T)) throw new Error("Choose a listed " + label + ".");
  return value as T;
}

function point(node: Record<string, unknown>, ids: Set<string>) {
  const { id, x, y } = node;
  if (typeof id !== "string" || !/^[1-9]\d{0,11}$/.test(id) || ids.has(id)) {
    throw new Error("Every service and network needs a unique positive integer ID.");
  }
  ids.add(id);
  if (typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x) || !Number.isFinite(y) ||
      x < 0 || y < 0 || x > 50000 || y > 50000) throw new Error("Canvas coordinates must be between 0 and 50,000.");
  return { id, x, y };
}

function readDraft(value: unknown, workbook: boolean, region: string): Draft {
  const data = record(value, workbook ? ["service", "role", "quantity"] :
    ["service", "role", "quantity", "notes", "region", "values"], "service");
  const role = text(data.role, "workload name", 100);
  const quantity = text(data.quantity, "quantity");
  if (!decimal.test(quantity) || !Number.isInteger(Number(quantity)) || Number(quantity) < 1 || Number(quantity) > 1000000) {
    throw new Error("Enter a whole quantity from 1 to 1,000,000.");
  }
  if (workbook) {
    // A row reference only. The editor must rebind it to the user's own source before pricing.
    const row = record(data.service, ["id", "name"], "workbook row");
    if (typeof row.id !== "string" || !/^(?:0|[1-9]\d{0,6})$/.test(row.id)) throw new Error("Invalid workbook row number.");
    const service = { id: row.id, name: text(row.name, "workbook service name"), description: "", units: "Copies of this configuration", fields: [] };
    return { ...newDraft(service, region), role, quantity };
  }
  const service = SERVICES.find(item => item.id === data.service);
  if (!service) throw new Error("Unsupported retail service. Choose a service in the calculator.");
  const values = record(data.values, service.fields.map(field => field.key), "retail setting");
  const draft = newDraft(service, text(data.region, "service region"));
  draft.role = role;
  draft.quantity = quantity;
  if (typeof data.notes !== "string" || data.notes.length > 600 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(data.notes)) {
    throw new Error("Check the service notes. Use up to 600 characters.");
  }
  draft.notes = data.notes;
  for (const field of service.fields) {
    const raw = text(values[field.key], field.label);
    if (field.kind === "number" && !decimal.test(raw)) throw new Error("Use a decimal number for " + field.label + ".");
    if (field.options && !field.options.includes(raw)) throw new Error("Choose a listed option for " + field.label + ".");
    draft.values[field.key] = raw;
  }
  const error = validateDraft(draft);
  if (error) throw new Error(error);
  return draft;
}

export function parseCanvas(json: string): CanvasDraft {
  checkSize(json);
  let input: unknown;
  try { input = JSON.parse(json); }
  catch { throw new Error("This file is not valid JSON. Choose a saved Meridian canvas."); }
  const data = record(input, ["format", "version", "name", "currency", "region", "workbook", "resources", "networks", "edges"], "canvas");
  if (data.format !== format || data.version !== version) throw new Error("Choose a supported Meridian canvas file (version 1).");
  if (data.workbook !== undefined && data.workbook !== true) throw new Error("Unsupported canvas price source.");
  const name = text(data.name, "estimate name", 90);
  const currency = choice(data.currency, CURRENCIES, "currency");
  const region = choice(data.region, REGIONS.filter(r => r.id !== "global").map(r => r.id), "default Azure region");
  const ids = new Set<string>();
  const resources = list(data.resources, 200, "services").map(item => {
    const node = record(item, ["id", "x", "y", "draft", "origin", "zone", "hubTarget"], "service node");
    const pointData = point(node, ids);
    const draft = readDraft(node.draft, data.workbook === true, region);
    return {
      ...pointData, draft,
      ...(node.origin !== undefined && { origin: choice(node.origin, Object.keys(origins) as Origin[], "traffic source") }),
      ...(node.zone !== undefined && { zone: choice(node.zone, Object.keys(zoneLabels) as Zone[], "security zone") }),
      ...(node.hubTarget !== undefined && { hubTarget: choice(node.hubTarget, chargeTargets, "hub cost target") }),
    };
  });
  if (resources.filter(r => r.origin).length > 1) throw new Error("Choose only one traffic source.");
  const networks: NetworkBox[] = list(data.networks, 100, "network boxes").map(item => {
    const node = record(item, ["id", "x", "y", "kind", "name", "region", "cidr", "parentId"], "network");
    const kind = choice(node.kind, ["vnet", "subnet"] as const, "network type");
    if (kind === "vnet" && node.parentId !== undefined) throw new Error("A virtual network cannot have a parent.");
    return {
      ...point(node, ids), kind, name: text(node.name, "network name"), region: text(node.region, "network region"),
      cidr: text(node.cidr, "network address range"), ...(kind === "subnet" && { parentId: text(node.parentId, "parent network ID") }),
    };
  });
  if (!ids.size) throw new Error("Add a service or a network to the canvas.");
  for (const box of networks) {
    const error = networkError(box, networks);
    if (error) throw new Error(error);
  }
  const links = new Set<string>();
  const edges = list(data.edges, 1000, "connections").map(item => {
    const { from, to } = record(item, ["from", "to"], "connection");
    if (typeof from !== "string" || typeof to !== "string" || !ids.has(from) || !ids.has(to) || from === to) {
      throw new Error("Each connection must join two different items on the canvas.");
    }
    const key = from + ">" + to;
    if (links.has(key)) throw new Error("Remove the duplicate connection.");
    links.add(key);
    return { from, to };
  });
  return { name, currency, region, ...(data.workbook && { workbook: true }), resources, networks, edges };
}

/** Project only editable layout and sizing inputs. Never persist prices, agreements or uploaded rows. */
export function serializeCanvas(data: CanvasDraft): string {
  const json = JSON.stringify({
    format, version, name: data.name, currency: data.currency, region: data.region, workbook: data.workbook,
    resources: data.resources.map(({ id, x, y, origin, zone, hubTarget, draft }) => {
      const { service, role, quantity, notes, region, values } = draft;
      const fields = SERVICES.find(item => item.id === service.id)?.fields ?? [];
      return {
        id, x, y, origin, zone, hubTarget,
        draft: data.workbook ? { service: { id: service.id, name: service.name }, role, quantity } : {
          service: service.id, role, quantity, notes, region,
          values: Object.fromEntries(fields.map(({ key }) => [key, values[key]])),
        },
      };
    }),
    networks: data.networks.map(({ id, x, y, kind, name, region, cidr, parentId }) => ({ id, x, y, kind, name, region, cidr, parentId })),
    edges: data.edges.map(({ from, to }) => ({ from, to })),
  });
  // A file we offer to save must also be safe to reopen, including when the editor evolves.
  parseCanvas(json);
  return json;
}
