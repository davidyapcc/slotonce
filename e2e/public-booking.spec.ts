import { expect, test } from "@playwright/test";

// Uses the demo shop from supabase/seed.sql (closed Mondays).
test("a customer books a haircut, and that time disappears for the next customer", async ({ page }) => {
  await page.goto("/s/kedai-gunting-demo");
  await page.getByRole("link", { name: /^Haircut · 30 min/ }).click();

  // The last open day in the list (the demo shop closes on Mondays). It is
  // days ahead, so every time on it is still in the future.
  const days = page.getByRole("region", { name: "2. Choose a day" }).getByRole("link");
  await days.filter({ hasNotText: /^Mon/ }).last().click();

  const ali = page.getByRole("region", { name: "3. Choose a time" }).locator("div", { has: page.getByRole("heading", { name: "Ali" }) });
  const firstTime = ali.getByRole("link").first();
  const label = await firstTime.innerText();
  await firstTime.click();

  await page.getByLabel("Your name").fill("Aina");
  await page.getByLabel("Email").fill(`aina-${Date.now()}@example.test`);
  await page.getByRole("button", { name: "Confirm booking" }).click();
  await expect(page.getByRole("status")).toContainText("Booked: Haircut with Ali");

  // A fresh visit no longer offers that time with Ali.
  await page.reload();
  await expect(
    page.getByRole("region", { name: "3. Choose a time" })
      .locator("div", { has: page.getByRole("heading", { name: "Ali" }) })
      .getByRole("link", { name: label, exact: true }),
  ).toHaveCount(0);
});

test("an unknown shop shows the not-found page", async ({ page }) => {
  // The page streams, so the status is already 200 when notFound() runs.
  // Next.js marks the page noindex instead.
  await page.goto("/s/no-such-shop");
  await expect(page.getByText("This page could not be found.")).toBeVisible();
  await expect(page.locator('meta[name="robots"][content*="noindex"]').first()).toBeAttached();
});
