import { describe, expect, it } from "vitest";
import {
  WITHDRAWAL_DISPATCH_CUTOFF_HOUR,
  withdrawalDispatchDate,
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
