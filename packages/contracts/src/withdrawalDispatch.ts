import { addCivilDays, nextSettlementDay } from "./settlementCalendar";

/**
 * Bank transfers requested until this hour (Brasília time) on a business day
 * leave the same day; later ones leave on the next business day.
 */
export const WITHDRAWAL_DISPATCH_CUTOFF_HOUR = 15;

const saoPauloWallClock = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Sao_Paulo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

/**
 * The São Paulo civil date (`YYYY-MM-DD`) a withdrawal requested at
 * `requestedAt` is expected to leave for the bank. Informational only: the
 * withdrawal status still comes from the provider.
 *
 * "Até as 15h" includes 15:00:00.000 exactly; one millisecond later is the
 * next business day. A request on a weekend or a national bank holiday goes
 * to the next business day of `settlementCalendar`.
 */
export function withdrawalDispatchDate(requestedAt: Date | string): string {
  const instant = new Date(requestedAt);
  const epoch = instant.getTime();
  if (!Number.isFinite(epoch))
    throw new RangeError("Withdrawal request time is invalid");
  const parts = Object.fromEntries(
    saoPauloWallClock
      .formatToParts(instant)
      .map((part) => [part.type, part.value]),
  );
  const date = `${parts.year}-${parts.month}-${parts.day}`;
  // São Paulo offsets are whole minutes, so the UTC milliseconds are local.
  const afterCutoff =
    Number(parts.hour) * 3_600_000 +
      Number(parts.minute) * 60_000 +
      Number(parts.second) * 1000 +
      (((epoch % 1000) + 1000) % 1000) >
    WITHDRAWAL_DISPATCH_CUTOFF_HOUR * 3_600_000;
  return nextSettlementDay(afterCutoff ? addCivilDays(date, 1) : date);
}
