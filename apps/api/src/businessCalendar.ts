/**
 * Civil dates and business days in America/Sao_Paulo. A business day is
 * Monday to Friday; holidays are not modelled (callers add tolerance).
 *
 * Unlike `addBusinessDays` in ownerFinanceRepository.ts, which counts UTC
 * days, a capture at 22:19 in Brasília stays on its São Paulo date here.
 */
export const SAO_PAULO_TIME_ZONE = "America/Sao_Paulo";

const civilDatePattern = /^(\d{4})-(\d{2})-(\d{2})$/;
const dayMs = 86_400_000;

const civilFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: SAO_PAULO_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const wallClockFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: SAO_PAULO_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function invalid(): never {
  throw new RangeError("São Paulo calendar input is invalid");
}

/** Validates a `YYYY-MM-DD` civil date and returns its UTC-midnight epoch. */
function civilEpoch(date: string): number {
  const match = civilDatePattern.exec(date);
  if (!match) return invalid();
  const epoch = Date.UTC(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
  );
  if (new Date(epoch).toISOString().slice(0, 10) !== date) return invalid();
  return epoch;
}

/** The São Paulo civil date (`YYYY-MM-DD`) of an instant. */
export function saoPauloCivilDate(instant: Date): string {
  if (!(instant instanceof Date) || !Number.isFinite(instant.getTime()))
    return invalid();
  return civilFormat.format(instant);
}

/**
 * The São Paulo civil date `days` business days after `date` (an instant,
 * read on its São Paulo date, or a `YYYY-MM-DD` civil date). A weekend start
 * counts from the next Monday: Saturday + 1 is Monday.
 */
export function addSaoPauloBusinessDays(
  date: Date | string,
  days: number,
): string {
  if (!Number.isSafeInteger(days) || days < 0) return invalid();
  let epoch = civilEpoch(
    typeof date === "string" ? date : saoPauloCivilDate(date),
  );
  for (let left = days; left > 0; ) {
    epoch += dayMs;
    const weekday = new Date(epoch).getUTCDay();
    if (weekday !== 0 && weekday !== 6) left -= 1;
  }
  return new Date(epoch).toISOString().slice(0, 10);
}

/** The instant of `hour`:00 on a São Paulo civil date. */
export function saoPauloInstant(date: string, hour: number): Date {
  if (!Number.isSafeInteger(hour) || hour < 0 || hour > 23) return invalid();
  const wall = civilEpoch(date) + hour * 3_600_000;
  // Brazil has kept UTC-03:00 all year since 2019; verify and correct by the
  // offset the time zone database reports, should that ever change.
  for (const offsetHours of [3, 2, 4]) {
    const candidate = new Date(wall + offsetHours * 3_600_000);
    const parts = wallClockFormat.format(candidate);
    if (parts === `${date}, ${String(hour).padStart(2, "0")}:00`)
      return candidate;
  }
  return invalid();
}
