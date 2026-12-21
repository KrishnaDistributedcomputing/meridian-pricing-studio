import { describe, expect, it } from "vitest";
import { componentFor } from "../architecture/catalog";
import { templateDrafts, templateList } from "../templates";
import { costModels, modelDrafts } from "./catalog";
import { apiProfiles, defaultApiProfile } from "./serverless";

describe("landing page retail workloads", () => {
  it("covers all 49 reference architectures and six distinct, narrower bills of materials", () => {
    const complete = costModels.filter(model => model.id === model.templateId);
    const focused = costModels.filter(model => model.id !== model.templateId);
    expect(complete.map(model => model.id).sort()).toEqual(templateList().map(item => item.id).sort());
    expect(focused).toHaveLength(6);
    expect(new Set(costModels.map(model => model.title)).size).toBe(55);
    const bills = new Set<string>();
    for (const model of costModels) {
      const { drafts, labels } = modelDrafts(model.id, model.inputs.map(i => i.initial));
      const template = templateDrafts(model.templateId, "")!;
      expect(model.region).toBe(template.info.region);
      if (model.id === model.templateId) expect(drafts, model.id).toEqual(template.drafts);
      else expect(drafts.length).toBeLessThan(template.drafts.length);
      expect(drafts.length).toBeGreaterThanOrEqual(3);
      expect(new Set(labels).size).toBe(drafts.length);
      for (const draft of drafts) expect(componentFor(model.templateId, String(draft.role)), model.id).toBeDefined();
      bills.add(JSON.stringify(drafts));
    }
    expect(bills.size).toBe(55);
    expect(() => modelDrafts("constructor", [])).toThrow("Unknown cost model");
  });

  it("changes real quantities independently for all controls and keeps the same meters and architecture roles", () => {
    const identity = ({ role, region, sku, meterName, serviceName }: Record<string, unknown>) =>
      [role, region, sku, meterName, serviceName];
    for (const model of costModels) {
      expect(model.inputs).toHaveLength(["expressroute","serverless-api"].includes(model.id) ? 6 : 3);
      const defaults = model.inputs.map(input => input.initial);
      const initial = modelDrafts(model.id, defaults);
      model.inputs.forEach(({ min, max, initial: value, step, label }, index) => {
        const context = model.id + " " + label;
        expect([min, max, value, step].every(Number.isSafeInteger), context).toBe(true);
        expect(min <= value && value <= max && step > 0 && min < max, context).toBe(true);
        expect((value - min) % step, context).toBe(0);
        expect((max - min) % step, context).toBe(0);
        for (const n of [min, max]) {
          const values = defaults.slice();
          values[index] = n;
          const changed = modelDrafts(model.id, values);
          if (n !== value) expect(changed.drafts, context).not.toEqual(initial.drafts);
          const expected = initial.drafts.map(draft => model.id === "expressroute" && index === 5 && draft.region === "zone1"
            ? { ...draft, region: "zone" + n } : draft);
          expect(changed.drafts.map(identity), context).toEqual(expected.map(identity));
          for (const draft of changed.drafts) {
            expect(Number(draft.quantity ?? 1), context).toBeLessThanOrEqual(100_000);
            expect(Number(draft.hoursPerMonth ?? 730), context).toBeLessThanOrEqual(8760);
          }
        }
      });
      expect(modelDrafts(model.id, defaults), model.id).toEqual(initial);
    }
  });

  it("scales associated disks, security coverage and both regional copies", () => {
    const windows = modelDrafts("windows-migration", [12, 6, 100]);
    expect(windows.drafts[1]).toMatchObject({ quantity: 6, disks: [{ count: 12 }] });
    expect(windows.drafts[2]).toMatchObject({ quantity: 12, disks: [{ count: 12 }] });
    expect(windows.drafts[5]).toMatchObject({ role: "Defender for Servers P2 (11 servers)", quantity: 21 });
    expect(windows.labels[5]).toBe("Defender for Servers P2 (21 servers)");
    const files = modelDrafts("file-services", [6, 3, 200]);
    expect(files.drafts[3].quantity).toBe(9);
    expect(modelDrafts("web-active-active", [8, 1000, 4000]).drafts.filter(d => d.kind === "aks").map(d => d.nodes)).toEqual([8, 8]);
    expect(modelDrafts("data-platform", [5, 8, 1000]).drafts[1]).toMatchObject({ count: 16, quantity: 16 });
  });

  it("reconciles the serverless presets to real Azure meter blocks including storage", () => {
    const model = costModels.find(item => item.id === "serverless-api")!;
    expect(defaultApiProfile.id).toBe("growth");
    expect(model.inputs.map(i => i.initial)).toEqual(defaultApiProfile.values);
    expect(apiProfiles.find(p => p.id === "starter")?.values).toEqual([5, 1, 1, 1, 400, 10]);
    const expected = [
      [100, 120_000, 100_000, 1, 1, 4, 10, 5, 5],
      [1000, 1_200_000, 1_000_000, 1, 30, 8, 25, 15, 5],
      [5000, 6_000_000, 5_000_000, 2, 500, 20, 100, 50, 5],
    ];
    apiProfiles.forEach(({ values }, i) => {
      const { drafts } = modelDrafts(model.id, values);
      expect(drafts.map((d, j) => j === 3 || j === 5 ? d.quantity : d.usage ?? d.gb)).toEqual(expected[i]);
      expect(drafts[8]).toMatchObject({ kind: "storage", access: "Hot", redundancy: "LRS" });
    });
    expect(modelDrafts(model.id, [0, 1, 1, 1, 400, 10]).drafts[7].usage).toBe(0);
  });

  it("uses Azure meter units for linked requests, pages and tokens", () => {
    const api = modelDrafts("serverless-api", [50, 2, 1, 10, 400, 10]).drafts;
    // 2M calls in 10K blocks, 0.12 GB-s each, 10 executions per billing unit, 20M events.
    expect([api[0].usage, api[1].usage, api[2].usage, api[4].usage]).toEqual([200, 240_000, 200_000, 20]);
    const intake = modelDrafts("ai-docs", [100, 1, 50]).drafts;
    expect(intake.slice(0, 6).map(d => d.usage)).toEqual([100, 20, 80_000, 10_000, 800_000, 200_000]);
    expect(modelDrafts("ai", [10, 2, 100]).drafts.slice(0, 2).map(d => d.usage)).toEqual([10_000, 3000]);
    expect(modelDrafts("ai-contact-center", [200, 100, 20]).drafts[6].usage).toBe(12_000);
  });
});
