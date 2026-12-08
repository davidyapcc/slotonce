import { describe, expect, it } from "vitest";
import { createShopSchema, credentialsSchema } from "./validation";

describe("createShopSchema", () => {
  it("trims and lowercases the slug", () => {
    const parsed = createShopSchema.parse({ name: " Kedai A ", slug: " Kedai-A " });
    expect(parsed).toEqual({ name: "Kedai A", slug: "kedai-a", timezone: "Asia/Kuala_Lumpur" });
  });

  it("rejects a slug the database would reject", () => {
    expect(createShopSchema.safeParse({ name: "Kedai", slug: "no spaces" }).success).toBe(false);
  });
});

describe("credentialsSchema", () => {
  it("requires a real email and an 8+ character password", () => {
    expect(credentialsSchema.safeParse({ email: "nope", password: "12345678" }).success).toBe(false);
    expect(credentialsSchema.safeParse({ email: "a@b.co", password: "short" }).success).toBe(false);
    expect(credentialsSchema.safeParse({ email: "a@b.co", password: "long-enough" }).success).toBe(true);
  });
});
