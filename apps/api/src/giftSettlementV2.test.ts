import {
  GIFT_PLATFORM_TARIFFS,
  type GiftQuote,
  quoteGiftV2,
} from "@entrelacos/contracts";
import { describe, expect, it } from "vitest";
import { saoPauloCivilDate } from "./businessCalendar";
import {
  GiftMoneyServiceError,
  giftV2RecipientSplitCents,
  platformTariffPolicy,
  quoteGiftPurchaseAmounts,
} from "./giftMoney";
import {
  buildGiftV2Settlement,
  isPlatformAccountSplit,
  readGiftV2Settlement,
} from "./giftQuotes";

const settlementDaysVersion = "pagarme-proposal-2026-12-settlement-days";

function v2Quote(
  nominalCents: number,
  method: GiftQuote["method"],
  installmentCount?: number,
  expiresAt = "2026-11-13T12:05:00.000Z",
  version: string = GIFT_PLATFORM_TARIFFS.version,
): GiftQuote {
  const amounts = quoteGiftPurchaseAmounts(
    {
      nominalCents,
      method,
      policy: { ...platformTariffPolicy(method), version },
      pricedOn: saoPauloCivilDate(new Date(expiresAt)),
    },
    installmentCount,
  );
  return {
    id: "quote-v2",
    siteId: "site-one",
    giftId: "gift-one",
    title: "Gift",
    method,
    currency: "BRL",
    commissionBasisPoints: 200,
    expiresAt,
    mode: "sandbox",
    settlementVersion: "PLATFORM_ACCOUNT_SPLIT_V2",
    ...amounts,
  } as GiftQuote;
}

describe("V2 platform tariff pricing", () => {
  it.each([
    [30000, "CREDIT_CARD", 1, 32384],
    [10000, "PIX", undefined, 10369],
    [10000, "CREDIT_CARD", 6, 11896],
  ] as const)(
    "prices %i %s x%s to %i cents",
    (nominal, method, count, total) => {
      const amounts = quoteGiftPurchaseAmounts(
        {
          nominalCents: nominal,
          method,
          policy: platformTariffPolicy(method),
          pricedOn: "2026-11-13",
        },
        count,
      );
      expect(amounts.totalCents).toBe(total);
      expect(amounts.policyVersion).toBe(GIFT_PLATFORM_TARIFFS.version);
      expect(amounts.feeAllocation).toBe("BUYER_GROSS_UP");
      // Processing carries the card anticipation (none on Pix) so the
      // allocation nominal + commission + processing still equals the total.
      expect(
        amounts.nominalCents +
          amounts.commissionCents +
          amounts.processingCents,
      ).toBe(total);
      if (method === "PIX") expect(amounts.anticipationCents ?? 0).toBe(0);
      else expect(amounts.anticipationCents ?? 0).toBeGreaterThan(0);
    },
  );

  it("charges no anticipation for Pix and refuses Pix installments", () => {
    const pix = quoteGiftPurchaseAmounts({
      nominalCents: 10000,
      method: "PIX",
      policy: platformTariffPolicy("PIX"),
    });
    expect(pix.anticipationCents).toBe(0);
    expect(() =>
      quoteGiftPurchaseAmounts(
        {
          nominalCents: 10000,
          method: "PIX",
          policy: platformTariffPolicy("PIX"),
        },
        1,
      ),
    ).toThrow(GiftMoneyServiceError);
  });

  it("refuses a tariff policy with a stale version or another allocation", () => {
    for (const policy of [
      { ...platformTariffPolicy("PIX"), version: "platform-tariffs-old" },
      {
        ...platformTariffPolicy("PIX"),
        feeAllocation: "RECIPIENT_DEDUCTED" as const,
      },
      platformTariffPolicy("CREDIT_CARD"),
    ])
      expect(() =>
        quoteGiftPurchaseAmounts({
          nominalCents: 10000,
          method: "PIX",
          policy,
        }),
      ).toThrow(GiftMoneyServiceError);
  });

  it("re-reads a legacy 6x snapshot with the closed form it was frozen with, without the rounding guard", () => {
    // pagarme-proposal-2026-11, R$ 100 in 6x: G = 11890, C = 11031.
    const amounts = quoteGiftPurchaseAmounts(
      {
        nominalCents: 10000,
        method: "CREDIT_CARD",
        policy: {
          ...platformTariffPolicy("CREDIT_CARD"),
          version: "pagarme-proposal-2026-11",
        },
      },
      6,
    );
    expect(amounts).toMatchObject({
      totalCents: 11890,
      anticipationCents: 1031,
    });
    const quote = {
      ...v2Quote(10000, "CREDIT_CARD", 6),
      ...amounts,
    } as GiftQuote;
    const settlement = {
      version: "PLATFORM_ACCOUNT_SPLIT_V2" as const,
      tariffVersion: "pagarme-proposal-2026-11",
      tier: "card2to6" as const,
      anticipationCents: 1031,
      recipientSplitCents: [1666, 1666, 1666, 1666, 1666, 1670],
      coupleSplitCents: 11031,
    };
    expect(readGiftV2Settlement(quote, settlement)).toEqual(settlement);
  });

  it("re-reads a legacy tariff version on the reference schedule, ignoring the quote day", () => {
    const amounts = quoteGiftPurchaseAmounts(
      {
        nominalCents: 1000,
        method: "CREDIT_CARD",
        policy: {
          ...platformTariffPolicy("CREDIT_CARD"),
          version: "pagarme-proposal-2026-11",
        },
        pricedOn: "2026-12-01",
      },
      1,
    );
    expect(amounts).toMatchObject({
      totalCents: 1180,
      anticipationCents: 27,
      policyVersion: "pagarme-proposal-2026-11",
    });
  });

  it("lists card options with surcharges relative to one installment", () => {
    const card = quoteGiftPurchaseAmounts({
      nominalCents: 10000,
      method: "CREDIT_CARD",
      policy: platformTariffPolicy("CREDIT_CARD"),
    });
    const options = card.installmentOptions ?? [];
    expect(options[0]).toMatchObject({
      installmentCount: 1,
      installmentSurchargeCents: 0,
    });
    for (const option of options) {
      expect(option.installmentSurchargeCents).toBe(
        option.totalCents - card.totalCents,
      );
      expect(option.installmentCents.reduce((a, b) => a + b, 0)).toBe(
        option.totalCents,
      );
    }
  });
});

describe("V2 settlement snapshot", () => {
  it("freezes a couple split that sums to the nominal value", () => {
    const quote = v2Quote(30000, "CREDIT_CARD", 3);
    const settlement = buildGiftV2Settlement(quote);
    expect(settlement).toMatchObject({
      version: "PLATFORM_ACCOUNT_SPLIT_V2",
      tariffVersion: GIFT_PLATFORM_TARIFFS.version,
      tier: "card2to6",
      // Worst-case days [29, 58, 88]: closed form
      // C = ceil(30000 / (1 − 2.72% · 175/90)) = 31676; the per-installment
      // rounding guard adds 1 cent.
      coupleSplitCents: 31677,
    });
    expect(settlement.recipientSplitCents).toHaveLength(3);
    expect(settlement.recipientSplitCents.reduce((a, b) => a + b, 0)).toBe(
      30000,
    );
    expect(settlement.recipientSplitCents).toEqual(
      giftV2RecipientSplitCents(quote),
    );
    expect(isPlatformAccountSplit({ quote })).toBe(true);
  });

  it("round-trips a matching settlement and rejects tampered ones", () => {
    const quote = v2Quote(10000, "CREDIT_CARD", 6);
    const settlement = buildGiftV2Settlement(quote);
    // Worst-case window of Friday 2026-11-13, rounding guard included.
    expect(settlement.coupleSplitCents).toBe(11039);
    expect(readGiftV2Settlement(quote, settlement)).toEqual(settlement);
    expect(() => readGiftV2Settlement(quote, undefined)).toThrow();
    const split = [...settlement.recipientSplitCents];
    split[0] += 1;
    split[1] -= 1;
    expect(() =>
      readGiftV2Settlement(quote, {
        ...settlement,
        recipientSplitCents: split,
      }),
    ).toThrow();
    expect(() =>
      readGiftV2Settlement(quote, {
        ...settlement,
        anticipationCents: settlement.anticipationCents + 1,
      }),
    ).toThrow();
    expect(() =>
      readGiftV2Settlement(quote, {
        ...settlement,
        coupleSplitCents: settlement.coupleSplitCents - 1,
      }),
    ).toThrow();
  });

  it("refuses more than six card installments", () => {
    expect(() =>
      quoteGiftPurchaseAmounts(
        {
          nominalCents: 100_000,
          method: "CREDIT_CARD",
          policy: platformTariffPolicy("CREDIT_CARD"),
        },
        7,
      ),
    ).toThrow(GiftMoneyServiceError);
  });

  it("rejects a V2 settlement attached to a V1 quote", () => {
    const quote = v2Quote(10000, "PIX");
    const settlement = buildGiftV2Settlement(quote);
    const v1 = {
      ...quote,
      settlementVersion: "PLATFORM_FEE_GUARANTEE_V1",
    } as GiftQuote;
    expect(readGiftV2Settlement(v1, undefined)).toBeUndefined();
    expect(() => readGiftV2Settlement(v1, settlement)).toThrow();
    expect(isPlatformAccountSplit({ quote: v1 })).toBe(false);
  });

  it.each([
    [800, 2],
    [1231, 3],
    [1650, 4],
    [2055, 5],
    [2447, 6],
  ])(
    "settles %i cents in %ix at the minimum installment on 2026-12-01, offered only on the real schedule",
    (nominal, count) => {
      const quote = v2Quote(
        nominal,
        "CREDIT_CARD",
        count,
        "2026-12-01T15:05:00.000Z",
      );
      const settlement = buildGiftV2Settlement(quote);
      expect(settlement.recipientSplitCents).toHaveLength(count);
      expect(settlement.recipientSplitCents.reduce((a, b) => a + b, 0)).toBe(
        nominal,
      );
      expect(readGiftV2Settlement(quote, settlement)).toEqual(settlement);
    },
  );

  it("records the priced-on day, the window start and the days of the worst-case window", () => {
    const settlement = buildGiftV2Settlement(v2Quote(30000, "CREDIT_CARD", 3));
    // Friday 2026-11-13: window from Monday 16/11 (D+1) to one settlement
    // day after each due date.
    expect(settlement).toMatchObject({
      tariffVersion: "pagarme-proposal-2026-12-worst-case-days",
      pricedOn: "2026-11-13",
      anticipatedOn: "2026-11-16",
      anticipationDays: [29, 58, 88],
    });
  });

  it("records the predicted schedule of a settlement-days snapshot", () => {
    const settlement = buildGiftV2Settlement(
      v2Quote(
        30000,
        "CREDIT_CARD",
        3,
        "2026-11-13T12:05:00.000Z",
        settlementDaysVersion,
      ),
    );
    // Friday 2026-11-13: anticipated on Tuesday 17/11, every installment floored.
    expect(settlement).toMatchObject({
      tariffVersion: settlementDaysVersion,
      pricedOn: "2026-11-13",
      anticipatedOn: "2026-11-17",
      anticipationDays: [28, 58, 88],
    });
  });

  it("prices and settles R$ 10 in 1x quoted on 2026-12-01 at C = 1032 and G = 1186", () => {
    const quote = v2Quote(1000, "CREDIT_CARD", 1, "2026-12-01T15:05:00.000Z");
    expect(quote.totalCents).toBe(1186);
    const settlement = buildGiftV2Settlement(quote);
    expect(settlement).toMatchObject({
      tariffVersion: "pagarme-proposal-2026-12-worst-case-days",
      pricedOn: "2026-12-01",
      anticipatedOn: "2026-12-02",
      anticipationDays: [34],
      coupleSplitCents: 1032,
      anticipationCents: 32,
      recipientSplitCents: [1000],
    });
    expect(readGiftV2Settlement(quote, settlement)).toEqual(settlement);
  });

  it("re-reads a settlement-days snapshot of R$ 10 in 1x on 2026-12-01 unchanged (C = 1030, G = 1184)", () => {
    const quote = v2Quote(
      1000,
      "CREDIT_CARD",
      1,
      "2026-12-01T15:05:00.000Z",
      settlementDaysVersion,
    );
    expect(quote.totalCents).toBe(1184);
    const settlement = buildGiftV2Settlement(quote);
    expect(settlement).toMatchObject({
      tariffVersion: "pagarme-proposal-2026-12-settlement-days",
      pricedOn: "2026-12-01",
      anticipatedOn: "2026-12-03",
      anticipationDays: [32],
      coupleSplitCents: 1030,
      anticipationCents: 30,
      recipientSplitCents: [1000],
    });
    expect(readGiftV2Settlement(quote, settlement)).toEqual(settlement);
  });

  it("rejects a tampered priced-on day or schedule on a current snapshot", () => {
    const quote = v2Quote(1000, "CREDIT_CARD", 1, "2026-12-01T15:05:00.000Z");
    const settlement = buildGiftV2Settlement(quote);
    for (const tampered of [
      { ...settlement, pricedOn: "2026-12-02" },
      { ...settlement, pricedOn: "2027-01-15" },
      { ...settlement, anticipatedOn: "2026-12-04" },
      { ...settlement, anticipationDays: [31] },
      { ...settlement, pricedOn: undefined },
    ])
      expect(() =>
        readGiftV2Settlement(quote, tampered as typeof settlement),
      ).toThrow();
  });

  it("reads a legacy snapshot with the reference schedule and without the new fields", () => {
    const legacy = quoteGiftV2(1000, "CREDIT_CARD", 1);
    const quote = {
      ...v2Quote(1000, "CREDIT_CARD", 1, "2026-12-01T15:05:00.000Z"),
      policyVersion: "pagarme-proposal-2026-11",
      totalCents: legacy.totalCents,
      anticipationCents: legacy.anticipationCents,
    } as GiftQuote;
    const settlement = {
      version: "PLATFORM_ACCOUNT_SPLIT_V2" as const,
      tariffVersion: "pagarme-proposal-2026-11",
      tier: "card1" as const,
      anticipationCents: 27,
      recipientSplitCents: [1000],
      coupleSplitCents: 1027,
    };
    expect(readGiftV2Settlement(quote, settlement)).toEqual(settlement);
    expect(() =>
      readGiftV2Settlement(quote, { ...settlement, coupleSplitCents: 1030 }),
    ).toThrow();
    expect(() =>
      readGiftV2Settlement(
        { ...quote, policyVersion: "pagarme-unknown" } as GiftQuote,
        { ...settlement, tariffVersion: "pagarme-unknown" },
      ),
    ).toThrow();
  });
});
