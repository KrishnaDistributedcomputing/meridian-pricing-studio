import { expect } from "@playwright/test";
import { checkMotion } from "./flow.mjs";

export async function checkArchitecture({page, step}) {
  step("Selected architecture and its operating controls");
  await page.route("**/api/cost-models?batch=*", route => route.fulfill({json: {results: []}}));
  await page.goto("/architectures");
  const library = page.locator('section[aria-label="Architecture cost model"] figure');
  const explore = library.locator("figcaption").getByRole("link", {name:/Explore this architecture and its operating controls/});
  await expect(library.locator("[data-flow-from]").first()).toBeAttached();
  await expect(explore).toHaveAttribute("href", "/architectures/private-app#operations");
  const choice = page.getByLabel("Select architecture", {exact:true});
  if (await choice.isVisible()) await choice.selectOption("canada-dr");
  else await page.locator('[data-design="canada-dr"]').click();
  await expect(explore).toHaveAttribute("href", "/architectures/canada-dr#operations");
  await expect(library.locator('[data-component="0"]')).toContainText("Central app");
  const regional = library.locator('details[data-net-hop="3"]');
  await expect(regional.locator("summary")).toContainText("Regional boundary");
  await regional.locator("summary").click();
  await expect(regional).toHaveJSProperty("open", true);
  await expect(regional.getByText("Validation", {exact:true})).toBeVisible();
  await library.getByRole("button", {name:"Traffic flow", exact:true}).click();
  await expect(library).toContainText("1 · Start");
  await expect(library.locator("ol > li").last()).toContainText("4 · End");
  await expect(explore).toHaveAttribute("href", "/architectures/canada-dr#operations");
  const filter = page.getByRole("searchbox", {name:"Search designs or services"});
  await filter.fill("no-such-design");
  await expect(page.getByRole("link", {name:/Explore this architecture/})).toHaveCount(0);
  await filter.fill("serverless-api");
  await expect(explore).toHaveAttribute("href", "/architectures/serverless-api#operations");
  await expect(library.locator('[data-component="1"]')).toContainText("3 / 5");
  await library.getByRole("button", {name:"Traffic flow", exact:true}).click();
  const visits = library.locator("ol > li");
  await expect(visits).toHaveCount(5);
  await expect(visits.nth(3)).toContainText("5 · Return");
  await expect(visits.nth(3).locator("button")).toHaveCount(0);
  await expect(visits.last()).toContainText("6 · End");
  await explore.click();
  await expect(page).toHaveURL(/\/architectures\/serverless-api#operations$/);

  step("Architecture request, database response and publication");
  const map = page.locator("figure:has([data-ops-view])");
  const view = name => map.locator('[data-ops-view="' + name + '"]');
  await expect(view("full")).toHaveAttribute("aria-pressed", "true");
  await expect(map.locator('[data-ops-node="source"]')).toContainText("1 · Start");
  await expect(map.locator('[data-ops-node="cost-2"]')).toContainText("6 · End");
  await expect(map.locator('[data-ops-node^="cost-"]')).toHaveCount(6);
  const links = map.locator("[data-flow-from]");
  await expect(links).toHaveCount(5);
  expect(await links.evaluateAll(items => items.map(el => [el.dataset.flowFrom, el.dataset.flowTo]))).toEqual([
    ["source", "cost-0"], ["cost-0", "cost-1"], ["cost-1", "cost-3"], ["cost-3", "return-3"], ["return-3", "cost-2"],
  ]);
  await map.getByRole("button", {name:"Play operations flow"}).click();
  await checkMotion(links);
  const network = map.locator("[data-network-map]");
  await expect(network.locator("details[data-net-hop]")).toHaveCount(8);
  const update = network.locator("[data-reference-update]");
  await expect(update.locator("details")).toHaveCount(3);
  await expect(update.locator('a[href^="https://learn.microsoft.com/"]')).toContainText("Transactional outbox");
  await expect(update.getByRole("link", { name:/Compare control costs/ })).toHaveAttribute("href","#control-plan");
  await expect(page.locator("#reference-design")).toContainText("Recover interrupted event publication");
  await expect(page.locator("#control-plan button")).toBeDisabled();
  await expect(network.locator('[data-signal="Logging"]')).toContainText("Log Analytics workspace");
  await expect(network.locator('[data-signal="Monitoring"]')).toContainText("Azure Monitor action group");
  await checkMotion(network.locator("[data-network-arrow]"));
  const security = map.locator("[data-protects]");
  await expect(security).toHaveCount(3);
  await checkMotion(security.locator("svg"));
  await map.locator('[data-ops-node="cost-1"]').click();
  await expect(page.getByRole("dialog")).toContainText("Authenticated backend call");
  await page.keyboard.press("Escape");
  await view("workload").click();
  await expect(map).toContainText("Durable data");
  await expect(map).toContainText("Azure Functions → Blob Storage");
  step("Architecture identity checks and recovery");
  await view("security").click();
  await expect(map).toContainText("Audit and response");
  await expect(network.locator("details[data-net-hop]")).toHaveCount(8);
  await expect(network.locator("[data-signal]")).toHaveCount(0);
  await checkMotion(security.locator("svg"));
  for (const gate of await security.all()) {
    await gate.click();
    await expect(page.getByRole("dialog")).toContainText("Enforcement point");
    await page.keyboard.press("Escape");
  }
  for (const name of ["audit", "governance", "recovery"]) {
    await view(name).click();
    await expect(view(name)).toHaveAttribute("aria-pressed", "true");
    if (name === "audit") {
      await expect(network.locator("[data-net-hop]")).toHaveCount(0);
      await expect(network.locator("[data-signal]")).toHaveCount(2);
    }
    await checkMotion(links);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);

  step("ExpressRoute paths, BGP and peering site failure");
  await page.goto("/architectures/expressroute#expressroute-connection");
  const er = page.locator("#expressroute-connection");
  const button = name => er.getByRole("button", { name, exact: true });
  const paths = er.locator("svg:visible [data-flow-path]");
  await expect(er.locator("[data-er-status]")).toContainText("Both links active");
  await expect(paths).toHaveCount(5);
  const request = await paths.evaluateAll(nodes => nodes.map(node => node.getAttribute("d")));
  await button("Blob response").click();
  await expect(er).toContainText("HTTPS response");
  await expect(paths).toHaveCount(5);
  expect(await paths.evaluateAll(nodes => nodes.map(node => node.getAttribute("d")))).not.toEqual(request);
  await button("BGP exchange").click();
  await expect(paths).toHaveCount(4);
  await button("Link A down").click();
  await expect(paths).toHaveCount(2);
  await expect(er.locator("[data-er-status]")).toContainText("Link B carries traffic");
  await button("Site 1 down").click();
  await expect(er.locator("[data-er-status]")).toContainText("Site 1 isolated");
  await expect(paths).toHaveCount(0);
  await button("Restore links").click();
  await expect(paths).toHaveCount(4);
  await expect(page.locator("#scenario select option")).toHaveCount(4);
  await expect(page.locator("#provider-costs button")).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
}
