import { describe, expect, it } from "vitest";
import {
  type CardSettlementPayable,
  type CardSettlementSnapshot,
  cardSettlementErrorDelayMs,
  cardSettlementShortfalls,
  classifyCardSettlement,
  expectedCardReleaseOn,
  firstCardSettlementCheckAt,
  impliedAnticipationDays,
  summarizePlatformPayables,
} from "./cardSettlementCheck";

const recipient = "rp_coupleRecipient01";
// Captured Tuesday 2026-12-01 at 22:19 in Brasília: release expected Thursday.
const snapshot: CardSettlementSnapshot = {
  state: "SCHEDULED",
  recipientReference: recipient,
  expectedReleaseOn: "2026-12-03",
  attempts: 0,
  recipientNetCents: 1_000,
  anticipationCents: 27,
};
// First check: Thursday 10:00 in São Paulo.
const now = new Date("2026-12-03T13:00:00.000Z");

function payable(
  overrides: Partial<CardSettlementPayable> = {},
): CardSettlementPayable {
  return {
    recipientId: recipient,
    type: "credit",
    status: "waiting_funds",
    amountCents: 1_027,
    feeCents: 0,
    anticipationFeeCents: 0,
    installment: 1,
    // Midnight in São Paulo, as Pagar.me sends payment dates.
    paymentDate: "2026-12-03T03:00:00.000Z",
    ...overrides,
  };
}

describe("card settlement classification", () => {
  it("expects a capture on 2026-12-23 to be released on 2026-12-28 (25/12 is a holiday)", () => {
    expect(expectedCardReleaseOn(new Date("2026-12-23T15:00:00.000Z"))).toBe(
      "2026-12-28",
    );
  });
  it("schedules the first check at 10:00 in São Paulo on the expected release date", () => {
    expect(firstCardSettlementCheckAt("2026-12-03").toISOString()).toBe(
      "2026-12-03T13:00:00.000Z",
    );
  });

  it("marks an anticipated charge and checks again at 18:00 on the latest payment date", () => {
    const result = classifyCardSettlement(
      snapshot,
      [
        payable({ anticipationFeeCents: 27 }),
        payable({
          installment: 2,
          amountCents: 0,
          paymentDate: "2026-12-02T03:00:00.000Z",
          anticipationFeeCents: 0,
        }),
      ],
      now,
    );
    expect(result).toEqual({
      kind: "ANTICIPATED",
      nextCheckAt: new Date("2026-12-03T21:00:00.000Z"),
      anticipationFeeCents: 27,
      coupleFeeCents: 0,
      coupleNetCents: 1_000,
      latestPaymentOn: "2026-12-03",
      installments: [
        {
          installment: 1,
          amountCents: 1_027,
          anticipationFeeCents: 27,
          paymentOn: "2026-12-03",
          status: "waiting_funds",
        },
        {
          installment: 2,
          amountCents: 0,
          anticipationFeeCents: 0,
          paymentOn: "2026-12-02",
          status: "waiting_funds",
        },
      ],
    });
  });

  it("releases a charge once every payable is paid, on the latest payment date", () => {
    const result = classifyCardSettlement(
      { ...snapshot, state: "ANTICIPATED", attempts: 1 },
      [payable({ status: "paid" })],
      new Date("2026-12-03T21:00:00.000Z"),
    );
    expect(result).toMatchObject({
      kind: "RELEASED",
      releasedOn: "2026-12-03",
      anticipationFeeCents: 0,
    });
  });

  it("checks a late payable again on the next business day while attempts < 2", () => {
    const late = [payable({ paymentDate: "2027-01-04T03:00:00.000Z" })];
    for (const attempts of [0, 1]) {
      expect(
        classifyCardSettlement({ ...snapshot, attempts }, late, now),
      ).toMatchObject({
        kind: "DELAYED",
        // Friday 10:00 in São Paulo.
        nextCheckAt: new Date("2026-12-04T13:00:00.000Z"),
        latestPaymentOn: "2027-01-04",
      });
    }
    // A Friday check moves to Monday.
    expect(
      classifyCardSettlement(
        snapshot,
        late,
        new Date("2026-12-04T13:00:00.000Z"),
      ),
    ).toMatchObject({
      kind: "DELAYED",
      nextCheckAt: new Date("2026-12-07T13:00:00.000Z"),
    });
  });

  it("denies a payable still late after two checks and waits for its real date", () => {
    const result = classifyCardSettlement(
      { ...snapshot, attempts: 2 },
      [
        payable({ paymentDate: "2027-01-04T03:00:00.000Z" }),
        payable({ installment: 2, amountCents: 0 }),
      ],
      now,
    );
    expect(result).toMatchObject({
      kind: "NOT_ANTICIPATED",
      nextCheckAt: new Date("2027-01-04T21:00:00.000Z"),
      latestPaymentOn: "2027-01-04",
      installments: [
        expect.objectContaining({ installment: 1, paymentOn: "2027-01-04" }),
        expect.objectContaining({ installment: 2, paymentOn: "2026-12-03" }),
      ],
    });
    // Once denied, a later read keeps waiting for the real date.
    expect(
      classifyCardSettlement(
        { ...snapshot, state: "NOT_ANTICIPATED", attempts: 3 },
        [payable({ paymentDate: "2027-01-04T03:00:00.000Z" })],
        now,
      ),
    ).toMatchObject({ kind: "NOT_ANTICIPATED" });
  });

  it("tolerates one business day past the expected date (a holiday) and never denies it", () => {
    // Expected Thursday 2026-12-03; a holiday moves the payable to Friday.
    const holiday = [payable({ paymentDate: "2026-12-04T03:00:00.000Z" })];
    for (const attempts of [0, 1, 2, 3])
      expect(
        classifyCardSettlement({ ...snapshot, attempts }, holiday, now),
      ).toMatchObject({
        kind: "ANTICIPATED",
        latestPaymentOn: "2026-12-04",
        nextCheckAt: new Date("2026-12-04T21:00:00.000Z"),
      });
    // Across a weekend: expected Friday, paid the next Monday.
    expect(
      classifyCardSettlement(
        { ...snapshot, expectedReleaseOn: "2026-12-04" },
        [payable({ paymentDate: "2026-12-07T03:00:00.000Z" })],
        now,
      ),
    ).toMatchObject({ kind: "ANTICIPATED" });
  });

  it("still denies a payable two business days late after the late reads", () => {
    const twoLate = [payable({ paymentDate: "2026-12-07T03:00:00.000Z" })];
    expect(classifyCardSettlement(snapshot, twoLate, now)).toMatchObject({
      kind: "DELAYED",
    });
    expect(
      classifyCardSettlement({ ...snapshot, attempts: 2 }, twoLate, now),
    ).toMatchObject({ kind: "NOT_ANTICIPATED", latestPaymentOn: "2026-12-07" });
  });

  // Known gap, out of scope for this change: a payment_date sent as UTC
  // midnight ("…T00:00:00Z") or date-only ("YYYY-MM-DD") is read one day
  // early (2026-12-02, 21:00 in São Paulo), which could count a late payable
  // as anticipated. The documented fixture sends São Paulo midnight
  // ("…T03:00:00Z"); confirm the real format with the calibration fixture
  // (spec §1.4) before treating payment_date as a civil date. `it.fails`
  // keeps this visible: the suite breaks once the gap is fixed.
  it.fails("reads a payment_date at UTC midnight as that São Paulo date", () => {
    for (const paymentDate of ["2026-12-03T00:00:00Z", "2026-12-03"])
      expect(
        classifyCardSettlement(snapshot, [payable({ paymentDate })], now),
      ).toMatchObject({ latestPaymentOn: "2026-12-03" });
  });

  it("never schedules a check in the past", () => {
    // Paid date already behind us but Pagar.me has not marked it paid yet.
    const later = new Date("2026-12-05T12:00:00.000Z");
    const result = classifyCardSettlement(
      { ...snapshot, state: "ANTICIPATED" },
      [payable()],
      later,
    );
    expect(result).toMatchObject({ kind: "ANTICIPATED" });
    expect(
      result.kind === "ANTICIPATED" && result.nextCheckAt.getTime(),
    ).toBeGreaterThan(later.getTime());
  });

  it("leaves the state unchanged for an empty list, an unknown status or an amount that does not match", () => {
    for (const payables of [
      [],
      [payable({ status: "prepaid" })],
      [payable({ amountCents: 900 })],
      [payable({ paymentDate: null })],
    ]) {
      expect(classifyCardSettlement(snapshot, payables, now)).toEqual({
        kind: "UNRECOGNIZED",
      });
    }
  });

  it("accepts the couple amount net of anticipation too", () => {
    expect(
      classifyCardSettlement(snapshot, [payable({ amountCents: 1_000 })], now),
    ).toMatchObject({ kind: "ANTICIPATED" });
  });

  it("ignores payables of another recipient and non-credit payables", () => {
    const result = classifyCardSettlement(
      snapshot,
      [
        payable(),
        payable({
          recipientId: "rp_platformRecipient1",
          amountCents: 300,
          paymentDate: "2027-01-04T03:00:00.000Z",
        }),
        payable({ type: "refund", amountCents: -1_027 }),
        payable({ type: null, installment: 2, amountCents: 0 }),
      ],
      now,
    );
    expect(result).toMatchObject({ kind: "ANTICIPATED" });
    expect(result.kind === "ANTICIPATED" && result.installments).toHaveLength(
      2,
    );
  });

  it("backs off provider errors at 1 h, 6 h and then 24 h", () => {
    const since = new Date("2026-12-03T13:00:00.000Z");
    const at = (ms: number) => new Date(since.getTime() + ms);
    expect(cardSettlementErrorDelayMs(since, since)).toBe(3_600_000);
    expect(cardSettlementErrorDelayMs(since, at(3_600_000))).toBe(21_600_000);
    expect(cardSettlementErrorDelayMs(since, at(7 * 3_600_000))).toBe(
      86_400_000,
    );
    expect(cardSettlementErrorDelayMs(since, at(5 * 86_400_000))).toBe(
      86_400_000,
    );
  });

  it("re-checks a non-anticipated charge on its earliest unpaid installment, not the last", () => {
    const result = classifyCardSettlement(
      { ...snapshot, state: "NOT_ANTICIPATED", attempts: 2 },
      [
        payable({
          installment: 1,
          amountCents: 334,
          status: "paid",
          paymentDate: "2026-12-04T03:00:00.000Z",
        }),
        payable({
          installment: 2,
          amountCents: 333,
          paymentDate: "2027-01-04T03:00:00.000Z",
        }),
        payable({
          installment: 3,
          amountCents: 333,
          paymentDate: "2027-02-01T03:00:00.000Z",
        }),
      ],
      new Date("2026-12-05T13:00:00.000Z"),
    );
    expect(result).toMatchObject({
      kind: "NOT_ANTICIPATED",
      // 18:00 in São Paulo on installment 2, so its payout is recorded.
      nextCheckAt: new Date("2027-01-04T21:00:00.000Z"),
      latestPaymentOn: "2027-02-01",
    });
  });
});

describe("card settlement fees", () => {
  const platform = "rp_platformRecipient1";

  it("returns the couple fee totals of the real 2026-12-01 charge: net 997, shortfall 3", () => {
    const result = classifyCardSettlement(
      snapshot,
      [payable({ amountCents: 1_027, anticipationFeeCents: 30 })],
      now,
    );
    expect(result).toMatchObject({
      kind: "ANTICIPATED",
      anticipationFeeCents: 30,
      coupleFeeCents: 0,
      coupleNetCents: 997,
    });
    if (result.kind === "UNRECOGNIZED") throw new Error("unrecognized");
    expect(
      cardSettlementShortfalls({
        coupleNetCents: result.coupleNetCents,
        nominalCents: 1_000,
        platform: null,
        commissionCents: 20,
      }),
    ).toEqual({ coupleShortfallCents: 3, platformShortfallCents: null });
  });

  it("subtracts the anticipation fee only from a gross payable (V + A), never from one already net (V)", () => {
    // Priced on the real schedule: C = 1030 carries A = 30.
    const priced = { ...snapshot, anticipationCents: 30 };
    expect(
      classifyCardSettlement(
        priced,
        [payable({ amountCents: 1_030, anticipationFeeCents: 30 })],
        now,
      ),
    ).toMatchObject({ coupleNetCents: 1_000 });
    const net = classifyCardSettlement(
      priced,
      [payable({ amountCents: 1_000, anticipationFeeCents: 30 })],
      now,
    );
    expect(net).toMatchObject({ coupleNetCents: 1_000 });
    if (net.kind === "UNRECOGNIZED") throw new Error("unrecognized");
    expect(
      cardSettlementShortfalls({
        coupleNetCents: net.coupleNetCents,
        nominalCents: 1_000,
        platform: null,
        commissionCents: 20,
      }).coupleShortfallCents,
    ).toBe(0);
  });

  it("subtracts the processing fee too from the couple net", () => {
    const result = classifyCardSettlement(
      snapshot,
      [payable({ amountCents: 1_027, feeCents: 2, anticipationFeeCents: 25 })],
      now,
    );
    expect(result).toMatchObject({ coupleFeeCents: 2, coupleNetCents: 1_000 });
  });

  it("sums the platform payables of the charge: 153/31/4 leaves a shortfall of 1", () => {
    const fees = summarizePlatformPayables(platform, [
      payable(),
      payable({
        recipientId: platform,
        amountCents: 153,
        feeCents: 31,
        anticipationFeeCents: 4,
      }),
    ]);
    expect(fees).toEqual({
      amountCents: 153,
      feeCents: 31,
      anticipationFeeCents: 4,
    });
    expect(
      cardSettlementShortfalls({
        coupleNetCents: 1_000,
        nominalCents: 1_000,
        platform: fees,
        commissionCents: 20,
      }),
    ).toEqual({ coupleShortfallCents: 0, platformShortfallCents: 1 });
  });

  it("reports no platform totals without a recognizable platform payable", () => {
    expect(summarizePlatformPayables(platform, [payable()])).toBeNull();
    expect(
      summarizePlatformPayables(platform, [
        payable({ recipientId: platform, status: "unknown" }),
      ]),
    ).toBeNull();
    expect(
      summarizePlatformPayables(platform, [
        payable({ recipientId: platform, type: "refund" }),
      ]),
    ).toBeNull();
  });

  it("estimates the anticipation days Pagar.me charged from its fee", () => {
    // 30 = 1027 · 2.72% · d / 30 → d ≈ 32.2 → 32.
    expect(
      impliedAnticipationDays([
        {
          installment: 1,
          amountCents: 1_027,
          anticipationFeeCents: 30,
          paymentOn: "2026-12-03",
          status: "waiting_funds",
        },
      ]),
    ).toEqual([32]);
  });
});
