/** "2026-12-09" for the given instant, as seen in the shop's time zone. */
export function localDate(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(instant);
}

/** The next `days` local dates starting today in the shop's time zone. */
export function nextDates(now: Date, timeZone: string, days: number): string[] {
  return Array.from({ length: days }, (_, i) => localDate(new Date(now.getTime() + i * 86_400_000), timeZone));
}

export function formatTime(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-MY", { timeZone, hour: "numeric", minute: "2-digit" }).format(new Date(iso));
}

export function formatDate(date: string): string {
  // Noon UTC keeps the calendar date stable in every time zone.
  return new Intl.DateTimeFormat("en-MY", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(
    new Date(`${date}T12:00:00Z`),
  );
}

export function formatPrice(cents: number): string {
  return `RM ${(cents / 100).toFixed(2)}`;
}
