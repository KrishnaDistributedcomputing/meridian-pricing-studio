import { expect } from "@playwright/test";

export async function checkRegionalQuote({ page, step }) {
  step("Retail VM pricing • quantity, hours and regional rate");
  await page.goto("/calculator");
  const button = name => page.getByRole("button", { name, exact: true });
  await button("Explore retail prices").click();
  const settings = page.getByRole("group", { name: "Estimate settings", exact: true });
  await settings.getByRole("combobox", { name: "Currency" }).selectOption("USD");

  // This page alone uses fixed test quotes. Hold responses even after abort so
  // a late result really reaches the client. The next navigation resets fetch.
  await page.evaluate(() => {
    const original = window.fetch;
    window.fetch = async (url, init) => {
      if (url !== "/api/calculator/quote") return original(url, init);
      const { currency, drafts: [vm], refresh } = JSON.parse(init.body);
      const amount = { canadacentral: 50, eastus: 60 }[vm.region];
      if (vm.region === "canadaeast" || refresh) {
        await new Promise(resolve => { window.releaseTestQuote = resolve; });
      }
      const valid = currency === "USD" && vm.service === "vm" && vm.quantity === "2" && vm.values.hours === "100";
      const result = !valid ? { error: "Unexpected VM settings" } :
        amount == null ? { error: "Price unavailable" } :
        { quote: { currency, source: "live", fetchedAt: new Date().toISOString(),
          parts: [{ label: "Compute", payg: amount, flexible: true }] } };
      return Response.json({ results: [result] });
    };
  });
  const held = () => page.waitForFunction(() => typeof window.releaseTestQuote === "function");
  const release = () => page.evaluate(async () => {
    window.releaseTestQuote();
    delete window.releaseTestQuote;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });

  await button("Virtual Machines").click();
  const form = page.locator("form[data-cost-section]");
  const region = form.getByRole("combobox", { name: "Region", exact: true });
  const quantity = form.getByRole("combobox", { name: /^Quantity ·/ });
  const hours = form.getByRole("spinbutton", { name: "Custom Hours per month" });
  await region.selectOption("canadacentral");
  await quantity.selectOption("2");
  await form.getByRole("combobox", { name: "Hours per month" }).selectOption("custom");
  await hours.fill("100");
  await button("Add to estimate").click();
  await button("Compare costs").click();
  const comparison = page.getByRole("region", { name: "Purchase option comparison" });
  const line = comparison.getByRole("article").filter({ has: button("Edit line 1") });
  const changeRegion = async value => {
    await button("Edit line 1").click();
    await expect(quantity).toHaveValue("2");
    await expect(hours).toHaveValue("100");
    await region.selectOption(value);
    await button("Save changes").click();
  };
  await expect(line).toContainText("USD 50.00/mo");

  step("Retail VM pricing • no old price while pending or missing");
  await changeRegion("canadaeast");
  await held();
  await expect(line).toContainText("Pricing…");
  await expect(comparison).not.toContainText("USD 50.00");
  await expect(line).not.toContainText("/mo");
  await expect(comparison).toContainText("Looking up Azure retail prices");
  await release();
  await expect(line).toContainText("Price unavailable");
  await expect(comparison).not.toContainText("USD 50.00");
  await expect(line).not.toContainText("/mo");
  await expect(comparison).toContainText("Some services are unpriced");

  step("Retail VM pricing • a valid region clears the missing-rate warning");
  await changeRegion("eastus");
  await expect(line).toContainText("USD 60.00/mo");
  await expect(comparison).not.toContainText("Some services are unpriced");

  step("Retail VM pricing • East US survives a late Canada Central refresh");
  await changeRegion("canadacentral");
  await expect(line).toContainText("USD 50.00/mo");
  await button("Refresh prices").click();
  await held();
  await changeRegion("eastus");
  await expect(line).toContainText("USD 60.00/mo");
  await release();
  await expect(line).toContainText("East US");
  await expect(line).toContainText("USD 60.00/mo");
  await expect(comparison).not.toContainText("Some services are unpriced");
}
