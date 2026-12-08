/**
 * Returns the YYYY-MM-DD calendar date for `date` in the given IANA `timeZone`.
 * Always pass the shop's time zone so server time never leaks into date math.
 */
export function localDate(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)!.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/**
 * Returns `count` consecutive YYYY-MM-DD dates starting from today in `timeZone`.
 */
export function nextDates(count: number, timeZone: string, from: Date = new Date()): string[] {
  const [year, month, day] = localDate(from, timeZone).split("-").map(Number);
  const dates: string[] = [];

  for (let i = 0; i < count; i++) {
    const d = new Date(Date.UTC(year, month - 1, day + i));
    dates.push(d.toISOString().slice(0, 10));
  }

  return dates;
}

/**
 * Formats an ISO timestamp (or Date) as a local time in `timeZone` (e.g. "10:00 AM").
 */
export function formatTime(iso: string | Date, timeZone: string): string {
  const date = typeof iso === "string" ? new Date(iso) : iso;
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(date);
}

/**
 * Formats a YYYY-MM-DD date string for display in `timeZone` (e.g. "Wed, Dec 9").
 */
export function formatDate(ymd: string, timeZone: string): string {
  // Noon UTC stays on the same calendar date across standard time zones.
  const date = new Date(`${ymd}T12:00:00Z`);
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(date);
}

/**
 * Formats integer cents as Malaysian Ringgit (e.g. 3000 -> "RM 30", 1050 -> "RM 10.50").
 */
export function formatPrice(cents: number): string {
  if (cents % 100 === 0) {
    return `RM ${cents / 100}`;
  }
  return `RM ${(cents / 100).toFixed(2)}`;
}
