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

async function checkAi(page, origin) {
  let rates = {
    "GPT 5 Mini Inpt Glbl 1M Tokens": 0.25,
    "GPT 5 Mini cchd Inpt Glbl 1M Tokens": 0.025,
    "GPT 5 Mini outpt Glbl 1M Tokens": 2,
    "text-embedding-3-small-glbl Tokens": 0.02,
  };
  const path = "**/api/ai/prices?*";
  await page.route(path, route => route.fulfill({ json: { rates, source: "live", region: "eastus", currency: "USD" } }));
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
    ["classify", 600, 60, 40, 30, 0],
    ["chat", 1500, 400, 30, 0, 0],
  ]) {
    await field("What it does").selectOption(preset);
    await expect(field("Requests a day")).toHaveValue("5000");
    await expect(field("Days a month")).toHaveValue("30");
    await expect(field("Prompt size")).toHaveValue(String(input));
    await expect(field("Answer size")).toHaveValue(String(output));
    await expect(field("Prompt served from cache")).toHaveValue(String(cached));
    await expect(field("Sent through Batch")).toHaveValue(String(batch));
    if (embed) await expect(field("Embedding model")).toHaveValue("embed-3-small");
    else await expect(field("Embedding model")).toHaveCount(0);
    const chat = input * (0.25 * (1 - cached / 100) + 0.025 * cached / 100) + output * 2;
    const total = (chat * (1 - batch / 200) + embed * 0.02) * 5000 * 30 / 1_000_000;
    await expect(monthly).toContainText(total.toFixed(2));
  }
  delete rates["text-embedding-3-small-glbl Tokens"];
  await page.reload();
  await expect(monthly).toBeVisible();
  await field("What it does").selectOption("rag");
  await expect(page.locator(".ai-costs [role=alert]")).toContainText("text-embedding-3-small embeddings");
  await expect(page.locator(".ai-kpis, .ai-bars, .ai-compare")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Save quote", exact: true })).toBeDisabled();
  await page.unroute(path);
}

export async function checkContrast({ page, origin }) {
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
  await checkAi(page, origin);
}
