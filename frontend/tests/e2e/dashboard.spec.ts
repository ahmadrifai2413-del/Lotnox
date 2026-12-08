import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("300-hour example teaches the two prices with no backend or wallet", async ({ page }) => {
  const requests: string[] = [];
  const errors: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.origin !== "http://127.0.0.1:3080" || url.pathname.startsWith("/v1/")) requests.push(url.pathname);
  });
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto("/");
  await expect(page.getByRole("heading", { name: /The price of\s*compute\./ })).toBeVisible();
  await page.getByRole("button", { name: "Try the 300-hour example" }).click();
  await expect(page.getByRole("heading", { name: "GPU bill calculator" })).toBeFocused();
  await expect(page.getByRole("button", { name: "GPU bill increase +$240" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Estimated offset $90" })).toBeVisible();
  await expect(page.getByRole("button", { name: "You still pay more +$150" })).toBeVisible();
  await expect(page.getByText("Net result unavailable because fees or funding are unknown.")).toBeVisible();
  await expect(page.getByText("Rental provider price", { exact: true })).toBeVisible();
  await expect(page.getByText("Market reference price", { exact: true }).first()).toBeVisible();
  await page.getByRole("button", { name: "Estimated offset $90" }).click();
  await expect(page.getByText("In this simulation, the position offsets $90 before costs. It follows the market reference price.")).toBeVisible();

  await page.getByLabel("Scenario provider price").fill("4.50");
  await expect(page.getByText("Inputs changed. Calculate to update the amounts above.")).toBeVisible();
  await page.getByRole("button", { name: "Calculate bill" }).click();
  await expect(page.getByRole("button", { name: "GPU bill increase +$300" })).toBeVisible();
  await expect(page.getByRole("button", { name: "You still pay more +$210" })).toBeVisible();
  await page.getByRole("textbox", { name: "GPU hours", exact: true }).fill("1e3");
  await page.getByRole("button", { name: "Calculate bill" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "GPU hours" })).toBeVisible();
  await page.getByRole("button", { name: "Reset example" }).click();
  await expect(page.getByRole("button", { name: "GPU bill increase +$240" })).toBeVisible();
  expect(requests).toEqual([]);
  expect(errors).toEqual([]);
});

test("keyboard can select both tabs and operate the demo wallet without resetting the calculator", async ({ page }) => {
  await page.goto("/");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  await page.getByRole("textbox", { name: "GPU hours", exact: true }).fill("310");

  const perp = page.getByRole("tab", { name: "H100 Perp" });
  const prediction = page.getByRole("tab", { name: "H100 YES/NO" });
  await perp.focus();
  await page.keyboard.press("ArrowRight");
  await expect(prediction).toBeFocused();
  await expect(prediction).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("heading", { name: "Will the average H100 SXM reference price exceed $3.80 per hour?" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Quote unavailable" })).toBeDisabled();

  const wallet = page.getByRole("button", { name: "Connect demo wallet", exact: true });
  await wallet.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(wallet).toBeFocused();
  await wallet.click();
  await page.getByRole("button", { name: "Connect simulation wallet" }).click();
  await page.getByRole("button", { name: "Demo wallet", exact: true }).click();
  await page.getByRole("button", { name: "Disconnect demo wallet" }).click();
  await expect(page.getByRole("textbox", { name: "GPU hours", exact: true })).toHaveValue("310");
  await expect(page.getByRole("link", { name: /explorer/i })).toHaveCount(0);
});

test("compromised reads leave the simulator and prediction usable", async ({ page }) => {
  await page.goto("/?scenario=missing");
  await expect(page.getByText("The mock reference price is unavailable.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Quote unavailable" })).toBeDisabled();
  await page.getByRole("tab", { name: "H100 YES/NO" }).click();
  await expect(page.getByRole("heading", { name: /average H100 SXM/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "GPU bill increase +$240" })).toBeVisible();
  await page.goto("/?scenario=stale");
  await expect(page.getByText("Stale mock feed")).toBeVisible();
  await page.goto("/?scenario=perp-blocked&tab=prediction");
  await expect(page.getByRole("tab", { name: "H100 YES/NO" })).toHaveAttribute("aria-selected", "true");
});

test("viewport, reduced-motion and accessibility checks with screenshot evidence", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });

  for (const width of [360, 768, 1440]) {
    await page.setViewportSize({ width, height: 950 });
    await page.goto("/");
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await expect(page.getByRole("button", { name: "Try the 300-hour example" })).toBeInViewport();
    await expect(page.getByRole("button", { name: "GPU bill increase +$240" })).toBeVisible();
    const motion = await page.locator(".pico").first().evaluate((element) => getComputedStyle(element).transitionDuration);
    expect(motion).toBe("0s");
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    expect(results.violations).toEqual([]);
    await page.screenshot({ path: "evidence/dashboard-" + width + ".png", fullPage: true, animations: "disabled" });
  }

  await page.getByRole("tab", { name: "H100 YES/NO" }).click();
  await page.screenshot({ path: "evidence/prediction-1440.png", fullPage: true, animations: "disabled" });
});
