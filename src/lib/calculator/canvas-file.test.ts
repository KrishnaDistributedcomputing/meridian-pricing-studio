import { describe, expect, it } from "vitest";
import { newDraft, SERVICES } from "../calculator-builder";
import { parseCanvas, serializeCanvas, CANVAS_FILE_BYTES, type CanvasDraft } from "./canvas-file";

function example(): CanvasDraft {
  const draft = newDraft(SERVICES[0], "canadacentral");
  draft.quantity = "3";
  draft.role = "Processing hosts";
  draft.notes = "Weekday traffic only.\nRecheck after launch.";
  return {
    name: "Architecture review", currency: "CAD", region: "eastus",
    resources: [{ id: "5", x: 128, y: 400, draft, origin: "office", zone: "app", hubTarget: "vm" }],
    networks: [
      { id: "8", kind: "subnet", name: "app", cidr: "10.20.1.0/24", parentId: "1", region: "canadacentral", x: 420, y: 212 },
      { id: "1", kind: "vnet", name: "hub", cidr: "10.20.0.0/16", region: "canadacentral", x: 18, y: 18 },
    ],
    edges: [{ from: "8", to: "5" }, { from: "5", to: "8" }, { from: "1", to: "8" }],
  };
}

describe("portable Design canvas", () => {
  it("round-trips layout, opposite connections and local service definitions, including a network-only design", () => {
    const input = example();
    const result = parseCanvas(serializeCanvas(input));
    expect(result).toEqual(input);
    expect(result.resources[0].draft.service).toBe(SERVICES[0]);
    const networksOnly = { ...input, resources: [], edges: [input.edges[2]] };
    expect(parseCanvas(serializeCanvas(networksOnly))).toEqual(networksOnly);
  });

  it("retains all retail inputs and strips unknown editor, pricing and customer data", () => {
    const input = example();
    input.resources = SERVICES.map((service, i) => {
      const draft = newDraft(service, "canadacentral");
      if (service.id === "catalog") {
        draft.region = "global";
        draft.role = "Routing";
        Object.assign(draft.values, { service: "Azure DNS", sku: "Public", product: "Azure DNS", meter: "Queries", unit: "1M" });
      }
      return { id: String(100 + i), draft, x: 18 + i * 300, y: 550 };
    });
    input.edges = [];
    const copy = serializeCanvas(input);
    expect(parseCanvas(copy)).toEqual(input);
    Object.assign(input, { customer: "Private", terms: { discount: 20 }, agreement: "MCA" });
    Object.assign(input.resources[0], { price: "Private", quote: { payg: 100 } });
    Object.assign(input.resources[0].draft.values, { retailPrice: "Private" });
    Object.assign(input.networks[0], { notes: "Private" });
    expect(serializeCanvas(input)).toBe(copy);
  });

  it("only keeps a workbook row reference, label and copies, never workbook metadata", () => {
    const input = example();
    const service = { id: "0", name: "Gateway", description: "Private price and source", units: "Private", fields: [] };
    input.workbook = true;
    input.resources[0].draft = { ...newDraft(service, "westus"), role: "Production gateway", quantity: "2", notes: "Private", values: { price: "Private" } };
    const file = serializeCanvas(input);
    expect(file).not.toContain("Private");
    const result = parseCanvas(file);
    expect(result.workbook).toBe(true);
    expect(result.resources[0].draft).toMatchObject({
      role: "Production gateway", quantity: "2", values: {}, notes: "", region: "eastus",
      service: { id: "0", name: "Gateway", fields: [], description: "" },
    });
    expect(serializeCanvas(result)).toBe(file);
    delete input.workbook;
    expect(() => serializeCanvas(input)).toThrow(/retail service/);
    input.workbook = true;
    for (const quantity of ["0", "2.5", "1000001"]) {
      input.resources[0].draft.quantity = quantity;
      expect(() => serializeCanvas(input)).toThrow(/quantity/);
    }
  });

  it("refuses malformed, oversized and incompatible files before use", () => {
    expect(() => parseCanvas("not JSON")).toThrow(/JSON/);
    expect(() => parseCanvas("é".repeat(CANVAS_FILE_BYTES / 2 + 1))).toThrow(/1 MiB/);
    const valid = JSON.parse(serializeCanvas(example()));
    for (const invalid of [
      null, {}, { version: 2 }, { currency: "XXX" }, { region: "global" }, { workbook: "false" }, { name: " " },
      { resources: Array(201).fill({}) }, { networks: Array(101).fill({}) }, { edges: Array(1001).fill({}) },
      { networks: [], resources: [], edges: [] }, { pricing: {} }, { customer: "Private" },
    ]) {
      const file = invalid && Object.keys(invalid).length ? { ...valid, ...invalid } : invalid;
      expect(() => parseCanvas(JSON.stringify(file))).toThrow();
    }
  });

  it("rejects invalid IDs, locations, assignments, network definitions and links", () => {
    const file = JSON.parse(serializeCanvas(example()));
    const [resource] = file.resources;
    const [subnet, vnet] = file.networks;
    for (const invalid of [
      ...["0", "-1", "05", "1", "2.5", 99, "1e3"].map(id => ({ id })),
      { x: -1 }, { y: 50001 }, { x: "0" }, { y: null }, { origin: "toString" }, { zone: "other" }, { hubTarget: "site" },
    ]) expect(() => parseCanvas(JSON.stringify({ ...file, resources: [{ ...resource, ...invalid }] }))).toThrow();
    expect(() => parseCanvas(JSON.stringify({ ...file, resources: [resource, { ...resource, id: "12" }] }))).toThrow(/traffic source/);
    for (const invalid of [{ parentId: "5" }, { cidr: "10.24.0.0/24" }, { region: "eastus" }, { kind: "unknown" }]) {
      expect(() => parseCanvas(JSON.stringify({ ...file, networks: [{ ...subnet, ...invalid }, vnet] }))).toThrow();
    }
    for (const invalid of [{ from: "1", to: "1" }, { from: "5", to: "9" }, { from: "5", to: "8" }]) {
      expect(() => parseCanvas(JSON.stringify({ ...file, edges: [...file.edges, invalid] }))).toThrow(/connection/);
    }
  });

  it("validates every service input against the retail form, including hidden choices", () => {
    const file = JSON.parse(serializeCanvas(example()));
    const [node] = file.resources;
    for (const invalid of [
      { service: "0" }, { service: SERVICES[0] }, { region: "global" }, { role: " " }, { notes: "n".repeat(601) },
      { quantity: "0x10" }, { quantity: 4 }, { quantity: "1.2" },
      ...[{ sku: "other" }, { hours: "999" }, { hours: "0x20" }, { payment: "secret" }, { price: "1" }]
        .map(patch => ({ values: { ...node.draft.values, ...patch } })),
    ]) {
      const resources = [{ ...node, draft: { ...node.draft, ...invalid } }];
      expect(() => parseCanvas(JSON.stringify({ ...file, resources }))).toThrow();
    }
  });
});
