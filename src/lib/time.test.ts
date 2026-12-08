import { describe, expect, it } from "vitest";
import { formatPrice, localDate, nextDates } from "./time";

describe("localDate", () => {
  it("uses the shop's time zone, not the server's", () => {
    // 20:00 UTC on 8 Dec is already 04:00 on 9 Dec in Kuala Lumpur.
    const instant = new Date("2026-12-08T20:00:00Z");
    expect(localDate(instant, "Asia/Kuala_Lumpur")).toBe("2026-12-09");
    expect(localDate(instant, "UTC")).toBe("2026-12-08");
  });
});

describe("nextDates", () => {
  it("lists consecutive local dates", () => {
    expect(nextDates(new Date("2026-12-31T00:00:00Z"), "Asia/Kuala_Lumpur", 3)).toEqual([
      "2026-12-31",
      "2027-01-01",
      "2027-01-02",
    ]);
  });
});

describe("formatPrice", () => {
  it("formats sen as ringgit", () => {
    expect(formatPrice(4500)).toBe("RM 45.00");
  });
});
