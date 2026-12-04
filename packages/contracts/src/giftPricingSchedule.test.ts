import { describe, expect, it } from "vitest";
import {
  type GiftV2Quote,
  getGiftV2AnticipationSchedule,
  getGiftV2CoupleSplitCents,
  getGiftV2TotalCents,
  quoteGiftV2,
} from "./giftPricingV2";
import { GIFT_PLATFORM_TARIFFS } from "./giftTariffs";
import { addCivilDays } from "./settlementCalendar";

/**
 * Worked examples of the spec (ceiling rounding), with the real settlement
 * calendar, under the settlement-days version (stored quotes of it must keep
 * re-validating unchanged): anticipation on D+2 settlement days, installment
 * i due on the next settlement day on or after D + 30·i, days floored at
 * 30·i − 2. The current version is covered by `giftPricingWorstCase.test.ts`.
 */
const settlementDaysVersion = "pagarme-proposal-2026-12-settlement-days";

const examples = [
  {
    label: "R$ 10, 1x, Tuesday 2026-12-01 (31/12 closed → 04/01)",
    nominal: 1000,
    count: 1,
    pricedOn: "2026-12-01",
    anticipatedOn: "2026-12-03",
    days: [32],
    couple: 1030,
    total: 1184,
  },
  {
    label: "R$ 10, 1x, 2026-12-02 (01/01 closed → 04/01)",
    nominal: 1000,
    count: 1,
    pricedOn: "2026-12-02",
    anticipatedOn: "2026-12-04",
    days: [31],
    couple: 1029,
    total: 1183,
  },
  {
    label: "R$ 10, 1x, 2027-01-07 (Carnival → 10/02)",
    nominal: 1000,
    count: 1,
    pricedOn: "2027-01-07",
    anticipatedOn: "2027-01-11",
    days: [30],
    couple: 1028,
    total: 1182,
  },
  {
    label: "R$ 10, 1x, Friday 2027-01-15 (27 real days → floor 28)",
    nominal: 1000,
    count: 1,
    pricedOn: "2027-01-15",
    anticipatedOn: "2027-01-19",
    days: [28],
    couple: 1027,
    total: 1180,
  },
  {
    label: "R$ 120, 6x, 2026-12-01",
    nominal: 12000,
    count: 6,
    pricedOn: "2026-12-01",
    anticipatedOn: "2026-12-03",
    days: [32, 60, 88, 118, 148, 179],
    // Closed form 13252; the per-installment rounding guard adds 4 cents.
    couple: 13256,
    total: 14262,
  },
] as const;

describe("card pricing on the real settlement schedule", () => {
  it("prices R$ 10 in 1x on 2026-12-01 at C = 1030 and G = 1184, and at 1027/1180 without a schedule", () => {
    const priced = quoteGiftV2(
      1000,
      "CREDIT_CARD",
      1,
      { pricedOn: "2026-12-01" },
      settlementDaysVersion,
    );
    expect(priced.coupleSplitCents).toBe(1030);
    expect(priced.totalCents).toBe(1184);
    const reference = quoteGiftV2(1000, "CREDIT_CARD", 1);
    expect(reference.coupleSplitCents).toBe(1027);
    expect(reference.totalCents).toBe(1180);
  });

  it.each(examples)("$label", (example) => {
    const schedule = { pricedOn: example.pricedOn };
    expect(
      getGiftV2AnticipationSchedule(
        example.pricedOn,
        example.count,
        settlementDaysVersion,
      ),
    ).toMatchObject({
      anticipatedOn: example.anticipatedOn,
      anticipationDays: example.days,
    });
    const quote = quoteGiftV2(
      example.nominal,
      "CREDIT_CARD",
      example.count,
      schedule,
      settlementDaysVersion,
    );
    expect(quote.coupleSplitCents).toBe(example.couple);
    expect(quote.totalCents).toBe(example.total);
    expect(quote.anticipationCents).toBe(example.couple - example.nominal);
    expect(quote.installmentCents.reduce((a, b) => a + b, 0)).toBe(
      example.total,
    );
    expect(
      getGiftV2CoupleSplitCents(
        example.nominal,
        "CREDIT_CARD",
        example.count,
        schedule,
        settlementDaysVersion,
      ),
    ).toBe(example.couple);
    expect(
      getGiftV2TotalCents(
        example.nominal,
        "CREDIT_CARD",
        example.count,
        schedule,
        settlementDaysVersion,
      ),
    ).toBe(example.total);
  });

  it("checks the 1x 2026-12-01 case against the real settlement", () => {
    const quote = quoteGiftV2(
      1000,
      "CREDIT_CARD",
      1,
      { pricedOn: "2026-12-01" },
      settlementDaysVersion,
    );
    const m = GIFT_PLATFORM_TARIFFS.anticipationMonthlyBasisPoints;
    // Couple: 1030 − round(1030 · 2.72% · 32/30) = 1030 − 30 = 1000.
    const coupleAnticipation = Math.round(
      (quote.coupleSplitCents * m * 32) / 300_000,
    );
    expect(quote.coupleSplitCents - coupleAnticipation).toBe(1000);
    // Platform: P = G − C = 154; 154 − MDR 31 − anticipation 4 − fixed 99.
    const platform = quote.totalCents - quote.coupleSplitCents;
    const mdr = Math.round(
      (quote.totalCents * GIFT_PLATFORM_TARIFFS.card.mdrBasisPoints[1]) /
        10_000,
    );
    const platformAnticipation = Math.round((platform * m * 32) / 300_000);
    expect(platform - mdr - platformAnticipation - 99).toBe(
      quote.commissionCents,
    );
  });

  it("leaves Pix untouched by a schedule", () => {
    expect(quoteGiftV2(1000, "PIX", 1, { pricedOn: "2026-12-01" })).toEqual(
      quoteGiftV2(1000, "PIX", 1),
    );
  });

  it("rejects an invalid priced-on date", () => {
    expect(() =>
      quoteGiftV2(1000, "CREDIT_CARD", 1, { pricedOn: "2026-02-30" }),
    ).toThrow(RangeError);
    expect(() => getGiftV2AnticipationSchedule("2026-12-01", 7)).toThrow(
      RangeError,
    );
  });
});

/** n integer installments with the remainder on the first or the last. */
function splitInstallments(
  total: number,
  count: number,
  remainderOn: "first" | "last",
): number[] {
  const base = Math.floor(total / count);
  const remainder = total - base * count;
  return Array.from({ length: count }, (_, index) =>
    index === (remainderOn === "first" ? 0 : count - 1)
      ? base + remainder
      : base,
  );
}

function ceilDivision(numerator: bigint, denominator: bigint): bigint {
  return (numerator + denominator - 1n) / denominator;
}

function halfUpDivision(numerator: bigint, denominator: bigint): bigint {
  return (2n * numerator + denominator) / (2n * denominator);
}

/**
 * Independent model of the Pagar.me settlement: couple anticipation fee per
 * installment rounded up; platform MDR and anticipation (net of the MDR)
 * per installment rounded half-up; card fixed fee off the payables.
 */
function modeledNets(
  total: number,
  couple: number,
  anticipationDays: readonly number[],
): [string, { couple: number; platform: number }][] {
  const m = BigInt(GIFT_PLATFORM_TARIFFS.anticipationMonthlyBasisPoints);
  const count = anticipationDays.length;
  const { mdrBasisPoints, fixedCents } = GIFT_PLATFORM_TARIFFS.card;
  const mdr = BigInt(count === 1 ? mdrBasisPoints[1] : mdrBasisPoints["2to6"]);
  return (["first", "last"] as const).map((remainderOn) => {
    const coupleParts = splitInstallments(couple, count, remainderOn);
    const totalParts = splitInstallments(total, count, remainderOn);
    let coupleNet = BigInt(couple);
    let platformNet = BigInt(total - couple - fixedCents);
    for (let index = 0; index < count; index++) {
      const days = BigInt(anticipationDays[index]);
      const c = BigInt(coupleParts[index]);
      const g = BigInt(totalParts[index]);
      coupleNet -= ceilDivision(c * m * days, 300_000n);
      const mdrCents = halfUpDivision(g * mdr, 10_000n);
      platformNet -= mdrCents;
      // The platform anticipation is charged net of the MDR.
      if (g - c - mdrCents > 0n)
        platformNet -= halfUpDivision((g - c - mdrCents) * m * days, 300_000n);
    }
    return [
      `remainder on ${remainderOn}`,
      { couple: Number(coupleNet), platform: Number(platformNet) },
    ];
  });
}

/** Deterministic amounts between R$ 5 and R$ 5,000 (LCG plus the edges). */
function sampleAmounts(count: number): number[] {
  const amounts = [500, 501, 999, 1000, 1037, 4999, 12_345, 499_999, 500_000];
  let seed = 20_261_201;
  while (amounts.length < count) {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    amounts.push(500 + (seed % 499_501));
  }
  return amounts;
}

function everyDay(from: string, to: string): string[] {
  const days: string[] = [];
  for (let day = from; day <= to; day = addCivilDays(day, 1)) days.push(day);
  return days;
}

describe("settlement schedule properties (2026 and 2027, 1x–6x)", () => {
  const days = everyDay("2026-01-01", "2027-12-31");
  const amounts = sampleAmounts(12);

  it("covers every civil day of both years", () => {
    expect(days).toHaveLength(730);
  });

  it("nets the couple at least the nominal and the platform its commission, with per-installment fee rounding", () => {
    const violations: string[] = [];
    let checked = 0;
    for (let count = 1; count <= 6; count++) {
      const reference = Array.from(
        { length: count },
        (_, index) => 30 * (index + 1) - 2,
      );
      for (const nominal of amounts) {
        const legacy = quoteGiftV2(nominal, "CREDIT_CARD", count);
        const cases: [string, readonly number[], GiftV2Quote][] = [
          [`${nominal} ${count}x reference`, reference, legacy],
        ];
        for (const pricedOn of days)
          cases.push([
            `${nominal} ${count}x ${pricedOn}`,
            getGiftV2AnticipationSchedule(pricedOn, count).anticipationDays,
            quoteGiftV2(nominal, "CREDIT_CARD", count, { pricedOn }),
          ]);
        for (const [label, anticipationDays, quote] of cases) {
          const nets = modeledNets(
            quote.totalCents,
            quote.coupleSplitCents,
            anticipationDays,
          );
          for (const [convention, net] of nets) {
            if (net.couple < nominal)
              violations.push(
                `${label} ${convention}: couple ${net.couple} < ${nominal}`,
              );
            if (net.platform < quote.commissionCents)
              violations.push(
                `${label} ${convention}: platform ${net.platform} < ${quote.commissionCents}`,
              );
          }
          if (
            quote.totalCents < legacy.totalCents ||
            quote.coupleSplitCents < legacy.coupleSplitCents
          )
            violations.push(`${label}: priced below the reference`);
          checked++;
        }
      }
    }
    expect(violations.slice(0, 20)).toEqual([]);
    expect(checked).toBe(6 * amounts.length * 731);
  }, 60_000);
});
