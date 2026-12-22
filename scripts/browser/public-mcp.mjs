import { expect } from "@playwright/test";

export async function checkPublicMcp({ page, origin, step }) {
  step("connect without a session and read ExpressRoute from the public MCP endpoint");
  await page.goto("/agents");
  await expect(page.getByRole("heading", { name: "Connect your agent", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Test connection", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Connection verified." })).toBeVisible({ timeout: 30000 });
  for (const client of ["Codex", "Claude Code", "VS Code"]) {
    await page.getByRole("button", { name: client, exact: true }).click();
    await expect(page.locator("main pre").first()).toContainText("https://pricing.azuretools.wiki/mcp/public");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  }

  step("ask the public agent to calculate costs and prepare a non-executable plan");
  const reply = await page.request.post("/mcp/public", {
    headers: { Origin: origin, Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2025-11-25" },
    data: { jsonrpc: "2.0", id: 9, method: "tools/call", params: { name: "plan_workload", arguments: {
      architectureId: "expressroute", region: "eastus", currency: "USD", quantities: { circuits: 2 },
      rtoMinutes: 120, rpoMinutes: 15,
    } } },
    timeout: 60000,
  });
  expect(reply.status()).toBe(200);
  const { result } = await reply.json();
  expect(result.isError).toBe(false);
  const pkg = result.structuredContent;
  expect(pkg.executionEnabled).toBe(false);
  expect(pkg.plan.steps).toHaveLength(8);
  expect(pkg.design.flows.length).toBeGreaterThan(0);
  expect(pkg.readiness.status).toBe("blocked");
  expect(pkg.estimate.totals.monthly).toBeNull();
  expect(JSON.stringify(pkg)).not.toMatch(/"(recordId|estimateRef|designRef|planRef|readinessRef|customerId|workspaceId)"/);
}