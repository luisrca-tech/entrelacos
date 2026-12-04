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

/**
 * Hour (Brasília time) of the business day after the dispatch forecast from
 * which a withdrawal still processing counts as late for the couple.
 */
export const WITHDRAWAL_LATE_NOTICE_HOUR = 10;

/**
 * When a withdrawal still processing becomes late: WITHDRAWAL_LATE_NOTICE_HOUR
 * on the first business day after its dispatch date. Pagar.me can take hours
 * to confirm a transfer the bank already credited, so this only lets the
 * couple say the money has not arrived; it never changes the status.
 */
export function withdrawalLateNoticeAt(requestedAt: Date | string): Date {
  const date = nextSettlementDay(
    addCivilDays(withdrawalDispatchDate(requestedAt), 1),
  );
  // São Paulo has kept UTC-03:00 all year since 2019.
  const hour = String(WITHDRAWAL_LATE_NOTICE_HOUR).padStart(2, "0");
  return new Date(`${date}T${hour}:00:00.000-03:00`);
}

/** True once `now` reaches the late threshold of a withdrawal. */
export function isWithdrawalLate(
  requestedAt: Date | string,
  now: Date | number,
): boolean {
  const at = new Date(now).getTime();
  if (!Number.isFinite(at)) throw new RangeError("Current time is invalid");
  return at >= withdrawalLateNoticeAt(requestedAt).getTime();
}
