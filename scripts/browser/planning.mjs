import { expect } from "@playwright/test";

// Use the real session, pricing engine and disposable DB. No seeded prices, no
// external client and no extra registration against the browser suite's limit.
export async function checkPlanning({ page, step }) {
  const button = name => page.getByRole("button", { name, exact: true });
  const title = name => page.getByRole("heading", { name, exact: true });
  const fits = async () => expect(await page.evaluate(() =>
    document.documentElement.scrollWidth <= innerWidth + 1 &&
    [...document.querySelectorAll(".main, .page")].every(node => node.scrollWidth <= node.clientWidth + 1)
  )).toBe(true);

  step("navigate from Calculator estimates to a personal planning draft");
  await page.goto("/estimates");
  await page.getByRole("link", { name: "Ask Meridian", exact: true }).click();
  await expect(page).toHaveURL(/\/assistant$/);
  await expect(title("Ask Meridian")).toBeVisible();
  await page.getByRole("combobox", { name: "Customer", exact: true }).selectOption("personal");
  const prompt = page.getByRole("textbox", { name: "Planning request", exact: true });
  step("open, edit and switch planning examples without running any of them");
  const plans = [];
  const track = request => {
    if (request.method() === "POST" && new URL(request.url()).pathname === "/api/assistant") {
      const name = request.postDataJSON()?.name;
      if (["estimate_calculate", "preview_package", "design_compose", "plan_compose"].includes(name)) plans.push(name);
    }
  };
  page.on("request", track);
  await page.goto("/assistant?example=canada-dr");
  await expect(prompt).toHaveValue(/primary in Canada Central and secondary in Canada East/);
  const examples = page.getByRole("group", { name: "Start with an example" }).getByRole("button");
  await expect(examples).toHaveCount(6);
  for (const example of await examples.all()) {
    await example.click();
    await expect(prompt).toHaveValue(/deployment plan/);
    await expect(prompt).toBeFocused();
  }
  await prompt.fill("Cost an AKS cluster in East US");
  await button("Run agent").click();
  await page.getByRole("combobox", { name: "Choose a workload" }).selectOption("aks-prod");
  await expect(button("Run agent")).toBeEnabled();
  await expect(title("Azure line items")).toHaveCount(0);
  await button("New conversation").click();
  await expect(prompt).toHaveValue("");
  await button("ExpressRoute").click();
  await expect(prompt).toHaveValue(/2 circuits/);
  await fits();
  expect(plans).toHaveLength(0);
  page.off("request", track);
  step("run a conversational ExpressRoute design and refine its sizing");
  // Never log the prompt, customer details, result payload or alert contents.
  const calls = new Map();
  const recordRequest = request => {
    if (request.method() !== "POST" || new URL(request.url()).pathname !== "/api/assistant") return;
    const name = request.postDataJSON()?.name;
    const known = ["customer_resolve", "architecture_get", "estimate_calculate", "preview_package",
      "design_compose", "plan_compose", "artifact_get", "readiness_check"];
    calls.set(request,{tool:known.includes(name) ? name : "other",status:"pending"});
  };
  const recordStatus = response => {
    const call = calls.get(response.request());
    if (call) call.status = response.status();
  };
  page.on("request",recordRequest);
  page.on("response",recordStatus);
  const requestText = "Design ExpressRoute in East US with two circuits, RTO 120 minutes, RPO 15 minutes in USD";
  try {
    // Verify the React-controlled example has been fully replaced on touch
    // devices before submitting. A leftover quantity triggers input review.
    await prompt.clear();
    await expect(button("Run agent")).toBeDisabled();
    await prompt.fill(requestText);
    await expect(prompt).toHaveValue(requestText);
    await button("Run agent").click();
    await expect(title("Azure line items")).toBeVisible({ timeout: 60000 });
    expect([...calls.values()].some(call =>
      ["estimate_calculate","preview_package"].includes(call.tool) && call.status===200)).toBe(true);
  } catch (error) {
    console.error("Planning steps", [...calls.values()], "planner alerts",
      await page.locator("section").filter({has:prompt}).getByRole("alert").count());
    throw error;
  } finally {
    page.off("request",recordRequest);
    page.off("response",recordStatus);
  }
  await expect(page.getByText("2 circuits", { exact: true }).first()).toBeVisible();
  await fits();
  await button("Use one circuit and 1.5 TB outbound.").click();
  await expect(prompt).toHaveValue("Use one circuit and 1.5 TB outbound.");
  await expect(page.getByText("2 circuits", { exact: true }).first()).toBeVisible();
  await prompt.fill("Use one circuit");
  await button("Run agent").click();
  await expect(page.getByText("1 circuit", { exact: true }).first()).toBeVisible();
  await expect(title("Azure line items")).toBeVisible({ timeout: 60000 });
  await expect(button("Run agent")).toBeDisabled();
  await button("What is the first step?").click();
  await expect(prompt).toHaveValue("What is the first step?");
  await button("Run agent").click();
  await expect(prompt).toHaveValue("");
  await expect(title("Azure line items")).toBeVisible();
  await fits();

  step("check the original manual workflow with an explicit customer");
  await page.goto("/assistant");
  await page.getByRole("combobox", { name: "Customer", exact: true }).selectOption("personal");
  await button("Enter manually").click();
  const catalog = page.getByRole("combobox", { name: "Reference architecture" });
  await expect(catalog.locator("option")).toHaveCount(56);
  await catalog.selectOption("expressroute");
  await page.locator('input[name="quantity_circuits"]').fill("2");
  await page.locator('select[name="currency"]').selectOption("USD");
  await page.locator('textarea[name="requirements"]').fill("Test two independent peering sites.");
  await page.locator("summary").filter({ hasText: "Recovery objectives" }).click();
  const region = await page.locator('select[name="region"]').inputValue();
  const recovery = region === "westus" ? "eastus" : "westus";
  await page.locator('select[name="secondaryRegion"]').selectOption(recovery);
  await fits();

  step("generate a provisional estimate, numbered network design and blocked runbook");
  await button("Generate draft").click();
  // An ordinary browser job is offline. A warm cache may resolve Azure prices,
  // but the deliberately missing carrier quotes must keep the total incomplete.
  await expect(title("Azure line items")).toBeVisible({ timeout: 60000 });
  await expect(page.getByText(/^Incomplete estimate\./)).toBeVisible();
  await button("Design").click();
  await expect(title("Traffic and trust boundaries")).toBeVisible();
  await button("Pause flow").click();
  await expect(button("Resume flow")).toBeVisible();
  await page.locator("summary").filter({ hasText: "Written architecture" }).click();
  await expect(page.locator("details[open]").filter({ hasText: "Written architecture" })).toContainText("Test two independent peering sites.");
  await expect(page.locator("details[open]").filter({ hasText: "Written architecture" })).toContainText(recovery);
  await fits();
  await button("Deployment plan").click();
  await expect(title("Readiness checks")).toBeVisible();
  await expect(title("Implementation sequence")).toBeVisible();
  await expect(page.getByText("blocked", { exact: true })).toBeVisible();
  await expect(button("Save approved revision")).toHaveCount(0);

  step("approve a private draft in the portal and save exactly once");
  await button("Prepare private review").click();
  await page.getByRole("link", { name: /Open private review/ }).click();
  await expect(page).toHaveURL(/\/reviews\/[^/?]+$/);
  await expect(title("Decision · pending")).toBeVisible();
  await expect(button("Approve private save")).toBeDisabled();
  await expect(button("Save approved revision")).toHaveCount(0);
  await page.getByRole("checkbox", { name: /I reviewed the versions/ }).check();
  await button("Approve private save").click();
  await expect(title("Decision · approved")).toBeVisible();
  await button("Save approved revision").click();
  await expect(title("Decision · committed")).toBeVisible();
  await expect(button("Save approved revision")).toHaveCount(0);
  await fits();

  step("reopen the same saved planning package from agent activity");
  await page.getByRole("link", { name: "View saved drafts" }).click();
  await expect(title("Activity and saved drafts")).toBeVisible();
  const open = page.getByRole("button", { name: /^Open · v1/ });
  await expect(open).toHaveCount(1);
  await open.click();
  await expect(title("Azure line items")).toBeVisible();
  await button("Design").click();
  await expect(title("Traffic and trust boundaries")).toBeVisible();
  await button("Deployment plan").click();
  await expect(title("Implementation sequence")).toBeVisible();
  await expect(button("Prepare private review")).toHaveCount(0);
  await fits();
}
