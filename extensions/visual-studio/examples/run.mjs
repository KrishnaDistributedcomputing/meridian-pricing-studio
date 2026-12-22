// Node 22+ with no packages, workspace access or API key.
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";

const plans = JSON.parse(await readFile(new URL("./plans.json", import.meta.url), "utf8"));
const endpoint = "https://pricing.azuretools.wiki/mcp/public";
const protocolVersion = "2025-11-25";
let counter = 0;
async function rpc(method, params, notify = false) {
  const id = notify ? undefined : ++counter;
  const response = await fetch(endpoint, {
    method: "POST", redirect: "error", credentials: "omit", signal: AbortSignal.timeout(90000),
    headers: {
      "Content-Type": "application/json", "Accept": "application/json, text/event-stream",
      ...(method === "initialize" ? {} : { "MCP-Protocol-Version": protocolVersion }),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
  });
  if (response.status === 429) throw new Error("Rate limited. Retry in one minute.");
  if (!response.ok) throw new Error("Meridian HTTP " + response.status);
  if (notify) return assert.equal(response.status, 202);
  const envelope = await response.json();
  assert.equal(envelope.jsonrpc, "2.0");
  assert.equal(envelope.id, id);
  if (envelope.error || !envelope.result || envelope.result.isError)
    throw new Error(envelope.error?.message || envelope.result?.content?.[0]?.text || "Request failed.");
  return envelope.result;
}

async function run() {
  const selection = process.argv[2] ?? "--list";
  if (selection === "--list") {
    for (const { label, arguments: a } of plans) console.log(a.architectureId, "·", label, "·", a.region, a.currency);
    return;
  }
  const selected = plans.filter(item => selection === "--all" || item.arguments.architectureId === selection);
  if (!selected.length) throw new Error("Unknown example. Use --list to see design IDs.");
  const hello = await rpc("initialize", { protocolVersion, capabilities: {}, clientInfo: { name: "meridian-examples", version: "1.1.0" } });
  assert.equal(hello.protocolVersion, protocolVersion);
  assert.ok(hello.capabilities?.tools);
  await rpc("notifications/initialized", {}, true);
  const catalog = await rpc("tools/list", {});
  assert.ok(catalog.tools.some(t => t.name === "plan_workload"));

  for (const { arguments: request, hint } of selected) {
    const { architectureId, region, currency, quantities, rtoMinutes, rpoMinutes, secondaryRegion } = request;
    const args = { architectureId, region, currency, quantities, rtoMinutes, rpoMinutes, secondaryRegion, environment: "production", section: "summary" };
    const result = await rpc("tools/call", { name: "plan_workload", arguments: args });
    const data = result.structuredContent;
    assert.equal(data.executionEnabled, false);
    assert.equal(data.architectureId, architectureId);
    assert.equal(data.currency, currency);
    assert.equal(data.region, region);
    const { summary: s, coverage } = data;
    assert.ok(["complete", "partial", "unavailable"].includes(coverage));
    assert.ok(s.componentCount > 0 && s.flowCount > 0 && s.steps.length && s.lines.length);
    for (const [key, value] of Object.entries(quantities)) assert.equal(s.quantities[key], value, key);
    assert.equal(s.targets.rtoMinutes, rtoMinutes);
    assert.equal(s.targets.rpoMinutes, rpoMinutes);
    if (secondaryRegion) assert.equal(s.targets.secondaryRegion, secondaryRegion);
    if (coverage === "complete") {
      assert.ok(Number(s.totals.monthly) > 0);
      assert.equal(s.totals.monthly, s.pricedSubtotal);
    } else {
      assert.equal(s.totals.monthly, null);
      assert.equal(s.totals.annual, null);
    }
    const amount = s.pricedSubtotal === null ? "unavailable" : currency + " " + s.pricedSubtotal;
    console.log("Verified", architectureId, region, "·", coverage, "· monthly subtotal", amount, "·", s.componentCount, "components ·", s.flowCount, "flows ·", s.steps.length, "steps ·", s.readiness);
    if (selection !== "--all") {
      console.log(hint);
      console.table(s.lines.map(({ service, sku, region, monthly, status }) => ({ service, sku, region, monthly: monthly ?? "Unpriced", status })));
      console.table(s.steps);
      console.log({ defaults: s.defaultsUsed, warnings: data.warnings, exclusions: data.exclusions, blockers: s.blockers });
    }
  }
  console.log("Planning only. Check exclusions and confirm the customer baseline in Azure Pricing Calculator.");
}
run().catch(error => { console.error(error.message); process.exitCode = 1; });
