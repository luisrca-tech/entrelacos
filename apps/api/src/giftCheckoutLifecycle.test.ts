import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  type CardDecline,
  cardDeclineErrorCode,
  classifyCardDecline,
  decideGiftOrderTransition,
  type GiftCheckoutOrderBinding,
  readCardDeclineErrorCode,
} from "./giftCheckoutLifecycle";
import {
  type PagarmeChargeObservation,
  readPagarmeCharge,
  readPagarmeOrder,
} from "./pagarmeOrderClient";

function order(
  name: string,
  change: (raw: Record<string, unknown>) => void = () => {},
) {
  const raw = JSON.parse(
    readFileSync(
      new URL(`./__fixtures__/pagarme/${name}.json`, import.meta.url),
      "utf8",
    ),
  );
  change(raw);
  return readPagarmeOrder(raw);
}

const card: GiftCheckoutOrderBinding = {
  siteId: "site-1",
  accountId: "account-1",
  environment: "sandbox",
  orderId: "order-1",
  attemptId: "checkout-fixture-2",
  quoteId: "quote-1",
  providerOrderId: "or_fixtureOrder0002",
  method: "CREDIT_CARD",
  installments: 6,
  totalCents: 11890,
  nominalCents: 10000,
  commissionCents: 200,
  coupleSplitCents: 11031,
  coupleRecipientId: "rp_fixtureRecipient01",
  quoteExpiresAt: "2026-11-18T12:05:00.000Z",
  pixExpiresAt: null,
};
const pix: GiftCheckoutOrderBinding = {
  ...card,
  attemptId: "checkout-fixture-1",
  providerOrderId: "or_fixtureOrder0001",
  method: "PIX",
  installments: 1,
  totalCents: 10369,
  coupleSplitCents: 10000,
  pixExpiresAt: "2026-11-18T12:30:00.000Z",
};
const now = new Date("2026-11-18T12:10:00.000Z");
type ChargeJson = Record<string, unknown> & {
  last_transaction: Record<string, unknown>;
};

describe("gift order lifecycle", () => {
  it("keeps a waiting Pix order pending", () => {
    expect(
      decideGiftOrderTransition(pix, order("order-pix-pending"), now),
    ).toEqual({
      kind: "PENDING",
    });
  });

  it("marks a paid order with the expected amount and split as paid", () => {
    expect(
      decideGiftOrderTransition(card, order("order-card-paid"), now),
    ).toEqual({
      kind: "PAID",
      chargeId: "ch_fixtureCharge002",
      paidCents: 11890,
      coupleSplitCents: 11031,
    });
    expect(
      decideGiftOrderTransition(pix, order("order-pix-paid"), now),
    ).toMatchObject({
      kind: "PAID",
      paidCents: 10369,
      coupleSplitCents: 10000,
    });
  });

  it("closes failed and canceled orders, telling an expired Pix apart", () => {
    expect(
      decideGiftOrderTransition(
        {
          ...card,
          attemptId: "checkout-fixture-3",
          providerOrderId: "or_fixtureOrder0003",
        },
        order("order-card-failed"),
        now,
      ),
    ).toEqual({
      kind: "CLOSED",
      reason: "FAILED",
      decline: { reason: "UNKNOWN", noCaptureConfirmed: true },
    });
    expect(
      decideGiftOrderTransition(pix, order("order-pix-canceled"), now),
    ).toEqual({ kind: "CLOSED", reason: "CANCELED" });
    expect(
      decideGiftOrderTransition(
        pix,
        order("order-pix-canceled"),
        new Date("2026-11-18T12:31:00.000Z"),
      ),
    ).toEqual({ kind: "CLOSED", reason: "EXPIRED" });
  });

  it("reports refunds and chargebacks as reversals", () => {
    expect(
      decideGiftOrderTransition(card, order("order-card-refunded"), now),
    ).toMatchObject({
      kind: "REVERSED",
      reversal: "REFUND",
      chargeId: "ch_fixtureCharge002",
      paidCents: 11890,
    });
    expect(
      decideGiftOrderTransition(card, order("order-card-chargedback"), now),
    ).toMatchObject({ kind: "REVERSED", reversal: "CHARGEBACK" });
  });

  it("reads a paid card charge canceled by DELETE /charges as a refund", () => {
    // Pagar.me v5 charge statuses have no `refunded`: a captured card charge
    // that is cancelled comes back as `canceled` with a refunded transaction.
    const canceled = order("order-card-refunded", (raw) => {
      const charge = (raw.charges as ChargeJson[])[0];
      charge.status = "canceled";
    });
    expect(decideGiftOrderTransition(card, canceled, now)).toMatchObject({
      kind: "REVERSED",
      reversal: "REFUND",
      chargeId: "ch_fixtureCharge002",
    });
    const onlyCanceledAmount = order("order-card-refunded", (raw) => {
      const charge = (raw.charges as ChargeJson[])[0];
      charge.status = "canceled";
      charge.last_transaction.status = "voided";
    });
    expect(decideGiftOrderTransition(card, onlyCanceledAmount, now).kind).toBe(
      "REVERSED",
    );
  });

  it("never auto-debits a partial refund or cancellation", () => {
    for (const change of [
      (charge: ChargeJson) => {
        charge.status = "partial_refunded";
      },
      (charge: ChargeJson) => {
        charge.status = "canceled";
        charge.canceled_amount = 5000;
      },
      (charge: ChargeJson) => {
        charge.status = "paid";
        charge.last_transaction.status = "partial_refunded";
        charge.canceled_amount = 100;
      },
    ]) {
      const partial = order("order-card-refunded", (raw) => {
        change((raw.charges as ChargeJson[])[0]);
      });
      expect(decideGiftOrderTransition(card, partial, now)).toEqual({
        kind: "MISMATCH",
        reason: "PARTIAL_REVERSAL",
      });
    }
  });

  it("keeps an unpaid canceled card charge closed, not reversed", () => {
    const unpaid = order("order-card-refunded", (raw) => {
      const charge = (raw.charges as ChargeJson[])[0];
      charge.status = "canceled";
      delete charge.paid_amount;
      delete charge.paid_at;
      delete charge.canceled_amount;
      charge.last_transaction.status = "voided";
    });
    expect(decideGiftOrderTransition(card, unpaid, now)).toEqual({
      kind: "CLOSED",
      reason: "CANCELED",
    });
  });

  it.each<[string, (raw: Record<string, unknown>) => void]>([
    [
      "another checkout code",
      (raw) => {
        raw.code = "checkout-other";
      },
    ],
    [
      "a different total",
      (raw) => {
        raw.amount = 11000;
      },
    ],
    [
      "an underpaid charge",
      (raw) => {
        (raw.charges as Record<string, unknown>[])[0].paid_amount = 100;
      },
    ],
    [
      "a couple split other than the frozen amount",
      (raw) => {
        const charge = (
          raw.charges as Record<string, Record<string, unknown>>[]
        )[0];
        const split = charge.last_transaction.split as Record<
          string,
          unknown
        >[];
        split[1].amount = 10000;
      },
    ],
    [
      "a split without the couple recipient",
      (raw) => {
        const charge = (
          raw.charges as Record<string, Record<string, unknown>>[]
        )[0];
        const split = charge.last_transaction.split as Record<
          string,
          unknown
        >[];
        split[1].recipient = { id: "rp_someoneElse01" };
      },
    ],
  ])("flags %s as a mismatch and never as paid", (_label, change) => {
    expect(
      decideGiftOrderTransition(card, order("order-card-paid", change), now)
        .kind,
    ).toBe("MISMATCH");
  });

  it("flags an order that is not the stored provider order", () => {
    expect(
      decideGiftOrderTransition(
        { ...card, providerOrderId: "or_fixtureOrder9999" },
        order("order-card-paid"),
        now,
      ).kind,
    ).toBe("MISMATCH");
  });

  it("accepts the order found by code when the creation outcome was unknown", () => {
    expect(
      decideGiftOrderTransition(
        { ...card, providerOrderId: null },
        order("order-card-paid"),
        now,
      ).kind,
    ).toBe("PAID");
  });
});

const declined: PagarmeChargeObservation = readPagarmeCharge({
  id: "ch_fixtureDeclined01",
  amount: 1219,
  status: "failed",
  payment_method: "credit_card",
  last_transaction: { status: "not_authorized" },
});

function charge(
  change: Partial<PagarmeChargeObservation>,
): PagarmeChargeObservation {
  return { ...declined, ...change };
}

describe("card decline classification", () => {
  // Calibrated against the real antifraud-declined live charge (2x, 1219
  // cents): the acquirer answered "0000" (approved), the verdict is in
  // last_transaction.antifraud_response.status and paid_amount is absent.
  it("reads the real antifraud refusal as ANTIFRAUD with no capture", () => {
    const fixture = JSON.parse(
      readFileSync(
        new URL(
          "./__fixtures__/pagarmeChargeAntifraudReproved.json",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    expect(fixture).not.toHaveProperty("paid_amount");
    const charge = readPagarmeCharge(fixture);
    expect(charge).toMatchObject({
      status: "failed",
      transactionStatus: "not_authorized",
      paidAmountCents: null,
      acquirerReturnCode: "0000",
      antifraudStatus: "reproved",
    });
    expect(classifyCardDecline(charge)).toEqual({
      reason: "ANTIFRAUD",
      noCaptureConfirmed: true,
    });
  });

  it("never reads the approved acquirer code 0000 as a card or issuer refusal", () => {
    expect(
      classifyCardDecline(charge({ acquirerReturnCode: "0000" })).reason,
    ).toBe("UNKNOWN");
    expect(
      classifyCardDecline(
        charge({ acquirerReturnCode: "0000", antifraudStatus: "reproved" }),
      ).reason,
    ).toBe("ANTIFRAUD");
  });

  it("matches the antifraud verdict case-insensitively and ahead of any code", () => {
    expect(
      classifyCardDecline(
        charge({ antifraudStatus: "reproved", acquirerReturnCode: "51" }),
      ).reason,
    ).toBe("ANTIFRAUD");
    expect(
      classifyCardDecline(
        readPagarmeCharge({
          id: "ch_fixtureDeclined02",
          amount: 1219,
          status: "failed",
          payment_method: "credit_card",
          last_transaction: {
            status: "failed",
            antifraud_response: { status: "REPROVED" },
          },
        }),
      ).reason,
    ).toBe("ANTIFRAUD");
    expect(
      classifyCardDecline(charge({ antifraudStatus: "approved" })).reason,
    ).toBe("UNKNOWN");
  });

  it.each(["14", "54", "6P", "N7", "1011", "1001", "1045"])(
    "reads acquirer code %s as CARD_DATA",
    (code) => {
      expect(
        classifyCardDecline(charge({ acquirerReturnCode: code })).reason,
      ).toBe("CARD_DATA");
    },
  );

  it.each([
    "05",
    "5",
    "51",
    "57",
    "59",
    "62",
    "63",
    "1000",
    "1004",
    "1016",
    "1019",
    "1022",
    "2000",
  ])(
    "reads acquirer code %s as ISSUER, including issuer fraud suspicion",
    (code) => {
      expect(
        classifyCardDecline(charge({ acquirerReturnCode: code })).reason,
      ).toBe("ISSUER");
    },
  );

  it.each([null, "", "99", "9999", "AB"])(
    "reads acquirer code %s as UNKNOWN",
    (code) => {
      expect(
        classifyCardDecline(charge({ acquirerReturnCode: code })).reason,
      ).toBe("UNKNOWN");
    },
  );

  it("confirms no capture only for a failed charge, a refused transaction and nothing paid", () => {
    expect(classifyCardDecline(charge({})).noCaptureConfirmed).toBe(true);
    for (const transactionStatus of ["not_authorized", "failed", "voided"])
      expect(
        classifyCardDecline(charge({ transactionStatus, paidAmountCents: 0 }))
          .noCaptureConfirmed,
      ).toBe(true);
    for (const change of [
      { paidAmountCents: 1 },
      { paidAmountCents: 1219 },
      { status: "canceled" },
      { status: "pending" },
      { transactionStatus: "captured" },
      { transactionStatus: "authorized_pending_capture" },
      { transactionStatus: null },
    ] satisfies Partial<PagarmeChargeObservation>[])
      expect(classifyCardDecline(charge(change)).noCaptureConfirmed).toBe(
        false,
      );
  });

  it("attaches the decline only to a failed card order", () => {
    const failedPix = order("order-pix-canceled", (raw) => {
      raw.status = "failed";
      (raw.charges as ChargeJson[])[0].status = "failed";
    });
    expect(decideGiftOrderTransition(pix, failedPix, now)).toEqual({
      kind: "CLOSED",
      reason: "FAILED",
    });
    const antifraud = order("order-card-failed", (raw) => {
      const transaction = (raw.charges as ChargeJson[])[0].last_transaction;
      transaction.status = "failed";
      transaction.antifraud_response = { status: "reproved" };
    });
    expect(
      decideGiftOrderTransition(
        {
          ...card,
          attemptId: "checkout-fixture-3",
          providerOrderId: "or_fixtureOrder0003",
        },
        antifraud,
        now,
      ),
    ).toEqual({
      kind: "CLOSED",
      reason: "FAILED",
      decline: { reason: "ANTIFRAUD", noCaptureConfirmed: true },
    });
  });

  it.each<[CardDecline, string]>([
    [
      { reason: "ANTIFRAUD", noCaptureConfirmed: true },
      "CARD_DECLINED_ANTIFRAUD_NO_CAPTURE",
    ],
    [
      { reason: "ANTIFRAUD", noCaptureConfirmed: false },
      "CARD_DECLINED_ANTIFRAUD",
    ],
    [
      { reason: "CARD_DATA", noCaptureConfirmed: false },
      "CARD_DECLINED_CARD_DATA",
    ],
    [
      { reason: "ISSUER", noCaptureConfirmed: true },
      "CARD_DECLINED_ISSUER_NO_CAPTURE",
    ],
    [{ reason: "UNKNOWN", noCaptureConfirmed: false }, "CARD_DECLINED_UNKNOWN"],
  ])(
    "stores %o as the operation error code %s and reads it back",
    (decline, code) => {
      expect(cardDeclineErrorCode(decline)).toBe(code);
      expect(code).toMatch(/^[A-Z0-9_]{1,64}$/);
      expect(readCardDeclineErrorCode(code)).toEqual(decline);
    },
  );

  it("reads no decline from other operation error codes", () => {
    for (const code of [
      null,
      "ORDER_FAILED",
      "PROVIDER_REJECTED",
      "CARD_DECLINED_",
      "CARD_DECLINED_OTHER",
      "CARD_DECLINED_ISSUER_EXTRA",
    ])
      expect(readCardDeclineErrorCode(code)).toBeNull();
  });
});
