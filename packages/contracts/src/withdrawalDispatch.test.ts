import { describe, expect, it } from "vitest";
import {
  isWithdrawalLate,
  WITHDRAWAL_DISPATCH_CUTOFF_HOUR,
  WITHDRAWAL_LATE_NOTICE_HOUR,
  withdrawalDispatchDate,
  withdrawalLateNoticeAt,
} from "./withdrawalDispatch";

// São Paulo has no daylight saving time since 2019: UTC-03:00 all year.
const saoPaulo = (wallClock: string) => new Date(`${wallClock}-03:00`);

describe("withdrawal dispatch forecast", () => {
  it("cuts off at 15h Brasília time", () => {
    expect(WITHDRAWAL_DISPATCH_CUTOFF_HOUR).toBe(15);
  });

  it.each([
    ["14:59 on a weekday", "2026-12-03T14:59:00.000", "2026-12-03"],
    [
      "15:00:00.000 exactly, still 'até as 15h'",
      "2026-12-03T15:00:00.000",
      "2026-12-03",
    ],
    [
      "15:00:00.001, already after the cutoff",
      "2026-12-03T15:00:00.001",
      "2026-12-04",
    ],
    ["15:01 on a weekday", "2026-12-03T15:01:00.000", "2026-12-04"],
    ["Friday night", "2026-12-04T20:00:00.000", "2026-12-07"],
    ["Saturday morning", "2026-12-05T10:00:00.000", "2026-12-07"],
    [
      "the eve of a holiday after the cutoff",
      "2026-11-19T16:00:00.000",
      "2026-11-23",
    ],
    ["a holiday morning", "2026-11-20T10:00:00.000", "2026-11-23"],
    ["Carnival Monday (Easter based)", "2026-02-16T09:00:00.000", "2026-02-18"],
  ])("sends a request made at %s on the expected day", (_, wallClock, date) => {
    expect(withdrawalDispatchDate(saoPaulo(wallClock))).toBe(date);
  });

  it("uses the São Paulo date, not the UTC one, near midnight", () => {
    // 2026-12-03 23:55 in São Paulo is already 2026-12-04 in UTC.
    const requestedAt = new Date("2026-12-04T02:55:00.000Z");
    expect(withdrawalDispatchDate(requestedAt)).toBe("2026-12-04");
    expect(withdrawalDispatchDate(new Date("2026-12-04T02:55:00.000Z"))).toBe(
      withdrawalDispatchDate(saoPaulo("2026-12-03T23:55:00.000")),
    );
  });

  it("accepts the ISO timestamp the API returns", () => {
    expect(withdrawalDispatchDate("2026-12-04T02:55:00.000Z")).toBe(
      "2026-12-04",
    );
  });

  it("refuses an invalid instant", () => {
    expect(() => withdrawalDispatchDate("not a date")).toThrow(RangeError);
    expect(() => withdrawalDispatchDate(new Date(Number.NaN))).toThrow(
      RangeError,
    );
  });
});

describe("late withdrawal threshold", () => {
  it("starts at 10h Brasília time", () => {
    expect(WITHDRAWAL_LATE_NOTICE_HOUR).toBe(10);
  });

  it("turns late at 10:00 on the business day after a Friday forecast", () => {
    // Requested Friday 04/12 09:00: forecast Friday, late Monday 07/12 10:00.
    const requestedAt = saoPaulo("2026-12-04T09:00:00.000");
    expect(withdrawalLateNoticeAt(requestedAt).toISOString()).toBe(
      saoPaulo("2026-12-07T10:00:00.000").toISOString(),
    );
    expect(
      isWithdrawalLate(requestedAt, saoPaulo("2026-12-07T09:59:59.999")),
    ).toBe(false);
    expect(
      isWithdrawalLate(requestedAt, saoPaulo("2026-12-07T10:00:00.000")),
    ).toBe(true);
  });

  it("is not late over the weekend after the forecast", () => {
    const requestedAt = saoPaulo("2026-12-04T09:00:00.000");
    expect(
      isWithdrawalLate(requestedAt, saoPaulo("2026-12-06T23:00:00.000")),
    ).toBe(false);
  });

  it("skips a holiday right after the forecast date", () => {
    // Forecast Thursday 19/11; Friday 20/11 is a national holiday.
    const requestedAt = saoPaulo("2026-11-19T11:00:00.000");
    expect(withdrawalLateNoticeAt(requestedAt).toISOString()).toBe(
      saoPaulo("2026-11-23T10:00:00.000").toISOString(),
    );
    expect(
      isWithdrawalLate(requestedAt, saoPaulo("2026-11-20T10:00:00.000")),
    ).toBe(false);
  });

  it("counts from the next business day for a request after 15h", () => {
    // Thursday 03/12 16:00 leaves Friday 04/12, so late Monday 07/12 10:00.
    const requestedAt = saoPaulo("2026-12-03T16:00:00.000");
    expect(withdrawalLateNoticeAt(requestedAt).toISOString()).toBe(
      saoPaulo("2026-12-07T10:00:00.000").toISOString(),
    );
    expect(
      isWithdrawalLate(requestedAt, saoPaulo("2026-12-04T10:00:00.000")),
    ).toBe(false);
  });

  it("refuses an invalid instant", () => {
    expect(() => withdrawalLateNoticeAt("not a date")).toThrow(RangeError);
    expect(() =>
      isWithdrawalLate(saoPaulo("2026-12-04T09:00:00.000"), Number.NaN),
    ).toThrow(RangeError);
  });
});
