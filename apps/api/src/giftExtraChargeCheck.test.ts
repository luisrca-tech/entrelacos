import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { GiftCheckoutOrderBinding } from "./giftCheckoutLifecycle";
import {
  findGiftExtraCharges,
  giftExtraChargeAlert,
} from "./giftExtraChargeCheck";
import {
  type PagarmeChargeObservation,
  readPagarmeOrder,
} from "./pagarmeOrderClient";

const paidOrder = readPagarmeOrder(
  JSON.parse(
    readFileSync(
      new URL("./__fixtures__/pagarme/order-card-paid.json", import.meta.url),
      "utf8",
    ),
  ),
);
const knownCharge = paidOrder.charges[0];

function charge(
  change: Partial<PagarmeChargeObservation>,
): PagarmeChargeObservation {
  return { ...knownCharge, ...change };
}

const extraPaid = charge({ id: "ch_fixtureExtra0002" });
const extraFailed = charge({
  id: "ch_fixtureExtra0003",
  status: "failed",
  paidAmountCents: null,
});

describe("findGiftExtraCharges", () => {
  it("accepts the known order's single charge", () => {
    expect(findGiftExtraCharges(paidOrder, [knownCharge])).toBeNull();
    expect(findGiftExtraCharges(paidOrder, [])).toBeNull();
  });

  it("reports a charge with the checkout code outside the known order, even unpaid", () => {
    expect(findGiftExtraCharges(paidOrder, [knownCharge, extraFailed])).toEqual(
      {
        cause: "FOREIGN_CHARGE",
        providerOrderId: "or_fixtureOrder0002",
        chargeCount: 2,
        foreignChargeCount: 1,
        paidChargeCount: 1,
        extraPaidCents: 0,
        foreignChargeIds: ["ch_fixtureExtra0003"],
      },
    );
  });

  it("reports a second paid charge from another order with its paid amount", () => {
    expect(findGiftExtraCharges(paidOrder, [knownCharge, extraPaid])).toEqual({
      cause: "MULTIPLE_PAID_CHARGES",
      providerOrderId: "or_fixtureOrder0002",
      chargeCount: 2,
      foreignChargeCount: 1,
      paidChargeCount: 2,
      extraPaidCents: 11890,
      foreignChargeIds: ["ch_fixtureExtra0002"],
    });
  });

  it("treats every charge as foreign when Pagar.me holds no order with the code", () => {
    expect(findGiftExtraCharges(null, [extraPaid])).toMatchObject({
      cause: "FOREIGN_CHARGE",
      providerOrderId: null,
      foreignChargeCount: 1,
      paidChargeCount: 1,
      extraPaidCents: 11890,
    });
  });

  it("only counts paid charges when the order could not be read", () => {
    expect(findGiftExtraCharges(undefined, [knownCharge])).toBeNull();
    expect(
      findGiftExtraCharges(undefined, [knownCharge, extraFailed]),
    ).toBeNull();
    expect(
      findGiftExtraCharges(undefined, [knownCharge, extraPaid]),
    ).toMatchObject({
      cause: "MULTIPLE_PAID_CHARGES",
      providerOrderId: null,
      foreignChargeCount: 0,
      paidChargeCount: 2,
      extraPaidCents: 11890,
    });
  });

  it("counts a charge as paid by its status or by a paid amount (refunded later)", () => {
    const refunded = charge({
      id: "ch_fixtureExtra0004",
      status: "canceled",
      paidAmountCents: 11890,
    });
    expect(
      findGiftExtraCharges(undefined, [knownCharge, refunded]),
    ).toMatchObject({ paidChargeCount: 2 });
  });
});

describe("giftExtraChargeAlert", () => {
  const binding = {
    siteId: "site-1",
    accountId: "account-1",
    environment: "live",
    attemptId: "checkout-fixture-2",
  } as GiftCheckoutOrderBinding;

  it("keys one critical ORDER_MISMATCH alert per checkout, with the reason in details", () => {
    const finding = findGiftExtraCharges(paidOrder, [knownCharge, extraPaid]);
    if (!finding) throw new Error("expected a finding");
    expect(giftExtraChargeAlert(binding, finding)).toEqual({
      kind: "ORDER_MISMATCH",
      severity: "critical",
      environment: "live",
      siteId: "site-1",
      accountId: "account-1",
      checkoutAttemptId: "checkout-fixture-2",
      paymentReference: "extra-charge:checkout-fixture-2",
      dedupe: "EVER",
      details: {
        reason: "EXTRA_PROVIDER_CHARGE",
        cause: "MULTIPLE_PAID_CHARGES",
        providerOrderId: "or_fixtureOrder0002",
        chargeCount: 2,
        foreignChargeCount: 1,
        paidChargeCount: 2,
        amountCents: 11890,
        foreignChargeIds: "ch_fixtureExtra0002",
      },
    });
  });

  it("bounds the listed foreign charge ids", () => {
    const many = Array.from({ length: 12 }, (_, index) =>
      charge({ id: `ch_fixtureMany${String(index).padStart(4, "0")}` }),
    );
    const finding = findGiftExtraCharges(paidOrder, many);
    if (!finding) throw new Error("expected a finding");
    const ids = String(
      giftExtraChargeAlert(binding, finding).details?.foreignChargeIds,
    );
    expect(ids.split(",")).toHaveLength(8);
    expect(giftExtraChargeAlert(binding, finding).details).toMatchObject({
      foreignChargeCount: 12,
    });
  });
});
