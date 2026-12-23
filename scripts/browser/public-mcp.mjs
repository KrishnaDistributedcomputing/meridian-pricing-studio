import { expect } from "@playwright/test";

export async function checkPublicMcp({ page, origin, step }) {
  step("connect without a session and read ExpressRoute from the public MCP endpoint");
  // Report only a fixed protocol stage and HTTP status, never a request or response body.
  const phases = ["initialize", "initialized", "tool discovery", "reference design", "initialize", "initialized", "sample summary"];
  let index = 0;
  page.on("response", reply => {
    if (reply.url() === origin + "/mcp/public" && reply.request().method() === "POST") {
      step("public MCP " + (phases[index++] ?? "request") + " HTTP " + reply.status());
    }
  });
  await page.goto("/agents");
  await expect(page.getByRole("heading", { name: "Connect your agent", exact: true })).toBeVisible();
  await expect(page.locator('#visual-studio a[href$="/visual-studio-v1.1.0/Meridian-VisualStudio-1.1.0.zip"]')).toBeVisible();
  await page.getByRole("button", { name: "Test connection", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Connection verified." })).toBeVisible({ timeout: 30000 });
  await page.getByRole("button", { name: "Run sample plan", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Sample plan ready" })).toBeVisible({ timeout: 60000 });
  await page.getByText(/Review [0-9]+ cost lines and deployment steps/).click();
  await expect(page.getByText(/Carrier quotes are missing/)).toBeVisible();
  const gallery = page.getByRole("region", { name: "Try a workload plan" });
  await expect(gallery.locator("#examples")).toBeVisible();
  const results = gallery.getByRole("region", {name: "Sample results"});
  await expect(results).toContainText("Build the customer costing sheet");
  const calculator = results.getByRole("link", {name: "Azure Pricing Calculator"});
  await expect(calculator).toHaveAttribute("href", "https://azure.microsoft.com/en-us/pricing/calculator/");
  await expect(calculator).toHaveAttribute("target", "_blank");
  await expect(results.getByRole("link", {name: "Calculator estimates"})).toHaveAttribute("href", "/estimates");
  await expect(gallery.getByRole("button", { name: "Copy prompt" })).toBeVisible();
  await expect(gallery.getByRole("link", { name: "Open in Ask Meridian" })).toHaveAttribute("href", "/assistant?example=expressroute");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);

  step("switch samples, check the public arguments and keep the signed-in draft separate");
  const cases = [
    ["avd", "canadacentral", "CAD", "sessionHosts", 20],
    ["serverless-api", "eastus", "USD", "callsMillions", 5],
    ["aks-prod", "westeurope", "EUR", "aksAppNodes", 6],
    ["ai-rag", "canadacentral", "CAD", "documentTB", 4],
    ["canada-dr", "canadacentral", "CAD", "standbyServers", 2],
  ];
  const choices = gallery.getByRole("group", { name: "Workload examples" }).getByRole("button");
  await expect(choices).toHaveCount(cases.length + 1);
  for (const [i, [id, region, currency, key, value]] of cases.entries()) {
    await choices.nth(i+1).click();
    await expect(gallery.getByRole("region", { name: "Sample results" })).toHaveCount(0);
    await expect(gallery.getByRole("link", { name: "Open in Ask Meridian" })).toHaveAttribute("href", "/assistant?example=" + id);
    await expect(gallery.getByRole("link", {name: /^Explore the .* architecture/})).toHaveAttribute("href", "/architectures/" + id);
    await gallery.getByText("View plan_workload arguments").click();
    const args = JSON.parse(await gallery.locator("pre code").innerText());
    expect(args).toMatchObject({ architectureId: id, region, currency, quantities: { [key]: value },
      environment: "production", section: "summary" });
    if (id === "ai-rag" || id === "canada-dr") expect(args.secondaryRegion).toBe(id === "ai-rag" ? "eastus" : "canadaeast");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  }

  step("reject unverified totals and recover on the next run without external prices");
  let tested = 0;
  await page.route("**/mcp/public", async route => {
    const body = route.request().postDataJSON();
    if (body.params?.name !== "plan_workload") return route.fallback();
    const a = body.params.arguments;
    const amounts = ["9.99", "0.01"];
    const summary = { quantities: a.quantities, defaultsUsed: [], targets: { secondaryRegion: a.secondaryRegion,
      rtoMinutes: a.rtoMinutes, rpoMinutes: a.rpoMinutes }, componentCount: 2, flowCount: 1, readiness: "blocked",
      blockers: ["Review the failover drill."], steps: [{ stepId: "s1", phase: "Preflight", ownerRole: "Architect" }],
      lines: amounts.map((monthly, i) => ({ lineId: String(i), monthly, upfront: "0", service: "Storage", region: a.region,
        sku: "Hot", meter: "Capacity", status: "priced", asOf: "2026-01-01T00:00:00Z" })),
      pricedSubtotal: "10", totals: { monthly: tested++ ? "10" : "11", annual: "120", upfront: "0" } };
    await route.fulfill({ json: { jsonrpc: "2.0", id: body.id, result: { structuredContent: {
      ...a, summary, executionEnabled: false, coverage: "complete", warnings: [], exclusions: [],
    } } } });
  });
  const run = gallery.getByRole("button", { name: "Run sample plan" });
  await run.click();
  await expect(gallery.getByRole("alert")).toContainText("totals could not be verified");
  await expect(gallery.getByRole("region", { name: "Sample results" })).toHaveCount(0);
  await run.click();
  await expect(gallery.getByRole("status")).toContainText("Monthly estimate · CAD 10.00");
  await expect(gallery.getByRole("status")).toContainText("CAD 120.00 annual");
  await expect(gallery.getByRole("alert")).toHaveCount(0);
  await page.unroute("**/mcp/public");

  step("switch client instructions and check mobile sizing");
  for (const client of ["Visual Studio", "Codex", "Claude Code", "VS Code"]) {
    await page.getByRole("button", { name: client, exact: true }).click();
    await expect(page.locator("section[aria-labelledby=client] pre")).toContainText("https://pricing.azuretools.wiki/mcp/public");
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
  await page.goto("/assistant?example=avd&prompt=ignored");
  await expect(page.locator(".sign-in-gate .btn.primary")).toHaveAttribute("href", "/login?next=%2Fassistant%3Fexample%3Davd");
  await page.goto("/assistant?example=unknown&prompt=ignored");
  await expect(page.locator(".sign-in-gate .btn.primary")).toHaveAttribute("href", "/login?next=%2Fassistant");
  expect(JSON.stringify(pkg)).not.toMatch(/"(recordId|estimateRef|designRef|planRef|readinessRef|customerId|workspaceId)"/);
}
