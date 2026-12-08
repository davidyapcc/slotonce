import { expect, test } from "@playwright/test";

test("book and disappear: booking a haircut removes that time for Ali on reload", async ({ page }) => {
  await page.goto("/s/kedai-gunting-demo");
  await expect(page.getByRole("heading", { name: "Kedai Gunting Demo" })).toBeVisible();

  await page
    .getByRole("region", { name: "1. Choose a service" })
    .getByRole("link", { name: /Haircut \(30 min\)/ })
    .click();

  const dateRegion = page.getByRole("region", { name: "2. Choose a date" });
  await expect(dateRegion).toBeVisible();

  // Pick the last day that isn't a Monday (the demo shop is closed Mondays).
  const openDays = dateRegion.getByRole("link").filter({ hasNotText: /^Mon\b/ });
  await openDays.last().click();

  const timeRegion = page.getByRole("region", { name: "3. Choose a time" });
  await expect(timeRegion).toBeVisible();

  const aliGroup = timeRegion.getByRole("group", { name: "Ali" });
  const firstSlot = aliGroup.getByRole("link").first();
  const slotTime = (await firstSlot.textContent())?.trim() ?? "";
  expect(slotTime).not.toBe("");
  await firstSlot.click();

  const detailsRegion = page.getByRole("region", { name: "4. Your details" });
  await expect(detailsRegion).toBeVisible();

  await detailsRegion.getByLabel("Name").fill("Aiman");
  await detailsRegion.getByLabel("Email").fill("aiman@example.test");
  await detailsRegion.getByRole("button", { name: "Confirm booking" }).click();

  await expect(detailsRegion.getByRole("status")).toContainText(`Booked: Haircut with Ali`);

  await page.reload();
  await expect(timeRegion).toBeVisible();
  await expect(aliGroup.getByRole("link", { name: slotTime, exact: true })).toHaveCount(0);
});

test("booking a slot then picking another time shows the form, not a stale confirmation", async ({ page }) => {
  await page.goto("/s/kedai-gunting-demo");

  await page
    .getByRole("region", { name: "1. Choose a service" })
    .getByRole("link", { name: /Haircut \(30 min\)/ })
    .click();

  const dateRegion = page.getByRole("region", { name: "2. Choose a date" });
  const openDays = dateRegion.getByRole("link").filter({ hasNotText: /^Mon\b/ });
  await openDays.last().click();

  const timeRegion = page.getByRole("region", { name: "3. Choose a time" });
  const balaGroup = timeRegion.getByRole("group", { name: "Bala" });
  const firstSlot = balaGroup.getByRole("link").first();
  const firstTime = (await firstSlot.textContent())?.trim() ?? "";
  await firstSlot.click();

  const detailsRegion = page.getByRole("region", { name: "4. Your details" });
  await detailsRegion.getByLabel("Name").fill("Budi");
  await detailsRegion.getByLabel("Email").fill("budi@example.test");
  await detailsRegion.getByRole("button", { name: "Confirm booking" }).click();

  await expect(detailsRegion.getByRole("status")).toContainText("Booked: Haircut with Bala");
  await expect(balaGroup.getByRole("link", { name: firstTime, exact: true })).toHaveCount(0);

  await balaGroup.getByRole("link").first().click();

  await expect(detailsRegion.getByRole("button", { name: "Confirm booking" })).toBeVisible();
  await expect(detailsRegion.getByRole("status")).toHaveCount(0);
});

test("unknown shop shows not-found message", async ({ page }) => {
  await page.goto("/s/no-such-shop");
  await expect(page.getByText("This page could not be found.")).toBeVisible();
});

test("a service with a deposit asks the customer to pay before the booking is confirmed", async ({ page }) => {
  await page.goto("/s/kedai-gunting-demo");
  await page
    .getByRole("region", { name: "1. Choose a service" })
    .getByRole("link", { name: /Haircut \+ beard/ })
    .click();

  const dateRegion = page.getByRole("region", { name: "2. Choose a date" });
  await dateRegion.getByRole("link").filter({ hasNotText: /^Mon\b/ }).last().click();

  const timeRegion = page.getByRole("region", { name: "3. Choose a time" });
  await timeRegion.getByRole("group", { name: "Bala" }).getByRole("link").last().click();

  const detailsRegion = page.getByRole("region", { name: "4. Your details" });
  await expect(detailsRegion).toContainText("deposit holds this slot");
  // Submitting needs Stripe test keys, so the paid flow is covered by the
  // webhook integration test and the manual checklist in the day 3 guide.
  await expect(detailsRegion.getByRole("button", { name: "Pay RM 10 deposit", exact: true })).toBeVisible();
});
