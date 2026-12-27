import { expect } from "@playwright/test";

export async function checkGuide({page, origin, step}) {
  step("Guide index, bookmarks and a single vertical scroll area");
  await page.goto("/guide");
  const index = page.getByRole("navigation", { name:"Guide topics" });
  const guide = page.locator("main.guide-visual");
  await expect(index).toBeVisible();
  await expect(index.getByRole("link")).toHaveCount(13);
  await expect(page.locator('a[href="/sheets"]')).toHaveCount(0);
  await expect(page.getByRole("banner")).toContainText("Beta");
  await expect(page.getByRole("banner")).toContainText("Cost Management & Governance");
  expect(await index.locator('a').evaluateAll(links=>links.every(a =>
    document.querySelector(a.hash)?.querySelector("h2")
  ))).toBe(true);
  await index.locator('[href="#refresh"]').click();
  await expect(page).toHaveURL(origin + "/guide#refresh");
  await expect(guide.locator("#refresh-title")).toBeInViewport();
  expect(await page.evaluate(() => {
    const title = document.querySelector("#refresh-title").getBoundingClientRect();
    const header = document.querySelector(".portal-bar").getBoundingClientRect();
    return window.scrollY > 0 && title.top >= header.bottom &&
      document.querySelector(".main").scrollTop === 0 &&
      document.documentElement.scrollWidth <= innerWidth + 1;
  })).toBe(true);
  await guide.locator('#refresh a[href="#source"]').last().click();
  await expect(guide.locator("#source-title")).toBeInViewport();
  await guide.locator('#source a[href="#topics"]').first().click();
  await expect(index).toBeInViewport();
  await index.locator('[href="#commit"]').click();
  await guide.locator('#commit .guide-table-view summary').click();
  await expect(guide.locator('#commit table')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);

  step("follow the service menu from the workspace to About and back to Cost models");
  const viewport = page.viewportSize();
  const phone = viewport.width < 992;
  const workspace = page.getByRole("navigation", {name:"Workspace"});
  if (phone) {
    const openNav = page.getByRole("button", {name:"Open navigation"});
    await openNav.click();
    await expect(page.locator(".main")).toHaveJSProperty("inert", true);
    await page.keyboard.press("Escape");
    await expect(openNav).toBeFocused();
    await openNav.click();
    await page.setViewportSize({width:1024, height:viewport.height});
    await expect(page.locator(".nav-scrim")).toHaveCount(0);
    await expect(page.locator(".main")).toHaveJSProperty("inert", false);
    await expect(workspace).toBeVisible();
    await page.setViewportSize(viewport);
    await openNav.click();
  }
  await expect(workspace.locator('[aria-current="page"]')).toHaveText("Pricing guide");
  await workspace.getByRole("link", {name:"How Meridian works"}).click();
  await expect(page).toHaveURL(origin + "/about#how-it-works");
  const services = page.getByRole("navigation", {name:"Services", exact:true});
  const toggle = page.getByRole("button", {name:"Open menu", exact:true});
  if (phone) {
    await expect(services).toHaveCount(0);
    await toggle.click();
    await expect(services).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(toggle).toBeFocused();
    await page.setViewportSize({width:1024, height:viewport.height});
    await expect(services).toBeVisible();
    await expect(toggle).toBeHidden();
    await page.setViewportSize(viewport);
    await toggle.click();
  } else {
    await page.getByRole("button", {name:"Hide services"}).click();
    await expect(services).toHaveCount(0);
    await page.getByRole("button", {name:"Show services"}).click();
  }
  await expect(services.locator('[aria-current="page"]')).toHaveText("How Meridian works");
  await expect(services.getByRole("link",{name:"Azure Pricing by Service"})).toHaveAttribute("href","/pricing-by-service");
  await expect(services.getByRole("link",{name:"Microsoft Fabric"})).toHaveAttribute("href","/fabric");
  await expect(services.getByRole("link",{name:"AVD costing"})).toHaveAttribute("href","/avd");
  await expect(services.getByRole("link",{name:"AI costs"})).toHaveAttribute("href","/ai");
  await services.getByRole("link",{name:"Cost models"}).click();
  await expect(page).toHaveURL(origin + "/#cost-models");
  await expect(page.locator("#cost-models")).toBeVisible();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  if (phone) await toggle.click();
  await expect(services.locator('[aria-current="page"]')).toHaveText("Cost models");
  await services.getByRole("link", {name:"Home", exact:true}).click();
  await expect(page).toHaveURL(origin + "/");
  if (phone) await toggle.click();
  await expect(services.locator('[aria-current="page"]')).toHaveText("Home");
  await services.getByRole("link",{name:"How Meridian works"}).click();
  await expect(page).toHaveURL(origin + "/about#how-it-works");
  step("browse the public About diagram with reduced motion");
  const topics = page.getByRole("navigation", {name:"About page sections"});
  expect(await topics.getByRole("link").evaluateAll(links =>
    links.length === 4 && links.every(a => document.querySelector(a.hash)?.tagName === "H2")
  )).toBe(true);
  await topics.getByRole("link", {name:"Questions"}).click();
  const firstQuestion = page.locator("main details").first();
  await firstQuestion.locator("summary").click();
  await expect(firstQuestion.locator("p")).toBeVisible();
  await page.getByRole("link", {name:"Back to diagram"}).click();
  const graph = page.locator("#how-it-works");
  const nodes = graph.getByRole("group", {name: "Meridian workflow steps"}).getByRole("button");
  const panel = graph.getByRole("region", {name: "Step details"});
  const button = name => graph.getByRole("button", { name, exact: true });
  const motionStatus = graph.getByText("Reduced motion", {exact:true});
  const stream = graph.locator("svg:visible g[data-route] > path:nth-of-type(2)").first();
  await expect(motionStatus).toBeVisible();
  await expect(stream).toHaveCSS("animation-name", "none");
  await expect(nodes).toHaveCount(7);
  await expect(nodes.first()).toHaveAttribute("aria-pressed", "true");
  expect(await nodes.evaluateAll(items => items.every((el, i) => {
    const a = el.getBoundingClientRect();
    return el.scrollHeight <= el.clientHeight + 2 && a.width >= 44 && a.height >= 44 &&
      items.slice(i + 1).every(other => {
        const b = other.getBoundingClientRect();
        return a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
      });
  }))).toBe(true);
  if (viewport.width < 600) {
    await page.setViewportSize({ width: 320, height: viewport.height });
    const choices = graph.getByRole("group", { name: "Example workload" }).getByRole("button");
    await expect(choices).toHaveCount(6);
    expect(await choices.evaluateAll(items => items.every(el => {
      const rect = el.getBoundingClientRect();
      return rect.left >= 0 && rect.right <= innerWidth && el.scrollWidth <= el.clientWidth + 1 &&
        el.scrollHeight <= el.clientHeight + 1 && rect.height >= 40;
    }))).toBe(true);
    await page.setViewportSize(viewport);
  }
  step("browse and search all eight architecture groups");
  const browse = button("Browse all 55 architectures");
  const library = graph.getByRole("dialog", {name:"Choose an architecture"});
  const filter = library.getByRole("combobox", {name:"Workload group"});
  const search = library.getByRole("searchbox");
  const choices = library.locator("button[data-model]");
  const pricing = graph.getByRole("link",{name:/Walk through costing/});
  await browse.click();
  await expect(choices).toHaveCount(55);
  await expect(filter.locator("option")).toHaveCount(9);
  const ids = await choices.evaluateAll(items => items.map(el=>el.dataset.model));
  expect(new Set(ids).size).toBe(55);
  await filter.selectOption("hybrid");
  await expect(choices).toHaveCount(5);
  await search.fill("express route");
  await expect(choices).toHaveCount(1);
  await search.fill("no such workload");
  await expect(choices).toHaveCount(0);
  await library.getByRole("button",{name:"Clear filters"}).click();
  await expect(choices).toHaveCount(55);
  await search.fill("Windows file services");
  await expect(choices).toHaveCount(1);
  await search.press("Enter");
  await expect(graph.getByRole("group",{name:"Windows file services architecture"})).toBeVisible();
  await nodes.nth(3).click();
  await expect(panel.getByRole("link")).toHaveAttribute("href","/demo?model=file-services#costing");
  await expect(page).toHaveURL(origin + "/about?model=file-services&step=estimate#how-it-works");
  await page.reload();
  await expect(panel.getByRole("link")).toHaveAttribute("href","/demo?model=file-services#costing");
  await graph.getByRole("group",{name:"Supporting services"}).getByRole("button").first().click();
  await expect(graph.getByText("What to cost",{exact:true})).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel).toContainText("Step 4 of 7");
  for (const id of ids) {
    step("open the " + id + " costing walkthrough");
    await browse.click();
    await library.locator('button[data-model="' + id + '"]').click();
    await expect(pricing).toHaveAttribute("href", new RegExp("^/demo[?]model=" + id + "(&.*)?#costing$"));
    await expect(graph.locator('a[href^="/architectures/' + id + '"]').first()).toBeVisible();
    await expect(panel).toContainText("Step 4 of 7");
    expect(await graph.locator("[data-service]").evaluateAll(cards => cards.length >= 3 && cards.every(card =>
      card.scrollHeight <= card.clientHeight + 2 && card.scrollWidth <= card.clientWidth + 2
    ))).toBe(true);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  }
  await browse.click();
  await page.keyboard.press("Escape");
  await expect(browse).toBeFocused();
  await button("ExpressRoute").click();
  await nodes.first().click();
  await expect(pricing).toHaveAttribute("href","/demo?model=expressroute&sample=about&currency=USD#costing");

  step("keep traffic numbering separate from the selected costing step");
  const labels = ["Workload", "Architecture", "Azure rates", "Draft estimate", "Costing sheet", "Upload Excel", "Deployment plan"];
  const slugs = ["workload", "design", "rates", "estimate", "calculator", "baseline", "plan"];
  const current = graph.locator('button[aria-current="step"]');
  for (const [i, name] of labels.entries()) {
    await nodes.nth(i).click();
    await expect(current).toHaveAttribute("data-step", slugs[i]);
    await expect(current.locator("strong")).toHaveText((i + 1) + ". " + name);
    await expect(panel).toContainText("Step " + (i + 1) + " of 7 · " + name);
    await expect(page).toHaveURL(origin + "/about?model=expressroute&step=" + slugs[i] + "#how-it-works");
  }
  await nodes.last().press("ArrowRight");
  await expect(current).toHaveAttribute("data-step", "plan");
  await nodes.nth(3).click();
  await expect(panel.getByRole("heading")).toHaveText("Check the cost breakdown");
  const er = graph.locator("[data-service]");
  expect(await er.evaluateAll(items => items.map(item => item.getAttribute("aria-label").split(".")[0]))).toEqual([
    "Traffic 1", "Traffic 2A", "Traffic 2B", "Traffic 3", "Traffic 4",
  ]);
  await graph.locator('[data-service="b"]').click();
  await expect(graph.getByText("Traffic 2B · East US · USD",{exact:true})).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel).toContainText("Step 4 of 7 · Draft estimate");

  step("About examples replace the service graph and component-specific pricing");
  // Label, planner ID, service count, route count, keyboard route, service, cost, Calculator note.
  const cases = [
    ["ExpressRoute", "expressroute", 5, 5, "b-gateway", "b", "second circuit", "both ExpressRoute circuits"],
    ["Virtual Desktop", "avd", 6, 5, "hosts-broker", "profiles", "2,000 GB of profiles", "Enter 20 hosts"],
    ["Serverless API", "serverless-api", 7, 6, "function-events", "function", "executions, memory", "five million calls"],
    ["Production AKS", "aks-prod", 5, 4, "app-system", "app", "six D8s", "four P30 volumes"],
    ["Enterprise AI", "ai-rag", 5, 4, "retrieval-gpu", "gpu", "in East US in CAD", "4 TB of Hot storage"],
    ["Disaster recovery", "canada-dr", 5, 5, "client-standby", "secondary", "vCores in Canada East", "billable replication traffic"],
  ];
  const stacked = viewport.width <= 1212;
  const inspector = name => graph.getByRole(stacked ? "dialog" : "region", { name });
  const component = inspector("Component details");
  const connection = inspector("Connection details");
  const destination = {
    expressroute: "/architectures/expressroute?sample=about&currency=USD#provider-costs",
    avd: "/pricing-by-service?service=Storage&region=canadacentral&currency=CAD",
    "serverless-api": "/pricing-by-service?service=Functions&region=eastus&currency=USD",
    "aks-prod": "/pricing-by-service?service=Virtual+Machines&region=westeurope&currency=EUR",
    "ai-rag": "/pricing-by-service?service=Virtual+Machines&region=eastus&currency=CAD",
    "canada-dr": "/pricing-by-service?service=SQL+Database&region=canadaeast&currency=CAD",
  };
  await button("Costing steps").click();
  await expect(panel).toBeFocused();
  if (stacked) {
    await panel.getByRole("button", {name: "Back to diagram"}).click();
    await expect(button("ExpressRoute")).toBeFocused();
  }
  await nodes.nth(4).click();
  for (const [label, id, count, routeCount, route, service, cost, note] of cases) {
    step("explore " + label + " while keeping the costing sheet selected");
    await button(label).click();
    const map = graph.getByRole("group", { name: label + " architecture", exact: true });
    await expect(map).toBeVisible();
    await expect(graph.locator("[data-service]")).toHaveCount(count);
    await expect(map.locator('svg:visible [data-route="' + route + '"]')).toHaveCount(1);
    const code = id==="aks-prod" ? "EUR" : ["avd","ai-rag","canada-dr"].includes(id) ? "CAD" : "USD";
    const params = (id==="aks-prod" ? "region=westeurope&" : "")+"sample=about&currency="+code;
    await expect(graph.getByRole("link", {name: "View " + label + " architecture"})).toHaveAttribute("href", "/architectures/" + id + "?" + params);
    await expect(pricing).toHaveAttribute("href", "/demo?model=" + id + "&" + params + "#costing");
    await expect(panel).not.toContainText("What to cost");
    await expect(panel).toContainText(note);
    const services = map.locator("button[data-service]");
    expect(await services.evaluateAll(items => items.every((el, i) => {
      const a = el.getBoundingClientRect();
      return a.left >= 0 && a.right <= innerWidth && el.scrollHeight <= el.clientHeight + 2 &&
        el.scrollWidth <= el.clientWidth + 2 && items.slice(i + 1).every(other => {
          const b = other.getBoundingClientRect();
          return a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
        });
    }))).toBe(true);
    const card = map.locator('[data-service="' + service + '"]');
    await card.click();
    await expect(component).toContainText("What to cost");
    await expect(component).toContainText(cost);
    await expect(component.getByRole("link")).toHaveAttribute("href", destination[id]);
    await component.getByRole("button", {name: /^(To|From) /}).first().click();
    await expect(connection).toContainText("Explore either component");
    await connection.getByRole("button").last().click();
    await expect(component).toContainText("What to cost");
    await page.keyboard.press("Escape");
    await expect(card).toBeFocused();
    await expect(panel).toContainText("Step 5 of 7");

    step("check " + label + " arrow hit areas and keyboard controls");
    // Straight SVG lines can have a zero-width or zero-height bounding box.
    // Check the actual hit target halfway along each rendered path.
    const arrows = map.locator("svg:visible [data-route]");
    await expect(arrows).toHaveCount(routeCount);
    await map.evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }));
    const points = await arrows.evaluateAll(items => items.map(g => {
      const line = g.querySelector("path");
      const p = line.getPointAtLength(line.getTotalLength() / 2).matrixTransform(line.getScreenCTM());
      return { x:p.x, y:p.y, hit:document.elementFromPoint(p.x,p.y)?.closest("[data-route]") === g };
    }));
    expect(points.every(p => p.hit)).toBe(true);
    await page.mouse.click(points[0].x, points[0].y);
    await expect(connection).toContainText("What to cost");
    await connection.getByRole("button", { name: stacked ? "Back to diagram" : "Back to step 5" }).click();
    await expect(arrows.first()).toBeFocused();
    const arrow = map.locator('svg:visible [data-route="' + route + '"]');
    await arrow.press("Enter");
    await expect(connection.getByRole("heading").first()).toHaveText((await arrow.getAttribute("aria-label")).replace(" to ", " → "));
    await page.keyboard.press("Escape");
    await expect(arrow).toBeFocused();
    await expect(panel).toContainText("Build the costing sheet");
    await expect(nodes.nth(4)).toHaveAttribute("aria-pressed", "true");
  }
  step("simulate regional failover and return to normal operation");
  const primary = graph.locator('svg:visible [data-route="client-primary"]');
  const standby = graph.locator('svg:visible [data-route="client-standby"]');
  await expect(standby).toHaveAttribute("data-idle", "true");
  await button("Primary down").click();
  await expect(graph).toContainText("clients use Canada East");
  await expect(primary).toHaveAttribute("data-idle", "true");
  await expect(standby).toHaveAttribute("data-idle", "false");
  await button("Normal operation").click();
  await expect(primary).toHaveAttribute("data-idle", "false");
  await expect(standby).toHaveAttribute("data-idle", "true");

  step("move from a retail draft to the customer costing sheet and Excel upload");
  await button("ExpressRoute").click();
  await nodes.nth(3).click();
  await expect(panel).toContainText("customer costing sheet");
  await panel.getByRole("button", {name: "Build costing sheet"}).click();
  await expect(panel).toContainText("Add both ExpressRoute circuits");
  await panel.getByRole("button", {name:"Back", exact:true}).click();
  await expect(panel).toContainText("carrier charges");
  await button("Virtual Desktop").click();
  await expect(panel).toContainText("Canada Central");
  await expect(panel).toContainText("20 hosts");
  await nodes.nth(3).press("ArrowRight");
  await expect(nodes.nth(4)).toBeFocused();
  await expect(panel.getByRole("link")).toHaveAttribute("href", "https://azure.microsoft.com/en-us/pricing/calculator/");
  await expect(panel).toContainText("Enter 20 hosts in Canada Central");
  await expect(panel.getByRole("link")).toHaveAttribute("target","_blank");
  await panel.getByRole("button", { name: /Upload Excel/ }).click();
  await expect(panel).toContainText("Save costing sheet");
  await expect(panel).toContainText("fresh workbook");
  await expect(panel.getByRole("link")).toHaveAttribute("href", "/estimates");
  await panel.getByRole("button", { name: /See plan/ }).click();
  await expect(panel).toContainText("rollback");
  await expect(panel.getByRole("link")).toHaveAttribute("href", "/assistant?example=avd");
  await panel.getByRole("button", { name: /Start over/ }).click();
  await expect(nodes.first()).toHaveAttribute("aria-pressed", "true");
  await button("Serverless API").click();
  await expect(panel).toContainText("five million");
  await nodes.nth(1).click();
  await expect(panel.getByRole("link")).toHaveAttribute("href", "/architectures/serverless-api?sample=about&currency=USD");
  await nodes.nth(2).click();
  await expect(panel).toContainText("Retail Prices API");
  await expect(panel.getByRole("link")).toHaveAttribute("href", "/pricing-by-service?service=Functions&region=eastus&currency=USD");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);

  step("toggle animation and open a preselected public example without running it");
  // On phones selecting a step reveals its detail panel below the diagram.
  // Return to the toolbar to test an OS preference change while it is visible.
  await motionStatus.scrollIntoViewIfNeeded();
  await page.emulateMedia({reducedMotion: "no-preference"});
  await expect(motionStatus).toBeHidden();
  await expect(button("Pause flow")).toBeVisible();
  await expect(stream).not.toHaveCSS("animation-name", "none");
  await button("Pause flow").click();
  await expect(stream).toHaveCSS("animation-play-state", "paused");
  await button("Resume flow").click();
  await expect(stream).toHaveCSS("animation-play-state", "running");
  await page.emulateMedia({reducedMotion: "reduce"});
  await expect(motionStatus).toBeVisible();
  await expect(stream).toHaveCSS("animation-name", "none");
  await nodes.nth(3).click();
  await panel.getByRole("link").click();
  await expect(page).toHaveURL(origin + "/agents?example=serverless-api#examples");
  await expect(page.getByRole("group", {name: "Workload examples"}).getByRole("button", {name: "Serverless API"})).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("region", {name:"Sample results"})).toHaveCount(0);
}
