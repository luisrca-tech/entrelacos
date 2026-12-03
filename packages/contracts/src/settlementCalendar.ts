/**
 * Settlement calendar for card payables, on civil `YYYY-MM-DD` dates.
 *
 * A settlement day is Monday to Friday outside the national bank holidays.
 * Assumption to confirm with real payables: Pagar.me follows the national
 * banking (Febraban) calendar, with Ash Wednesday as a settlement day and
 * 31 December closed (no banking hours). Municipal holidays are not modelled;
 * the settlement check keeps a one-day tolerance for them.
 *
 * Frozen per tariff version: stored card settlements are re-validated by
 * recomputing their schedule with this calendar (`readGiftV2Settlement`
 * requires exact equality). Any calendar change needs a new card
 * `tariffVersion`, and the old version must keep reading with the old
 * calendar. `settlementCalendar.golden.test.ts` pins the current one.
 */

const civilDatePattern = /^(\d{4})-(\d{2})-(\d{2})$/;
const dayMs = 86_400_000;

/** Fixed national bank holidays (`MM-DD`), 31/12 included. */
const fixedHolidays = new Set([
  "01-01",
  "04-21",
  "05-01",
  "09-07",
  "10-12",
  "11-02",
  "11-15",
  // Black Awareness Day, national since Law 14.759/2023.
  "11-20",
  "12-25",
  "12-31",
]);

/** Movable holidays as day offsets from Easter Sunday. */
const easterOffsets = [
  -48, // Carnival Monday
  -47, // Carnival Tuesday
  -2, // Good Friday
  60, // Corpus Christi
];

function invalid(): never {
  throw new RangeError("Settlement calendar input is invalid");
}

/** Validates a civil date and returns its UTC-midnight epoch. */
function civilEpoch(date: string): number {
  const match = typeof date === "string" ? civilDatePattern.exec(date) : null;
  if (!match) return invalid();
  const epoch = Date.UTC(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
  );
  if (
    !Number.isFinite(epoch) ||
    new Date(epoch).toISOString().slice(0, 10) !== date
  )
    return invalid();
  return epoch;
}

function civilDate(epoch: number): string {
  return new Date(epoch).toISOString().slice(0, 10);
}

/** Easter Sunday of a Gregorian year (Meeus/Jones/Butcher algorithm). */
export function easterSunday(year: number): string {
  if (!Number.isSafeInteger(year) || year < 1583 || year > 9999)
    return invalid();
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return civilDate(Date.UTC(year, month - 1, day));
}

const movableHolidaysByYear = new Map<number, ReadonlySet<string>>();

function movableHolidays(year: number): ReadonlySet<string> {
  let holidays = movableHolidaysByYear.get(year);
  if (!holidays) {
    const easter = civilEpoch(easterSunday(year));
    holidays = new Set(
      easterOffsets.map((offset) => civilDate(easter + offset * dayMs)),
    );
    movableHolidaysByYear.set(year, holidays);
  }
  return holidays;
}

function isSettlementEpoch(epoch: number): boolean {
  const weekday = new Date(epoch).getUTCDay();
  if (weekday === 0 || weekday === 6) return false;
  const date = civilDate(epoch);
  if (fixedHolidays.has(date.slice(5))) return false;
  return !movableHolidays(new Date(epoch).getUTCFullYear()).has(date);
}

/** True on Monday to Friday outside the national bank holidays. */
export function isSettlementDay(date: string): boolean {
  return isSettlementEpoch(civilEpoch(date));
}

/** `date` itself when it is a settlement day, else the next one. */
export function nextSettlementDay(date: string): string {
  let epoch = civilEpoch(date);
  while (!isSettlementEpoch(epoch)) epoch += dayMs;
  return civilDate(epoch);
}

/**
 * The date `days` settlement days after `date`. A closed start counts from
 * the next settlement day: Saturday + 1 is Monday.
 */
export function addSettlementDays(date: string, days: number): string {
  if (!Number.isSafeInteger(days) || days < 0) return invalid();
  let epoch = civilEpoch(date);
  for (let left = days; left > 0; ) {
    epoch += dayMs;
    if (isSettlementEpoch(epoch)) left -= 1;
  }
  return civilDate(epoch);
}

/** The civil date `days` calendar days after (or before) `date`. */
export function addCivilDays(date: string, days: number): string {
  if (!Number.isSafeInteger(days)) return invalid();
  return civilDate(civilEpoch(date) + days * dayMs);
}

/** Calendar days from `from` to `to` (negative when `to` is earlier). */
export function civilDaysBetween(from: string, to: string): number {
  return Math.round((civilEpoch(to) - civilEpoch(from)) / dayMs);
}
