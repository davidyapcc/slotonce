import { describe, expect, it } from "vitest";
import { isValidSlug, toSlug } from "./slug";

describe("toSlug", () => {
  it("lowercases and hyphenates a shop name", () => {
    expect(toSlug("Kedai Gunting Ali")).toBe("kedai-gunting-ali");
  });

  it("drops punctuation and accents", () => {
    expect(toSlug("  Café  Déjà Vu!!  ")).toBe("cafe-deja-vu");
  });

  it("never ends with a hyphen after trimming to 40 characters", () => {
    const slug = toSlug("a".repeat(39) + " b");
    expect(slug.length).toBeLessThanOrEqual(40);
    expect(slug.endsWith("-")).toBe(false);
  });

  it("produces slugs the database accepts", () => {
    for (const name of ["Kedai Gunting Ali", "Barber 88", "The Fade Room (KL)"]) {
      expect(isValidSlug(toSlug(name))).toBe(true);
    }
  });
});

describe("isValidSlug", () => {
  it.each(["ab", "-abc", "abc-", "ABC", "a b c", "a".repeat(41)])("rejects %j", (slug) => {
    expect(isValidSlug(slug)).toBe(false);
  });

  it.each(["abc", "kedai-a", "barber-88"])("accepts %j", (slug) => {
    expect(isValidSlug(slug)).toBe(true);
  });
});
