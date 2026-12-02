import { describe, expect, it } from "vitest";
import {
  addCivilDays,
  addSettlementDays,
  civilDaysBetween,
  easterSunday,
  isSettlementDay,
  nextSettlementDay,
} from "./settlementCalendar";

describe("settlement calendar", () => {
  it("computes Easter Sunday with the Meeus algorithm", () => {
    expect(easterSunday(2026)).toBe("2026-04-05");
    expect(easterSunday(2027)).toBe("2027-03-28");
    expect(easterSunday(2024)).toBe("2024-03-31");
    expect(easterSunday(2038)).toBe("2038-04-25");
  });

  it("closes on the fixed national bank holidays and on 31 December", () => {
    for (const date of [
      "2026-01-01",
      "2026-04-21",
      "2026-05-01",
      "2026-09-07",
      "2026-10-12",
      "2026-11-02",
      "2026-11-20",
      "2026-12-25",
      "2026-12-31",
      "2027-01-01",
      "2027-11-15",
    ])
      expect(isSettlementDay(date), date).toBe(false);
  });

  it("closes on Carnival Monday and Tuesday, Good Friday and Corpus Christi", () => {
    expect(isSettlementDay("2027-02-08")).toBe(false);
    expect(isSettlementDay("2027-02-09")).toBe(false);
    // Ash Wednesday is assumed to be a settlement day.
    expect(isSettlementDay("2027-02-10")).toBe(true);
    expect(isSettlementDay("2026-04-03")).toBe(false);
    expect(isSettlementDay("2027-03-26")).toBe(false);
    expect(isSettlementDay("2026-06-04")).toBe(false);
    expect(isSettlementDay("2027-05-27")).toBe(false);
  });

  it("closes on weekends and opens on ordinary weekdays", () => {
    expect(isSettlementDay("2026-12-05")).toBe(false);
    expect(isSettlementDay("2026-12-06")).toBe(false);
    expect(isSettlementDay("2026-12-01")).toBe(true);
    expect(isSettlementDay("2026-12-24")).toBe(true);
  });

  it("moves to the next settlement day only when the date is closed", () => {
    expect(nextSettlementDay("2026-12-31")).toBe("2027-01-04");
    expect(nextSettlementDay("2026-12-01")).toBe("2026-12-01");
    expect(nextSettlementDay("2027-02-06")).toBe("2027-02-10");
  });

  it("adds settlement days after the start date", () => {
    expect(addSettlementDays("2026-12-01", 2)).toBe("2026-12-03");
    expect(addSettlementDays("2027-02-05", 2)).toBe("2027-02-11");
    expect(addSettlementDays("2026-12-23", 2)).toBe("2026-12-28");
    expect(addSettlementDays("2026-12-05", 1)).toBe("2026-12-07");
    expect(addSettlementDays("2026-12-06", 0)).toBe("2026-12-06");
  });

  it("adds and subtracts civil days", () => {
    expect(addCivilDays("2026-12-01", 30)).toBe("2026-12-31");
    expect(addCivilDays("2027-01-07", 30)).toBe("2027-02-06");
    expect(civilDaysBetween("2026-12-03", "2027-01-04")).toBe(32);
  });

  it("rejects invalid input with a RangeError", () => {
    expect(() => isSettlementDay("2026-02-30")).toThrow(RangeError);
    expect(() => isSettlementDay("2026-12-1")).toThrow(RangeError);
    expect(() => nextSettlementDay("not-a-date")).toThrow(RangeError);
    expect(() => addSettlementDays("2026-12-01", -1)).toThrow(RangeError);
    expect(() => addSettlementDays("2026-12-01", 1.5)).toThrow(RangeError);
    expect(() => addCivilDays("2026-12-01", Number.NaN)).toThrow(RangeError);
    expect(() => civilDaysBetween("2026-13-01", "2026-12-01")).toThrow(
      RangeError,
    );
    expect(() => easterSunday(1500)).toThrow(RangeError);
  });
});
