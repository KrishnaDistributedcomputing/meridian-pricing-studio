import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Configuration } from "@/components/calculator/configuration";
import { availablePresets } from "@/components/cost-field";
import { activeFields, newDraft, SERVICES, validateDraft } from "../calculator-builder";
import { calculatorGuidance } from "./field-guidance";
import { networkPresets } from "./field-networks";
import { networkError, networkWarning, suggestNetwork } from "./networks";

describe("Guided calculator inputs", () => {
  it.each(SERVICES)("explains every $name field and preserves the engine's valid choices", service => {
    const draft = newDraft(service, "canadacentral");
    if (service.id === "catalog") {
      draft.role = "Secrets";
      Object.assign(draft.values, { service: "Key Vault", product: "Key Vault", sku: "Standard", meter: "Operations", unit: "10K" });
    }
    if (service.id === "network") Object.assign(draft.values, { sku: "Inter-region transfer", destination: "Canada East" });
    if (service.id === "vm") draft.values.os = "Windows Server";
    if (draft.values.plan) draft.values.plan = "1-year reservation";

    expect(activeFields(draft)).toHaveLength(service.fields.length);
    for (const field of service.fields) {
      const guidance = calculatorGuidance(draft, field.key);
      expect(guidance.help.length).toBeGreaterThan(20);
      expect(guidance.example.length).toBeGreaterThan(15);
      if (field.kind !== "number") continue;
      const options = availablePresets(guidance.presets!, { type: "number", min: field.min, max: field.max, step: field.step }, "en-CA");
      expect(options.size).toBeGreaterThan(2);
      expect(options.has(field.initial)).toBe(true);
      for (const value of options.keys()) {
        expect(validateDraft({ ...draft, values: { ...draft.values, [field.key]: value } })).toBeNull();
      }
    }
    const html = renderToStaticMarkup(createElement(Configuration, {
      initial: draft, editing: false, onSave: () => {}, onCancel: () => {},
    }));
    // Every line also has name, region, quantity and notes, plus catalog search when needed.
    const count = service.fields.length + 4 + Number(service.id === "catalog");
    expect(html.match(/data-cost-help=/g)).toHaveLength(count);
    expect(html.match(/<b>Example<\/b>/g)).toHaveLength(count);
    expect(html.match(/value="custom"/g)).toHaveLength(service.fields.filter(f => f.kind === "number").length + 1);
    expect(html).not.toMatch(/undefined|NaN/);
    expect(html).toContain(calculatorGuidance(draft, "quantity").example);
  });

  it("suggests free ranges inside the selected VNet and fits existing children", () => {
    const vnet = { ...suggestNetwork("vnet", [], "eastus"), id: "net", cidr: "10.0.0.0/24" };
    const first = { ...suggestNetwork("subnet", [vnet], "eastus", "net"), id: "first", cidr: "10.0.0.0/25" };
    const boxes = [vnet, first];
    const next = suggestNetwork("subnet", boxes, "eastus", "net");
    const options = networkPresets(next, boxes);
    expect(options).toContainEqual({ value: "10.0.0.128/26", label: "10.0.0.128/26 · 59 assignable" });
    for (const {value} of options) expect(networkError({...next, cidr:value}, boxes)).toBe("");
    const other = suggestNetwork("vnet", boxes, "eastus");
    for (const {value} of networkPresets(other, boxes)) expect(networkWarning({...other, cidr:value}, boxes)).toBe("");
    const full = [vnet, first, { ...next, id: "second" }];
    expect(networkPresets(suggestNetwork("subnet", full, "eastus", "net"), full)).toEqual([]);
  });
});
