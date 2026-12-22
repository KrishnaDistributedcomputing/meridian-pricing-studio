import { expect } from "@playwright/test";

export async function checkPublicMcp({ page, origin, step }) {
  step("connect without a session and read ExpressRoute from the public MCP endpoint");
  // Report only a fixed protocol stage and HTTP status, never a request or response body.
  const phases = ["initialize", "initialized", "tool discovery", "reference design", "sample summary", "complete plan"];
  let index = 0;
  page.on("response", reply => {
    if (reply.url() === origin + "/mcp/public" && reply.request().method() === "POST") {
      step("public MCP " + (phases[index++] ?? "request") + " HTTP " + reply.status());
    }
  });
  await page.goto("/agents");
  await expect(page.getByRole("heading", { name: "Connect your agent", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Test connection", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Connection verified." })).toBeVisible({ timeout: 30000 });
  await page.getByRole("button", { name: "Run sample plan", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Sample plan ready" })).toBeVisible({ timeout: 60000 });
  await page.getByText(/Review [0-9]+ cost lines and deployment steps/).click();
  await expect(page.getByText(/Carrier quotes are missing/)).toBeVisible();
  step("switch client instructions and check mobile sizing");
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