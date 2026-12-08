import { expect, test } from "@playwright/test";

test("a new owner signs up, creates a shop and sees it listed", async ({ page }) => {
  const id = Date.now().toString(36);
  const email = `owner-${id}@example.test`;

  await page.goto("/login");
  await page.getByRole("button", { name: "New here? Create an account" }).click();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("correct-horse-battery");
  await page.getByRole("button", { name: "Create account" }).click();

  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByText("No shops yet")).toBeVisible();

  await page.getByLabel("Shop name").fill(`Kedai Gunting ${id}`);
  await expect(page.getByLabel("Booking link")).toHaveValue(`kedai-gunting-${id}`);
  await page.getByRole("button", { name: "Create shop" }).click();

  const shop = page.getByRole("listitem").filter({ hasText: `Kedai Gunting ${id}` });
  await expect(shop).toBeVisible();
  await expect(shop).toContainText("owner");
});

test("a taken booking link shows a friendly error", async ({ page }) => {
  const id = Date.now().toString(36);
  await page.goto("/login");
  await page.getByRole("button", { name: "New here? Create an account" }).click();
  await page.getByLabel("Email").fill(`dup-${id}@example.test`);
  await page.getByLabel("Password").fill("correct-horse-battery");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  for (let i = 0; i < 2; i++) {
    await page.getByLabel("Shop name").fill(`Dup ${id}`);
    await page.getByRole("button", { name: "Create shop" }).click();
  }
  await expect(page.getByText("That link is taken. Try another.")).toBeVisible();
});

test("signed-out visitors are sent to sign in", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login$/);
});
