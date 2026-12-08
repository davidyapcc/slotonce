import { describe, expect, it } from "vitest";
import { formatDate, formatPrice, formatTime, localDate, nextDates } from "./time";

describe("localDate", () => {
  it("uses the shop time zone rather than UTC or server time", () => {
    // 20:00 UTC on 8 Dec is 04:00 on 9 Dec in Kuala Lumpur (UTC+8).
    const instant = new Date("2026-12-08T20:00:00Z");
    expect(localDate(instant, "UTC")).toBe("2026-12-08");
    expect(localDate(instant, "Asia/Kuala_Lumpur")).toBe("2026-12-09");
  });
});

describe("nextDates", () => {
  it("starts from the local date in the shop time zone and rolls across months", () => {
    const instant = new Date("2026-12-08T20:00:00Z");
    expect(nextDates(3, "Asia/Kuala_Lumpur", instant)).toEqual([
      "2026-12-09",
      "2026-12-10",
      "2026-12-11",
    ]);

    const yearEnd = new Date("2026-12-30T16:30:00Z"); // 00:30 on 31 Dec in KL
    expect(nextDates(3, "Asia/Kuala_Lumpur", yearEnd)).toEqual([
      "2026-12-31",
      "2027-01-01",
      "2027-01-02",
    ]);
  });
});

describe("formatTime", () => {
  it("formats an instant in the shop time zone", () => {
    expect(formatTime("2026-12-09T02:00:00Z", "Asia/Kuala_Lumpur")).toBe("10:00 AM");
    expect(formatTime("2026-12-09T06:30:00Z", "Asia/Kuala_Lumpur")).toBe("2:30 PM");
  });
});

describe("formatDate", () => {
  it("formats a YYYY-MM-DD date in the shop time zone", () => {
    expect(formatDate("2026-12-09", "Asia/Kuala_Lumpur")).toBe("Wed, Dec 9");
  });
});

describe("formatPrice", () => {
  it("formats cents as RM", () => {
    expect(formatPrice(3000)).toBe("RM 30");
    expect(formatPrice(4550)).toBe("RM 45.50");
    expect(formatPrice(0)).toBe("RM 0");
  });
});
