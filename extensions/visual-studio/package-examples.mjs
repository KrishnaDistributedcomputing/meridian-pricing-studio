// Run from the repository root with Node 24. Export the exact web presets.
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { planningExamples } from "../../src/app/(studio)/assistant/examples.ts";

const output = "staging/examples/";
await mkdir(output, { recursive: true });
const catalog = planningExamples.map(({ id, label, prompt, hint, followUp, region, secondaryRegion, currency, quantities, rtoMinutes, rpoMinutes }) => ({
  label, prompt, hint, followUp, name: "plan_workload",
  arguments: { architectureId: id, region, secondaryRegion, currency, quantities, environment: "production", rtoMinutes, rpoMinutes, section: "summary" },
}));
if (catalog.length !== 6 || new Set(catalog.map(item => item.arguments.architectureId)).size !== 6)
  throw new Error("Expected six distinct example architectures.");
await writeFile(output + "plans.json", JSON.stringify(catalog, null, 2) + "\n");
for (const file of ["run.mjs", "visual-studio.mcp.json", "README.md"])
  await copyFile(new URL("./examples/" + file, import.meta.url), output + file);
