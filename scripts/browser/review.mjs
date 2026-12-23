import {expect} from "@playwright/test";

async function fits(page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
}

export async function checkReview({page, origin, id, step, adminPassword}) {
  step("email preview and link opt-in");
  const button = name => page.getByRole("button", {name, exact: true});
  const links = async () => (await (await page.request.get("/api/sheets/" + id + "/links")).json()).links;
  const calls = [];
  page.on("request", r => {if (r.url().includes("/email/send")) calls.push(r.method());});
  await page.goto("/s/" + id);
  await page.locator(".sheet-actions summary").click();
  await page.getByRole("menuitem", {name: "Email summary…"}).click();
  const dialog = page.getByRole("dialog", {name: "Email this estimate"});
  await dialog.getByPlaceholder("name@company.com").fill("qa@example.invalid");
  await button("Preview email").click();
  const preview = dialog.getByLabel("Email preview");
  await expect(preview).toHaveValue(/VM draft/);
  await expect(preview).not.toHaveValue(/\/shared\//);
  await expect(button("Send email")).toHaveCount(0);
  await expect(dialog.getByRole("link",{name:"Open mail app"})).toHaveAttribute("href", /^mailto:/);
  expect(await links()).toHaveLength(0);
  await button("Create and include read-only link").click();
  await expect(preview).toHaveValue(/\/shared\//);
  expect(await links()).toHaveLength(1);
  await fits(page);
  await button("Revoke and remove link").click();
  await expect(preview).not.toHaveValue(/\/shared\//);
  expect((await links()).filter(link => !link.revoked)).toHaveLength(0);
  await page.keyboard.press("Escape");
  expect(calls).toEqual([]);

  step("deployment permissions and setup");
  const api = "/api/admin/azure-resources";
  expect((await page.request.get(api)).status()).toBe(403);
  await page.goto("/azure-resources");
  await expect(page).toHaveURL(/\/overview$/);
  step("sign-in after a transient status and submission failure");
  await page.context().clearCookies();
  await page.route("**/api/auth/status", route => route.fulfill({status:503, json:{error:"Unavailable"}}));
  await page.route("**/api/auth/login", route => route.fulfill({status:503, body:"Temporary failure"}), {times:1});
  await page.goto("/login?next=%2Fazure-resources");
  await page.getByRole("tab", {name:"Create account"}).click();
  await expect(page.locator('input[name="organization"]')).toBeVisible();
  await page.getByRole("tab", {name:"Sign in"}).click();
  const username = page.locator('input[name="username"]');
  await username.fill("admin");
  await page.locator('input[name="password"]').fill(adminPassword);
  await page.locator("form.auth-form button[type=submit]").click();
  await expect(page.locator("form.auth-form").getByRole("alert")).toContainText("try again");
  await expect(username).toHaveValue("admin");
  await page.locator("form.auth-form button[type=submit]").click();
  await expect(page).toHaveURL(/\/azure-resources$/);
  step("deployment administrator access");
  const snapshot = await page.request.get(api);
  expect(snapshot.status()).toBe(200);
  const blank = await snapshot.json();
  expect(blank.resources.map(r=>r.status)).toEqual(["unconfigured","unconfigured","unconfigured"]);
  await page.goto("/azure-resources");
  await expect(page.getByRole("heading",{name:"Connect Azure Monitor"})).toBeVisible();
  await fits(page);
  step("deployment hourly readings and missing values");
  await page.route("**/api/admin/azure-resources**", route => route.fulfill({json: {
    ...blank, days: 7, resources: blank.resources.map((r, i) => i ? r : ({
      ...r, status:"partial", name:"demo", portalUrl:"https://portal.azure.com/", message:"One hour missing",
      region:"canadacentral", state:"Ready", sku:"B1",
      metrics:[{label:"Requests", unit:"count", aggregation:"total", value:5,
        trend:[...Array(166).fill(0),5,null]}],
    })),
  }}));
  await button("7 days").click();
  await expect(page.getByText("167 of 168 hours reported")).toBeVisible();
  await page.getByText("Hourly readings",{exact:true}).click();
  const rows = page.getByRole("region",{name:"App Service usage"}).locator("tbody tr");
  await expect(rows).toHaveCount(168);
  await expect(rows.first().locator("td")).toHaveText("No data");
  await expect(rows.last().locator("td")).toHaveText("0");
  await fits(page);

  step("sign in from the cost models section without leaving the homepage");
  const signIn = async () => {
    await page.locator('input[name="username"]').fill("admin");
    await page.locator('input[name="password"]').fill(adminPassword);
    await page.locator("form.auth-form button[type=submit]").click();
    await expect(page.locator(".topbar .account-menu > button")).toBeVisible();
    await expect(page.locator("form.auth-form")).toHaveCount(0);
  };
  await page.context().clearCookies();
  const session = page.waitForResponse(r => r.url().endsWith("/api/auth/session"));
  await page.goto("/#cost-models");
  await session;
  await page.locator(".topbar").getByRole("link", {name: "Sign in", exact: true}).click();
  await expect(page.getByRole("dialog", {name: "Sign in", exact: true})).toBeVisible();
  await signIn();
  await expect(page).toHaveURL(origin + "/#cost-models");
  await expect(page.locator("#cost-models")).toBeVisible();
  await fits(page);

  step("ordinary sign-in opens Home and preserves a direct path to the workspace");
  await page.context().clearCookies();
  await page.goto("/login");
  await signIn();
  await expect(page).toHaveURL(origin + "/");
  await page.locator(".topbar .account-menu > button").click();
  const accountMenu = page.locator(".topbar .account-menu");
  await expect(accountMenu.getByText("Calculator estimates", {exact: true})).toHaveAttribute("href", "/estimates");
  await expect(accountMenu.getByText("Start an estimate", {exact: true})).toHaveAttribute("href", "/studio");
}
