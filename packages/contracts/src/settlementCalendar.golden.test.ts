import { describe, expect, it } from "vitest";
import { getGiftV2AnticipationSchedule } from "./giftPricingV2";
import {
  GIFT_PLATFORM_TARIFFS,
  SETTLEMENT_DAYS_TARIFF_VERSIONS,
} from "./giftTariffs";
import { addCivilDays, isSettlementDay } from "./settlementCalendar";

/**
 * Golden calendar of the scheduled card tariff versions (the current one and
 * the settlement-days ones). Stored settlements are re-validated by
 * recomputing their schedule (`readGiftV2Settlement`), so a calendar edit
 * would invalidate every card order of these versions: change the calendar
 * only together with a new tariff version that keeps reading the old ones
 * with this calendar, and then update this test.
 */
describe(`settlement calendar of ${GIFT_PLATFORM_TARIFFS.version}`, () => {
  it("pins the tariff versions this calendar belongs to", () => {
    expect(GIFT_PLATFORM_TARIFFS.version).toBe(
      "pagarme-proposal-2026-12-worst-case-days",
    );
    expect(SETTLEMENT_DAYS_TARIFF_VERSIONS).toEqual([
      "pagarme-proposal-2026-12-settlement-days",
    ]);
  });

  it("closes exactly these weekdays in 2026 and 2027", () => {
    const closedWeekdays: string[] = [];
    for (
      let day = "2026-01-01";
      day <= "2027-12-31";
      day = addCivilDays(day, 1)
    ) {
      const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
      if (weekday !== 0 && weekday !== 6 && !isSettlementDay(day))
        closedWeekdays.push(day);
    }
    expect(closedWeekdays).toEqual([
      "2026-01-01",
      "2026-02-16",
      "2026-02-17",
      "2026-04-03",
      "2026-04-21",
      "2026-05-01",
      "2026-06-04",
      "2026-09-07",
      "2026-10-12",
      "2026-11-02",
      "2026-11-20",
      "2026-12-25",
      "2026-12-31",
      "2027-01-01",
      "2027-02-08",
      "2027-02-09",
      "2027-03-26",
      "2027-04-21",
      "2027-05-27",
      "2027-09-07",
      "2027-10-12",
      "2027-11-02",
      "2027-11-15",
      "2027-12-31",
    ]);
  });

  it.each([
    // 31/12 and 01/01 closed: due on Monday 04/01.
    ["2026-12-01", 1, "2026-12-03", ["2027-01-04"], [32]],
    // Carnival Monday and Tuesday closed: due on Ash Wednesday.
    ["2027-01-07", 1, "2027-01-11", ["2027-02-10"], [30]],
    // 25/12 closed: anticipated on Monday 28/12; due on 22/01.
    ["2026-12-23", 1, "2026-12-28", ["2027-01-22"], [28]],
    [
      "2026-12-01",
      3,
      "2026-12-03",
      ["2027-01-04", "2027-02-01", "2027-03-01"],
      [32, 60, 88],
    ],
  ] as const)(
    "schedules %s in %ix under the settlement-days version",
    (pricedOn, count, anticipatedOn, dueOn, days) => {
      expect(
        getGiftV2AnticipationSchedule(
          pricedOn,
          count,
          "pagarme-proposal-2026-12-settlement-days",
        ),
      ).toEqual({
        pricedOn,
        anticipatedOn,
        dueOn,
        anticipationDays: days,
      });
    },
  );

  it.each([
    // D+1; 04/01 + 1 settlement day.
    ["2026-12-01", 1, "2026-12-02", ["2027-01-05"], [34]],
    // Ash Wednesday + 1 settlement day.
    ["2027-01-07", 1, "2027-01-08", ["2027-02-11"], [34]],
    // 24/12 is open; 22/01 (Friday) + 1 settlement day is Monday 25/01.
    ["2026-12-23", 1, "2026-12-24", ["2027-01-25"], [32]],
    [
      "2026-12-01",
      3,
      "2026-12-02",
      ["2027-01-05", "2027-02-02", "2027-03-02"],
      [34, 62, 90],
    ],
  ] as const)(
    "schedules %s in %ix on the worst-case window of the current version",
    (pricedOn, count, anticipatedOn, dueOn, days) => {
      expect(getGiftV2AnticipationSchedule(pricedOn, count)).toEqual({
        pricedOn,
        anticipatedOn,
        dueOn,
        anticipationDays: days,
      });
    },
  );
});
