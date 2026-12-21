import { expect } from "@playwright/test";

// Composite semitransparent zebra and hover backgrounds over the actual card.
async function contrast(locator, focused = false) {
  await expect(locator).toBeVisible();
  const result = await locator.evaluate((element) => {
    const rgb = color => color.match(/[\d.]+/g).map(Number);
    const layers = [];
    for (let node = element; node; node = node.parentElement) {
      const layer = rgb(getComputedStyle(node).backgroundColor);
      layers.unshift(layer);
      if ((layer[3] ?? 1) === 1) break;
    }
    const background = layers.reduce((base, [r, g, b, alpha = 1]) =>
      [r, g, b].map((v, i) => alpha * v + (1 - alpha) * base[i]), [255, 255, 255]);
    const luminance = channels => channels.slice(0, 3).reduce((sum, v, i) => {
      const c = v / 255;
      return sum + [0.2126, 0.7152, 0.0722][i] * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    }, 0);
    const ratio = color => {
      const a = luminance(rgb(color)), b = luminance(background);
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    };
    const css = getComputedStyle(element);
    return {
      ratio: ratio(css.color), focusRatio: ratio(css.outlineColor),
      focus: element.matches(":focus-visible") && css.outlineStyle !== "none" && parseFloat(css.outlineWidth) >= 2,
    };
  });
  expect(result.ratio, "Text on its rendered background").toBeGreaterThanOrEqual(4.5);
  if (focused) {
    expect(result.focus, "Keyboard focus indicator").toBe(true);
    expect(result.focusRatio).toBeGreaterThanOrEqual(3);
  }
}

async function checkAi(page, origin, step) {
  const rates = {
    "GPT 5 Mini Inpt Glbl 1M Tokens": 0.25,
    "GPT 5 Mini cchd Inpt Glbl 1M Tokens": 0.025,
    "GPT 5 Mini outpt Glbl 1M Tokens": 2,
    "GPT 5 Mini Batch Inpt Glbl 1M Tokens": 0.125,
    "GPT 5 Mini Batch Inpt cchd Glbl 1M Tokens": 0.0125,
    "GPT 5 Mini Batch outpt Glbl 1M Tokens": 1,
    "text-embedding-3-small-glbl Tokens": 0.02,
  };
  const path = "**/api/ai/prices?*";
  // Distinct retail fixtures catch stale results and currency-only relabeling.
  const factors = { "eastus/USD": 1, "canadacentral/CAD": 2, "canadacentral/USD": 1.1, "uksouth/GBP": 0.8 };
  await page.route(path, route => {
    const query = new URL(route.request().url()).searchParams;
    const region = query.get("region"), currency = query.get("currency");
    const factor = factors[region + "/" + currency];
    const prices = Object.fromEntries(Object.entries(rates).map(([key, value]) => [key, value * factor]));
    return route.fulfill({ json: { rates: prices, source: "live", region, currency } });
  });
  await page.goto(origin + "/ai");
  const field = label => page.getByRole("combobox", { name: label, exact: true });
  const monthly = page.locator(".ai-kpis dd").first();
  await expect(monthly).toBeVisible();
  for (const theme of ["light", "dark"]) {
    await page.evaluate(value => document.documentElement.dataset.theme = value, theme);
    await contrast(page.locator(".ai-costs .kicker"));
    await contrast(page.locator(".ai-compare .link-btn").first());
  }
  // Independent reference calculation from the displayed assumptions at fixture rates.
  for (const [preset, input, output, cached, batch, embed] of [
    ["chat", 1500, 400, 30, 0, 0],
    ["rag", 4000, 500, 20, 0, 50],
    ["summarise", 8000, 600, 10, 50, 0],
    ["agent", 12000, 1500, 50, 0, 0],
    ["classify", 600, 60, 0, 30, 0],
    ["chat", 1500, 400, 30, 0, 0],
  ]) {
    await field("What it does").selectOption(preset);
    await expect(field("Requests a day")).toHaveValue("5000");
    await expect(field("Days a month")).toHaveValue("30");
    await expect(field("Prompt size")).toHaveValue(String(input));
    await expect(field("Answer size")).toHaveValue(String(output));
    await expect(field("Prompt served from cache")).toHaveValue(String(cached));
    if (input < 1024) await expect(field("Prompt served from cache")).toBeDisabled();
    else await expect(field("Prompt served from cache")).toBeEnabled();
    await expect(field("Sent through Batch")).toHaveValue(String(batch));
    if (embed) await expect(field("Embedding model")).toHaveValue("embed-3-small");
    else await expect(field("Embedding model")).toHaveCount(0);
    const chat = input * (0.25 * (1 - cached / 100) + 0.025 * cached / 100) + output * 2;
    const total = (chat * (1 - batch / 200) + embed * 0.02) * 5000 * 30 / 1_000_000;
    // A half-cent such as 34.425 must round to 34.43 in the displayed currency.
    const display = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    await expect(monthly).toContainText(display.format(total));
  }
  step("AI regional currency and repricing");
  const region = field("Region"), currency = field("Currency");
  const discount = page.getByRole("textbox", { name: /MACC discount/ });
  const save = page.getByRole("button", { name: "Save quote", exact: true });
  await expect(region).toHaveValue("eastus");
  await expect(currency).toHaveValue("USD");
  await expect(discount).toHaveValue("");
  await field("What it does").selectOption("rag");
  await field("Sent through Batch").selectOption("50");
  // 150,000 requests at 20% prompt caching and 50% Batch, plus embeddings.
  await expect(monthly).toHaveText("USD 204.90");
  await region.selectOption("canadacentral");
  await expect(currency).toHaveValue("CAD");
  await expect(monthly).toHaveText("CAD 409.80");

  step("AI negotiated discount and quote preview");
  await discount.fill("35");
  await expect(monthly).toHaveText("CAD 266.37");
  await expect(page.locator("#ai-discount-note")).toContainText("CAD 143.43");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  await expect(page.locator(".ai-compare .ai-current")).toContainText("CAD 266.37");
  await save.click();
  const dialog = page.getByRole("dialog", { name: "Save AI quote" });
  await expect(dialog).toContainText("35% MACC discount");
  await expect(dialog).toContainText("CAD 266.37");
  await expect(dialog).toContainText("CAD 3,196.44");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await discount.fill("100.01");
  await expect(page.locator("#ai-discount-note")).toHaveAttribute("role", "alert");
  await expect(save).toBeDisabled();
  await discount.clear();
  await expect(save).toBeEnabled();
  await expect(monthly).toHaveText("CAD 409.80");

  step("AI currency override and next region default");
  await currency.selectOption("USD");
  await expect(monthly).toHaveText("USD 225.39");
  await region.selectOption("uksouth");
  await expect(currency).toHaveValue("GBP");
  await expect(monthly).toHaveText("GBP 163.92");

  step("AI missing Batch prices and short prompts");
  delete rates["GPT 5 Mini Batch Inpt Glbl 1M Tokens"];
  await page.reload();
  await expect(monthly).toBeVisible();
  await field("Prompt size").selectOption("600");
  await expect(field("Prompt served from cache")).toHaveValue("0");
  await expect(field("Prompt served from cache")).toBeDisabled();
  await field("What it does").selectOption("classify");
  await expect(page.locator(".ai-costs [role=alert]")).toContainText("GPT-5 mini Batch input");
  await expect(save).toBeDisabled();
  await field("Sent through Batch").selectOption("0");
  await expect(monthly).toHaveText("USD 40.50");
  await expect(save).toBeEnabled();

  step("AI missing embedding prices");
  delete rates["text-embedding-3-small-glbl Tokens"];
  await page.reload();
  await expect(monthly).toBeVisible();
  await field("What it does").selectOption("rag");
  await expect(page.locator(".ai-costs [role=alert]")).toContainText("text-embedding-3-small embeddings");
  await expect(page.locator(".ai-kpis, .ai-bars, .ai-compare")).toHaveCount(0);
  await expect(save).toBeDisabled();
  await page.unroute(path);
}

export async function checkContrast({ page, origin, step }) {
  const created = await page.request.post(origin + "/api/sheets", {
    headers: { Origin: origin }, data: { name: "Contrast fixture" },
  });
  expect(created.ok()).toBe(true);
  await page.goto(origin + "/sheets");
  const links = page.locator(".sheets-list tbody tr .sheet-cell a");
  await expect(links.nth(1)).toBeVisible();
  for (const theme of ["light", "dark"]) {
    await page.evaluate(value => document.documentElement.dataset.theme = value, theme);
    await contrast(page.locator(".page-head .kicker"));
    for (const i of [0, 1]) {
      const link = links.nth(i);
      await page.mouse.move(0, 0);
      await contrast(link);
      await link.hover();
      await contrast(link);
      await link.focus();
      await page.keyboard.press("Tab");
      await page.keyboard.press("Shift+Tab");
      await expect(link).toBeFocused();
      await contrast(link, true);
    }
  }
  await checkAi(page, origin, step);
}
