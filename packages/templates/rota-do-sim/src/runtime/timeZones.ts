/** Minutes a zone is ahead of UTC at an instant (summer time included). */
export function zoneOffsetMinutes(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(instant);
  const value = (type: string) =>
    Number(parts.find((part) => part.type === type)?.value);
  const wall = Date.UTC(
    value("year"),
    value("month") - 1,
    value("day"),
    value("hour"),
    value("minute"),
    value("second"),
  );
  const exact = Math.floor(instant.getTime() / 1000) * 1000;
  return Math.round((wall - exact) / 60_000);
}

/** How many minutes `destination` is ahead of `home` at an instant. */
export function zoneDifferenceMinutes(
  instant: Date,
  home: string,
  destination: string,
): number {
  return (
    zoneOffsetMinutes(instant, destination) - zoneOffsetMinutes(instant, home)
  );
}

/** "4 horas a mais", "1h30 a menos" or "mesmo horário". */
export function describeDifference(minutes: number): string {
  if (minutes === 0) return "mesmo horário";
  const direction = minutes > 0 ? "a mais" : "a menos";
  const total = Math.abs(minutes);
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  if (rest) return `${hours}h${String(rest).padStart(2, "0")} ${direction}`;
  return `${hours} ${hours === 1 ? "hora" : "horas"} ${direction}`;
}

/** 24-hour clock in a zone, such as "16:05". */
export function formatClock(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(instant);
}

const LOCAL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

/** The instant at which a zone's wall clock shows `local` (YYYY-MM-DDTHH:mm). */
export function localToUtc(local: string, timeZone: string): Date {
  const match = LOCAL.exec(local);
  if (!match) throw new Error(`Expected YYYY-MM-DDTHH:mm, got ${local}`);
  const [, year, month, day, hour, minute] = match.map(Number);
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  // Two passes settle the offset even next to a summer-time change.
  let instant = guess - zoneOffsetMinutes(new Date(guess), timeZone) * 60_000;
  instant = guess - zoneOffsetMinutes(new Date(instant), timeZone) * 60_000;
  return new Date(instant);
}
