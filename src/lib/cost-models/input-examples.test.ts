import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GuidedQuantity } from "@/components/guided-quantity";
import { ModelRegions } from "@/components/model-regions";
import { costModels } from "./catalog";
import { controlInputs } from "./controls";
import { inputExample } from "./input-examples";
import { inputHelp } from "./input-help";

const model = (id: string) => costModels.find(m => m.id === id)!;
const quantity = (id: string, label: string) => model(id).inputs.find(i => i.label === label)!;

describe("architecture field examples", () => {
  it("illustrates every design's starting quantities and all optional controls", () => {
    for (const input of [...costModels.flatMap(m => m.inputs), ...controlInputs]) {
      const example = inputExample(input, "en-US");
      expect(example, input.label).toMatch(/\d/);
      expect(example, input.label).not.toMatch(/NaN|undefined|Infinity/);
      expect(example.length, input.label).toBeLessThanOrEqual(80);
      expect(example, input.label).not.toEqual(inputHelp(input));
      if (input.initial) expect(example, input.label).toContain(input.initial.toLocaleString("en-US"));
    }
  });

  it("applies the workload's scale, duration, allowances and locale", () => {
    const example = (id: string, label: string) => inputExample(quantity(id, label), "en-US");
    expect(example("ai-copilot", "GPT-5 input (million tokens)")).toBe("200,000 calls × 3,000 tokens = 600 million.");
    expect(example("backup-archive", "Archive storage (TB)")).toBe("100 archives × 5,000 GB = 500 TB.");
    expect(example("ai-mlops", "CPU hours per training VM")).toBe("4 CPU workers × 250 h = 1,000 VM-hours.");
    expect(example("bastion", "Bastion data out (GB)")).toBe("100 GB sent − 5 GB included = 95 billable GB.");
    expect(example("central-monitoring", "Exported JSON per destination (% of ingested GB)")).toBe("120 GB exported ÷ 300 GB ingested = 40%.");
    expect(inputExample(quantity("expressroute", "Azure outbound · Blob reads (GB)"), "de-DE")).toContain("2.000 GB");
    expect(inputExample(quantity("serverless-api", "Log ingestion (GB)"), "de-DE")).toContain("0,75 GB");
  });

  it("describes the preset and custom field with a stable example as the user edits", () => {
    const input = quantity("ai-copilot", "GPT-5 input (million tokens)");
    const html = renderToStaticMarkup(createElement(GuidedQuantity, { input, value: "630", change: () => {} }));
    const help = html.match(/<small id="([^"]+-help)">([\s\S]*?)<\/small>/);
    expect(help?.[2]).toContain(inputHelp(input));
    expect(help?.[2]).toContain("<b>Example</b> 200,000 calls × 3,000 tokens = 600 million.");
    expect(html).toContain('aria-describedby="' + help?.[1] + '"');
    expect(html).toContain('-range ' + help?.[1] + '"');
    expect(html).toContain('value="630"');
  });

  it("distinguishes the second site's role from an ExpressRoute handoff", () => {
    const regions = (id: string) => renderToStaticMarkup(createElement(ModelRegions, { model: model(id), reference:model(id), verified:false, change: () => {} }));
    const dr = regions("canada-dr");
    expect(dr).toContain("Canada Central for the main workload and Canada East for “Standby region”");
    const hints = [...dr.matchAll(/aria-describedby="([^"]+)"/g)].map(m=>m[1].split(" "));
    expect(hints).toHaveLength(2);
    expect(hints[0][0]).not.toBe(hints[1][0]);
    expect(hints[0][1]).toBe(hints[1][1]);
    for (const id of hints.flat()) expect(dr).toContain('id="'+id+'"');
    expect(regions("tenant-gateway")).toContain("North Central US (US Midwest)");
    expect(regions("expressroute")).toContain("Toronto handoff");
  });
});
