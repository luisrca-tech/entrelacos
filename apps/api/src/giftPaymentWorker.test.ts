import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { GiftCheckoutOrderBinding } from "./giftCheckoutLifecycle";
import type { GiftPaymentInboxClaim } from "./giftPaymentInboxRepository";
import { createGiftPaymentWorker } from "./giftPaymentWorker";
import {
  PagarmeRejectedError,
  PagarmeUnknownOutcomeError,
} from "./pagarmeHttpClient";
import { readPagarmeOrder } from "./pagarmeOrderClient";

function order(name: string) {
  return readPagarmeOrder(
    JSON.parse(
      readFileSync(
        new URL(`./__fixtures__/pagarme/${name}.json`, import.meta.url),
        "utf8",
      ),
    ),
  );
}

const binding: GiftCheckoutOrderBinding = {
  siteId: "site-1",
  accountId: "account-1",
  environment: "sandbox",
  orderId: "order-1",
  attemptId: "checkout-fixture-1",
  quoteId: "quote-1",
  providerOrderId: "or_fixtureOrder0001",
  method: "PIX",
  installments: 1,
  totalCents: 10369,
  nominalCents: 10000,
  commissionCents: 200,
  coupleSplitCents: 10000,
  coupleRecipientId: "rp_fixtureRecipient01",
  quoteExpiresAt: "2026-11-18T12:05:00.000Z",
  pixExpiresAt: "2026-11-18T12:30:00.000Z",
};

function claim(
  change: Partial<GiftPaymentInboxClaim> = {},
): GiftPaymentInboxClaim {
  return {
    eventId: "event-1",
    siteId: "site-1",
    accountId: "account-1",
    environment: "sandbox",
    eventType: "ORDER_PAID",
    payload: {
      checkoutId: "or_fixtureOrder0001",
      paymentId: "ch_fixtureCharge001",
      externalReference: "checkout-fixture-1",
    },
    leaseToken: "lease-1",
    attempts: 1,
    ...change,
  };
}

function harness(next: GiftPaymentInboxClaim | null = claim()) {
  const inbox = {
    claimNext: vi.fn(async () => next),
    complete: vi.fn(async () => {}),
    defer: vi.fn(async () => "RETRY" as const),
  };
  const orders = {
    getOrder: vi.fn(async () => order("order-pix-paid")),
    findOrderByCode: vi.fn(async () => order("order-pix-paid")),
  };
  const posting = {
    applyOrderTransition: vi.fn(async () => ({
      outcome: "POSTED" as const,
      paymentId: "payment-1",
      ledgerEntryId: "ledger-1",
    })),
  };
  const checkouts = {
    loadBinding: vi.fn(async () => binding),
    bindRecoveredOrder: vi.fn(async () => {}),
    closeMissingOrder: vi.fn(async () => {}),
  };
  const chargeAudit = {
    findChargesByCode: vi.fn(
      async (_code: string) => order("order-pix-paid").charges,
    ),
    openAlert: vi.fn(async () => true),
  };
  const refreshReceiving = vi.fn(async () => {});
  const scheduleAnticipationCheck = vi.fn(async () => {});
  const observe = vi.fn();
  const worker = createGiftPaymentWorker({
    inbox,
    checkouts,
    orders,
    posting,
    chargeAudit,
    refreshReceiving,
    scheduleAnticipationCheck,
    observe,
    now: () => new Date("2026-11-18T12:04:00.000Z"),
  });
  return {
    worker,
    inbox,
    orders,
    posting,
    checkouts,
    chargeAudit,
    refreshReceiving,
    scheduleAnticipationCheck,
    observe,
  };
}

describe("gift payment worker", () => {
  it("re-reads GET /orders/{id} before posting and posts the re-read order", async () => {
    const { worker, orders, posting, inbox } = harness();
    expect(await worker.processNextReceivedPayment()).toEqual({
      kind: "POSTED",
    });
    expect(orders.getOrder).toHaveBeenCalledWith("or_fixtureOrder0001");
    expect(orders.getOrder.mock.invocationCallOrder[0]).toBeLessThan(
      posting.applyOrderTransition.mock.invocationCallOrder[0],
    );
    expect(posting.applyOrderTransition).toHaveBeenCalledWith({
      binding,
      providerOrderId: "or_fixtureOrder0001",
      transition: {
        kind: "PAID",
        chargeId: "ch_fixtureCharge001",
        paidCents: 10369,
        coupleSplitCents: 10000,
      },
      eventId: "event-1",
      observedAt: new Date("2026-11-18T12:04:00.000Z"),
    });
    expect(inbox.complete).toHaveBeenCalledWith(expect.anything(), "payment-1");
  });

  it("does not credit when the re-read order is still pending, whatever the webhook said", async () => {
    const values = harness();
    values.orders.getOrder.mockResolvedValue(order("order-pix-pending"));
    await values.worker.processNextReceivedPayment();
    expect(values.posting.applyOrderTransition).toHaveBeenCalledWith(
      expect.objectContaining({ transition: { kind: "PENDING" } }),
    );
  });

  it("reports a failed claim distinctly from a deferred event", async () => {
    const values = harness();
    values.inbox.claimNext.mockRejectedValue(new Error("connection lost"));
    expect(await values.worker.processNextReceivedPayment()).toEqual({
      kind: "CLAIM_FAILED",
    });
    expect(values.inbox.defer).not.toHaveBeenCalled();
    expect(values.inbox.complete).not.toHaveBeenCalled();
  });

  it("defers (retries) when Pagar.me cannot be read, posting nothing", async () => {
    const values = harness();
    values.orders.getOrder.mockRejectedValue(
      new PagarmeUnknownOutcomeError("server", 502),
    );
    expect(await values.worker.processNextReceivedPayment()).toEqual({
      kind: "RETRY",
    });
    expect(values.inbox.defer).toHaveBeenCalledWith(
      expect.anything(),
      "PROVIDER_READ_UNAVAILABLE",
    );
    expect(values.posting.applyOrderTransition).not.toHaveBeenCalled();
    expect(values.inbox.complete).not.toHaveBeenCalled();
  });

  it("recovers an order by code when the creating call's outcome was unknown", async () => {
    const values = harness(
      claim({
        eventType: "ORDER_RECONCILE",
        payload: { externalReference: "checkout-fixture-1" },
      }),
    );
    values.checkouts.loadBinding.mockResolvedValue({
      ...binding,
      providerOrderId: null,
    });
    await values.worker.processNextReceivedPayment();
    expect(values.orders.findOrderByCode).toHaveBeenCalledWith(
      "checkout-fixture-1",
    );
    expect(values.orders.getOrder).not.toHaveBeenCalled();
    expect(values.checkouts.bindRecoveredOrder).toHaveBeenCalledOnce();
    expect(values.posting.applyOrderTransition).toHaveBeenCalledOnce();
  });

  it("closes an attempt Pagar.me never created once the quote is long expired", async () => {
    const values = harness(
      claim({
        eventType: "ORDER_RECONCILE",
        payload: { externalReference: "checkout-fixture-1" },
      }),
    );
    values.checkouts.loadBinding.mockResolvedValue({
      ...binding,
      providerOrderId: null,
      quoteExpiresAt: "2026-11-18T11:00:00.000Z",
    });
    values.orders.findOrderByCode.mockResolvedValue(null as never);
    await values.worker.processNextReceivedPayment();
    expect(values.checkouts.closeMissingOrder).toHaveBeenCalledOnce();
    expect(values.inbox.complete).toHaveBeenCalledOnce();
  });

  it("refreshes the recipient on recipient.updated", async () => {
    const values = harness(
      claim({
        eventType: "RECIPIENT_UPDATED",
        payload: { accountId: "rp_fixtureRecipient01" },
      }),
    );
    expect(await values.worker.processNextReceivedPayment()).toEqual({
      kind: "OBSERVED",
    });
    expect(values.refreshReceiving).toHaveBeenCalledWith("site-1");
    expect(values.orders.getOrder).not.toHaveBeenCalled();
  });

  it("schedules the account's anticipation check after handling recipient.updated", async () => {
    const values = harness(
      claim({
        eventType: "RECIPIENT_UPDATED",
        payload: { accountId: "rp_fixtureRecipient01" },
      }),
    );
    await values.worker.processNextReceivedPayment();
    expect(values.scheduleAnticipationCheck).toHaveBeenCalledExactlyOnceWith({
      siteId: "site-1",
      accountId: "account-1",
      environment: "sandbox",
    });
    expect(values.refreshReceiving.mock.invocationCallOrder[0]).toBeLessThan(
      values.scheduleAnticipationCheck.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it.each([
    [
      "the Postgres error",
      Object.assign(new Error("undefined table"), { code: "42P01" }),
    ],
    [
      "a query error wrapping it",
      new Error("Failed query", {
        cause: Object.assign(new Error("undefined table"), { code: "42P01" }),
      }),
    ],
  ])(
    "completes recipient.updated and logs when the check table is missing (%s)",
    async (_label, error) => {
      const values = harness(
        claim({
          eventType: "RECIPIENT_UPDATED",
          payload: { accountId: "rp_fixtureRecipient01" },
        }),
      );
      values.scheduleAnticipationCheck.mockRejectedValueOnce(error);
      expect(await values.worker.processNextReceivedPayment()).toEqual({
        kind: "OBSERVED",
      });
      // Migration 0034 not applied yet: the event does not retry for it.
      expect(values.inbox.complete).toHaveBeenCalledOnce();
      expect(values.inbox.defer).not.toHaveBeenCalled();
      expect(values.observe).toHaveBeenCalledExactlyOnceWith({
        level: "warn",
        event: "anticipation_check_schedule_failed",
        operation: "scheduleAnticipationCheck",
        siteId: "site-1",
        errorCode: "ANTICIPATION_CHECK_UNAVAILABLE",
      });
    },
  );

  it("retries recipient.updated when scheduling the check fails for another reason", async () => {
    const values = harness(
      claim({
        eventType: "RECIPIENT_UPDATED",
        payload: { accountId: "rp_fixtureRecipient01" },
      }),
    );
    values.scheduleAnticipationCheck.mockRejectedValueOnce(
      Object.assign(new Error("connection terminated"), { code: "57P01" }),
    );
    expect(await values.worker.processNextReceivedPayment()).toEqual({
      kind: "RETRY",
    });
    expect(values.inbox.complete).not.toHaveBeenCalled();
    expect(values.inbox.defer).toHaveBeenCalledWith(
      expect.anything(),
      "ANTICIPATION_CHECK_UNAVAILABLE",
    );
    expect(values.observe).not.toHaveBeenCalled();
  });

  it("is idle without events", async () => {
    expect(await harness(null).worker.processNextReceivedPayment()).toEqual({
      kind: "IDLE",
    });
  });
});

describe("gift payment worker charge audit", () => {
  const reconcile = () =>
    claim({
      eventType: "ORDER_RECONCILE",
      payload: { externalReference: "checkout-fixture-1" },
    });
  const knownCharge = order("order-pix-paid").charges[0];
  const extraPaid = { ...knownCharge, id: "ch_fixtureExtra0001" };
  const knownTransition = {
    kind: "PAID",
    chargeId: "ch_fixtureCharge001",
    paidCents: 10369,
    coupleSplitCents: 10000,
  };

  it("reads the charges by checkout code on a reconcile and accepts the order's own charge", async () => {
    const values = harness(reconcile());
    expect(await values.worker.processNextReceivedPayment()).toEqual({
      kind: "POSTED",
    });
    expect(
      values.chargeAudit.findChargesByCode,
    ).toHaveBeenCalledExactlyOnceWith("checkout-fixture-1");
    expect(values.chargeAudit.openAlert).not.toHaveBeenCalled();
    expect(values.observe).not.toHaveBeenCalled();
  });

  it("does not read charges for webhook events", async () => {
    const values = harness();
    await values.worker.processNextReceivedPayment();
    expect(values.chargeAudit.findChargesByCode).not.toHaveBeenCalled();
  });

  it("alerts on an extra paid charge from another order and credits only the known order", async () => {
    const values = harness(reconcile());
    values.chargeAudit.findChargesByCode.mockResolvedValue([
      knownCharge,
      extraPaid,
    ]);
    expect(await values.worker.processNextReceivedPayment()).toEqual({
      kind: "POSTED",
    });
    expect(values.chargeAudit.openAlert).toHaveBeenCalledExactlyOnceWith(
      binding,
      expect.objectContaining({
        cause: "MULTIPLE_PAID_CHARGES",
        foreignChargeIds: ["ch_fixtureExtra0001"],
        extraPaidCents: 10369,
      }),
    );
    expect(values.posting.applyOrderTransition).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        providerOrderId: "or_fixtureOrder0001",
        transition: knownTransition,
      }),
    );
    expect(values.observe).toHaveBeenCalledExactlyOnceWith({
      level: "error",
      event: "gift_extra_charge_detected",
      operation: "findChargesByCode",
      siteId: "site-1",
      errorCode: "MULTIPLE_PAID_CHARGES",
    });
  });

  it("alerts on an unpaid extra charge with the same code", async () => {
    const values = harness(reconcile());
    values.chargeAudit.findChargesByCode.mockResolvedValue([
      knownCharge,
      { ...extraPaid, status: "failed", paidAmountCents: null },
    ]);
    await values.worker.processNextReceivedPayment();
    expect(values.chargeAudit.openAlert).toHaveBeenCalledExactlyOnceWith(
      binding,
      expect.objectContaining({ cause: "FOREIGN_CHARGE" }),
    );
  });

  it("logs nothing new when the checkout's alert already exists", async () => {
    const values = harness(reconcile());
    values.chargeAudit.findChargesByCode.mockResolvedValue([
      knownCharge,
      extraPaid,
    ]);
    values.chargeAudit.openAlert.mockResolvedValue(false);
    expect(await values.worker.processNextReceivedPayment()).toEqual({
      kind: "POSTED",
    });
    expect(values.chargeAudit.openAlert).toHaveBeenCalledOnce();
    expect(values.observe).not.toHaveBeenCalled();
  });

  it.each([
    [
      "an unknown outcome",
      new PagarmeUnknownOutcomeError("server", 500),
      "CHARGE_LOOKUP_UNAVAILABLE",
    ],
    [
      "an unreadable body",
      new PagarmeUnknownOutcomeError("invalid_response"),
      "CHARGE_LOOKUP_UNAVAILABLE",
    ],
    [
      "a rejection",
      new PagarmeRejectedError(401, null, null),
      "CHARGE_LOOKUP_REJECTED",
    ],
  ])(
    "logs a failed charge lookup (%s) and still reconciles the order",
    async (_label, error, errorCode) => {
      const values = harness(reconcile());
      values.chargeAudit.findChargesByCode.mockRejectedValue(error);
      expect(await values.worker.processNextReceivedPayment()).toEqual({
        kind: "POSTED",
      });
      expect(values.posting.applyOrderTransition).toHaveBeenCalledOnce();
      expect(values.inbox.complete).toHaveBeenCalledOnce();
      expect(values.inbox.defer).not.toHaveBeenCalled();
      expect(values.chargeAudit.openAlert).not.toHaveBeenCalled();
      expect(values.observe).toHaveBeenCalledExactlyOnceWith({
        level: "warn",
        event: "gift_extra_charge_check_failed",
        operation: "findChargesByCode",
        siteId: "site-1",
        errorCode,
      });
    },
  );

  it("logs a failed alert write and still reconciles the order", async () => {
    const values = harness(reconcile());
    values.chargeAudit.findChargesByCode.mockResolvedValue([
      knownCharge,
      extraPaid,
    ]);
    values.chargeAudit.openAlert.mockRejectedValue(new Error("db down"));
    expect(await values.worker.processNextReceivedPayment()).toEqual({
      kind: "POSTED",
    });
    expect(values.observe).toHaveBeenCalledExactlyOnceWith({
      level: "warn",
      event: "gift_extra_charge_check_failed",
      operation: "openExtraChargeAlert",
      siteId: "site-1",
      errorCode: "EXTRA_CHARGE_ALERT_UNAVAILABLE",
    });
  });

  it("still alerts on two paid charges when the order itself cannot be read, and retries the order", async () => {
    const values = harness(reconcile());
    values.orders.getOrder.mockRejectedValue(
      new PagarmeUnknownOutcomeError("invalid_response"),
    );
    values.chargeAudit.findChargesByCode.mockResolvedValue([
      knownCharge,
      extraPaid,
    ]);
    expect(await values.worker.processNextReceivedPayment()).toEqual({
      kind: "RETRY",
    });
    expect(values.chargeAudit.openAlert).toHaveBeenCalledExactlyOnceWith(
      binding,
      expect.objectContaining({
        cause: "MULTIPLE_PAID_CHARGES",
        providerOrderId: null,
      }),
    );
    expect(values.posting.applyOrderTransition).not.toHaveBeenCalled();
    expect(values.inbox.defer).toHaveBeenCalledWith(
      expect.anything(),
      "PROVIDER_READ_UNAVAILABLE",
    );
  });

  it("does not alert on the order's own charge when the order cannot be read", async () => {
    const values = harness(reconcile());
    values.orders.getOrder.mockRejectedValue(
      new PagarmeUnknownOutcomeError("server", 500),
    );
    await values.worker.processNextReceivedPayment();
    expect(values.chargeAudit.findChargesByCode).toHaveBeenCalledOnce();
    expect(values.chargeAudit.openAlert).not.toHaveBeenCalled();
  });

  it("alerts on a charge left behind before closing an attempt with no order", async () => {
    const values = harness(reconcile());
    values.checkouts.loadBinding.mockResolvedValue({
      ...binding,
      providerOrderId: null,
      quoteExpiresAt: "2026-11-18T11:00:00.000Z",
    });
    values.orders.findOrderByCode.mockResolvedValue(null as never);
    values.chargeAudit.findChargesByCode.mockResolvedValue([extraPaid]);
    await values.worker.processNextReceivedPayment();
    expect(values.chargeAudit.openAlert).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ providerOrderId: null }),
      expect.objectContaining({ cause: "FOREIGN_CHARGE" }),
    );
    expect(values.checkouts.closeMissingOrder).toHaveBeenCalledOnce();
  });

  it("does not read charges while an order may still appear by code", async () => {
    const values = harness(reconcile());
    values.checkouts.loadBinding.mockResolvedValue({
      ...binding,
      providerOrderId: null,
    });
    values.orders.findOrderByCode.mockResolvedValue(null as never);
    expect(await values.worker.processNextReceivedPayment()).toEqual({
      kind: "RETRY",
    });
    expect(values.chargeAudit.findChargesByCode).not.toHaveBeenCalled();
  });

  it("does not audit charges against an order whose code is not the checkout's", async () => {
    const values = harness(reconcile());
    values.checkouts.loadBinding.mockResolvedValue({
      ...binding,
      providerOrderId: null,
    });
    values.orders.findOrderByCode.mockResolvedValue({
      ...order("order-pix-paid"),
      code: "another-checkout",
    });
    expect(await values.worker.processNextReceivedPayment()).toEqual({
      kind: "RETRY",
    });
    expect(values.chargeAudit.findChargesByCode).not.toHaveBeenCalled();
  });
});
