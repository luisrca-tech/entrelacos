import { describe, expect, it } from "vitest";
import {
  getGiftV2AnticipationSchedule,
  getGiftV2CoupleSplitCents,
  quoteGiftV2,
} from "./giftPricingV2";
import {
  GIFT_PLATFORM_TARIFFS,
  LEGACY_TARIFF_VERSIONS,
  SETTLEMENT_DAYS_TARIFF_VERSIONS,
} from "./giftTariffs";
import { addCivilDays, civilDaysBetween } from "./settlementCalendar";

const legacyVersion = "pagarme-proposal-2026-11";
const settlementDaysVersion = "pagarme-proposal-2026-12-settlement-days";
const currentVersion = "pagarme-proposal-2026-12-worst-case-days";

/** n integer installments with the remainder on the first or the last. */
function splitInstallments(
  total: number,
  count: number,
  remainderOnFirst: boolean,
): number[] {
  const base = Math.floor(total / count);
  const remainder = total - base * count;
  const remainderIndex = remainderOnFirst ? 0 : count - 1;
  return Array.from({ length: count }, (_, index) =>
    index === remainderIndex ? base + remainder : base,
  );
}

/**
 * Lowest couple net over both remainder conventions when Pagar.me charges
 * ceil(c_i · 2.72% · days_i / 30) per installment.
 */
function coupleNet(couple: number, days: readonly number[]): number {
  const m = BigInt(GIFT_PLATFORM_TARIFFS.anticipationMonthlyBasisPoints);
  let lowest = Number.POSITIVE_INFINITY;
  for (const remainderOnFirst of [true, false]) {
    const parts = splitInstallments(couple, days.length, remainderOnFirst);
    let net = BigInt(couple);
    for (const [index, part] of parts.entries())
      net -= (BigInt(part) * m * BigInt(days[index]) + 299_999n) / 300_000n;
    lowest = Math.min(lowest, Number(net));
  }
  return lowest;
}

describe("worst-case anticipation days tariff version", () => {
  it("is the current version; the settlement-days and legacy versions stay readable", () => {
    expect(GIFT_PLATFORM_TARIFFS.version).toBe(currentVersion);
    expect(SETTLEMENT_DAYS_TARIFF_VERSIONS).toEqual([settlementDaysVersion]);
    expect(LEGACY_TARIFF_VERSIONS).toEqual([legacyVersion]);
    expect(() =>
      quoteGiftV2(1000, "CREDIT_CARD", 1, undefined, "pagarme-unknown"),
    ).toThrow(RangeError);
  });

  it("prices 1x on 2026-12-01 over D+1 to one settlement day past the due date", () => {
    // D+1 = 2026-12-02; due 31/12 (closed) → 04/01, + 1 settlement day.
    expect(getGiftV2AnticipationSchedule("2026-12-01", 1)).toEqual({
      pricedOn: "2026-12-01",
      anticipatedOn: "2026-12-02",
      dueOn: ["2027-01-05"],
      anticipationDays: [34],
    });
    const couple = getGiftV2CoupleSplitCents(1000, "CREDIT_CARD", 1, {
      pricedOn: "2026-12-01",
    });
    expect(couple).toBe(1032);
    // The real settlement: anticipated on 03/12, original date 04/01.
    expect(coupleNet(couple, [32])).toBeGreaterThanOrEqual(1000);
    expect(coupleNet(couple, [34])).toBeGreaterThanOrEqual(1000);
  });

  it("documents the legacy 1x charge of 2026-12-01 that netted the couple 997", () => {
    const couple = getGiftV2CoupleSplitCents(
      1000,
      "CREDIT_CARD",
      1,
      { pricedOn: "2026-12-01" },
      legacyVersion,
    );
    expect(couple).toBe(1027);
    // Pagar.me charged an anticipation fee of 30 for 32 real days.
    expect(couple - 30).toBe(997);
    expect(coupleNet(couple, [32])).toBe(997);
  });

  it("covers the real 2x charge of 2026-12-02 with margin", () => {
    // The settlement-days version priced it at C = 1043 on [31, 59] and
    // Pagar.me charged 15 + 28 = 43: zero margin.
    expect(
      getGiftV2CoupleSplitCents(
        1000,
        "CREDIT_CARD",
        2,
        { pricedOn: "2026-12-02" },
        settlementDaysVersion,
      ),
    ).toBe(1043);
    expect(
      getGiftV2AnticipationSchedule("2026-12-02", 2, settlementDaysVersion)
        .anticipationDays,
    ).toEqual([31, 59]);
    const schedule = getGiftV2AnticipationSchedule("2026-12-02", 2);
    expect(schedule).toEqual({
      pricedOn: "2026-12-02",
      anticipatedOn: "2026-12-03",
      dueOn: ["2027-01-05", "2027-02-02"],
      anticipationDays: [33, 61],
    });
    const couple = getGiftV2CoupleSplitCents(1000, "CREDIT_CARD", 2, {
      pricedOn: "2026-12-02",
    });
    expect(couple).toBe(1045);
    expect(coupleNet(couple, [32, 59])).toBeGreaterThanOrEqual(1000);
    expect(coupleNet(couple, [33, 60])).toBeGreaterThanOrEqual(1000);
  });

  it("nets the couple the gift on the worst-case days, 1x–6x, every day of 2026 and the 2027 year end", () => {
    const amounts = [500, 1000, 1234, 5000, 25_000, 100_000];
    const violations: string[] = [];
    let checked = 0;
    for (
      let pricedOn = "2026-01-01";
      pricedOn <= "2027-01-10";
      pricedOn = addCivilDays(pricedOn, 1)
    )
      for (let count = 1; count <= 6; count++) {
        const worst = getGiftV2AnticipationSchedule(
          pricedOn,
          count,
        ).anticipationDays;
        const predicted = getGiftV2AnticipationSchedule(
          pricedOn,
          count,
          settlementDaysVersion,
        );
        // The real days of the prediction (before its 30·i − 2 floor), plus
        // the day the 2x real charge slipped.
        const slipped = predicted.dueOn.map(
          (due) => civilDaysBetween(predicted.anticipatedOn, due) + 1,
        );
        if (worst.some((day, index) => day < slipped[index]))
          violations.push(`${pricedOn} ${count}x: window below predicted + 1`);
        for (const nominal of amounts) {
          const couple = getGiftV2CoupleSplitCents(
            nominal,
            "CREDIT_CARD",
            count,
            { pricedOn },
          );
          for (const days of [worst, slipped])
            if (coupleNet(couple, days) < nominal)
              violations.push(
                `${nominal} ${count}x ${pricedOn} [${days}]: couple nets below the gift`,
              );
          checked++;
        }
      }
    expect(violations.slice(0, 20)).toEqual([]);
    expect(checked).toBe(375 * 6 * amounts.length);
  }, 30_000);
});
