import type {
  GiftCheckoutCreateResult,
  GiftCheckoutPix,
  GiftCheckoutStatus,
  GiftQuote,
  PublicGiftItem,
} from "@entrelacos/contracts";
import { allocateGiftInstallmentCents } from "@entrelacos/contracts";
import { describe, expect, it } from "vitest";
import {
  createGiftCheckoutState,
  type GiftCheckoutEvent,
  type GiftCheckoutState,
  giftCheckoutReducer,
} from "./giftCheckoutState";

const gift: PublicGiftItem = {
  id: "gift-a",
  siteId: "wedding-a",
  title: "Lua de mel",
  description: "Uma contribuição simbólica",
  nominalCents: 10_000,
  currency: "BRL",
  image: null,
  sortOrder: 0,
};
const quote: GiftQuote = {
  id: "quote-a",
  giftId: gift.id,
  siteId: gift.siteId,
  title: gift.title,
  method: "PIX",
  currency: "BRL",
  nominalCents: 10_000,
  commissionBasisPoints: 200,
  commissionCents: 200,
  processingCents: 300,
  totalCents: 10_500,
  policyVersion: "policy-a",
  expiresAt: "2026-10-12T18:05:00.000Z",
  mode: "sandbox",
};
const pix: GiftCheckoutPix = {
  qrCode: "00020126580014br.gov.bcb.pix0136checkout-a",
  qrCodeUrl: "https://sandbox.example.test/pix/checkout-a.png",
  expiresAt: "2026-10-12T18:30:00.000Z",
};
const checkout: GiftCheckoutCreateResult = {
  checkoutId: "checkout-a",
  status: "AWAITING_PAYMENT",
  pix,
};
const now = "2026-10-12T18:00:00.000Z";
const recoveryToken = "A".repeat(43);
const otherRecoveryToken = `${"B".repeat(42)}E`;
const pending = {
  quoteId: quote.id,
  requestId: "request-a",
  recoveryToken,
  method: quote.method,
  mode: quote.mode,
};
const awaitingStatus: GiftCheckoutStatus = {
  siteId: gift.siteId,
  quoteId: quote.id,
  requestId: pending.requestId,
  checkoutId: checkout.checkoutId,
  method: quote.method,
  mode: "sandbox",
  state: "AWAITING_PAYMENT",
  observedAt: now,
  closedReason: null,
  mayStartNewAttempt: false,
  pix,
};

function selected(): GiftCheckoutState {
  return giftCheckoutReducer(createGiftCheckoutState(), {
    type: "SELECT_GIFT",
    gift,
  });
}

function quoting(): GiftCheckoutState {
  return giftCheckoutReducer(selected(), {
    type: "SELECT_METHOD",
    method: "PIX",
  });
}

function ready(): GiftCheckoutState {
  const state = quoting();
  return giftCheckoutReducer(state, {
    type: "QUOTE_RESOLVED",
    quote,
    revision: state.revision,
  });
}

function creating(): GiftCheckoutState {
  return giftCheckoutReducer(ready(), {
    type: "CHECKOUT_STARTED",
    recoveryToken,
    requestId: "request-a",
    now,
  });
}

describe("gift checkout selection and quotation", () => {
  it("starts without a fabricated gift, quote, request or checkout", () => {
    expect(createGiftCheckoutState()).toEqual({
      gift: null,
      method: null,
      installmentCount: 1,
      quote: null,
      checkout: null,
      phase: "IDLE",
      revision: 0,
      requestId: null,
      recoveryToken: null,
      pending: null,
      pendingSiteId: null,
      checkoutStatus: null,
      error: null,
      notice: null,
      decline: null,
    });
  });

  it("re-quotes with a notice when a V1 reservation is refused", () => {
    const state = giftCheckoutReducer(creating(), {
      type: "CHECKOUT_FAILED",
      message: "Os valores foram atualizados.",
      unknown: false,
      invalidateQuote: true,
      requote: true,
    });
    expect(state).toMatchObject({
      phase: "QUOTING",
      quote: null,
      error: null,
      notice: "Os valores foram atualizados.",
      revision: creating().revision + 1,
    });
  });

  it("keeps a declined card as a decline, not a notice, through the re-quote", () => {
    const decline = { reason: "ISSUER", noCaptureConfirmed: true } as const;
    const declined = giftCheckoutReducer(creating(), {
      type: "CHECKOUT_FAILED",
      message: "O banco recusou o pagamento.",
      unknown: false,
      invalidateQuote: true,
      requote: true,
      decline,
    });
    expect(declined).toMatchObject({
      phase: "QUOTING",
      quote: null,
      error: null,
      notice: null,
      decline,
    });
    const requoted = giftCheckoutReducer(declined, {
      type: "QUOTE_RESOLVED",
      quote,
      revision: declined.revision,
    });
    expect(requoted).toMatchObject({ phase: "READY", decline });
    // Time alone never clears it: a later quote failure keeps it too.
    expect(
      giftCheckoutReducer(declined, {
        type: "QUOTE_FAILED",
        message: "x",
        revision: declined.revision,
      }).decline,
    ).toEqual(decline);
  });

  it("clears the decline on a card edit, a method or installment change and a new submission", () => {
    const decline = { reason: "CARD_DATA", noCaptureConfirmed: false } as const;
    const declined = giftCheckoutReducer(
      giftCheckoutReducer(creating(), {
        type: "CHECKOUT_FAILED",
        message: "x",
        unknown: false,
        invalidateQuote: true,
        requote: true,
        decline,
      }),
      { type: "QUOTE_RESOLVED", quote, revision: creating().revision + 1 },
    );
    expect(declined.decline).toEqual(decline);
    expect(giftCheckoutReducer(declined, { type: "CARD_EDITED" }).decline).toBe(
      null,
    );
    expect(
      giftCheckoutReducer(declined, {
        type: "SELECT_METHOD",
        method: "CREDIT_CARD",
      }).decline,
    ).toBe(null);
    expect(
      giftCheckoutReducer(
        {
          ...declined,
          method: "CREDIT_CARD",
          quote: {
            ...quote,
            method: "CREDIT_CARD",
            installmentOptions: [
              {
                installmentCount: 2,
                totalCents: 10_600,
                installmentSurchargeCents: 100,
                installmentCents: allocateGiftInstallmentCents(10_600, 2),
              },
            ],
          },
        },
        { type: "SELECT_METHOD", method: "CREDIT_CARD", installmentCount: 2 },
      ).decline,
    ).toBe(null);
    expect(
      giftCheckoutReducer(declined, {
        type: "CHECKOUT_STARTED",
        recoveryToken: otherRecoveryToken,
        requestId: "request-b",
        now,
      }).decline,
    ).toBe(null);
    // Re-clicking the selected method with a live quote is not a change.
    expect(
      giftCheckoutReducer(declined, {
        type: "SELECT_METHOD",
        method: "PIX",
        now,
      }).decline,
    ).toEqual(decline);
  });

  it("resets all previous payment choices when selecting another gift", () => {
    const state = giftCheckoutReducer(creating(), {
      type: "CHECKOUT_FAILED",
      message: "Tente novamente.",
      unknown: false,
    });
    const next = giftCheckoutReducer(state, {
      type: "SELECT_GIFT",
      gift: { ...gift, id: "gift-b" },
    });
    expect(next).toEqual({
      ...createGiftCheckoutState(),
      gift: { ...gift, id: "gift-b" },
      phase: "SELECTED",
      revision: state.revision + 1,
    });
  });

  it("requires a gift before choosing a payment method", () => {
    const state = createGiftCheckoutState();
    expect(
      giftCheckoutReducer(state, { type: "SELECT_METHOD", method: "PIX" }),
    ).toBe(state);
  });

  it("invalidates the old quote and request when the method changes", () => {
    const state = giftCheckoutReducer(creating(), {
      type: "CHECKOUT_FAILED",
      message: "Tente novamente.",
      unknown: false,
    });
    const next = giftCheckoutReducer(state, {
      type: "SELECT_METHOD",
      method: "CREDIT_CARD",
    });
    expect(next).toMatchObject({
      gift,
      method: "CREDIT_CARD",
      phase: "QUOTING",
      revision: state.revision + 1,
      quote: null,
      requestId: null,
      checkout: null,
      error: null,
    });
    expect(
      giftCheckoutReducer(next, {
        type: "CHECKOUT_STARTED",
        requestId: "request-b",
        recoveryToken: otherRecoveryToken,
        now,
      }),
    ).toBe(next);
  });

  it.each([
    { gift: { ...gift, accountId: "private-account" } },
    { gift: { ...gift, nominalCents: -1 } },
    { gift: { ...gift, image: { url: "javascript:alert(1)", alt: "Imagem" } } },
  ])("refuses a gift outside the strict public contract", (payload) => {
    const state = selected();
    expect(
      giftCheckoutReducer(state, { type: "SELECT_GIFT", ...payload } as never),
    ).toBe(state);
  });

  it("refuses an unsupported payment method", () => {
    const state = selected();
    expect(
      giftCheckoutReducer(state, {
        type: "SELECT_METHOD",
        method: "BOLETO",
      } as never),
    ).toBe(state);
  });

  it.each([
    ["old generation", { revision: 1 }],
    ["another wedding", { quote: { ...quote, siteId: "wedding-b" } }],
    ["another gift", { quote: { ...quote, giftId: "gift-b" } }],
    ["another method", { quote: { ...quote, method: "CREDIT_CARD" } }],
    ["disabled provider", { quote: { ...quote, mode: "disabled" } }],
    ["private fields", { quote: { ...quote, walletId: "private-wallet" } }],
    ["invalid allocation", { quote: { ...quote, totalCents: 1 } }],
    ["invalid expiry", { quote: { ...quote, expiresAt: "not-a-date" } }],
  ])("ignores a quote callback with %s", (_label, changes) => {
    const state = quoting();
    expect(
      giftCheckoutReducer(state, {
        type: "QUOTE_RESOLVED",
        quote,
        revision: state.revision,
        ...changes,
      } as never),
    ).toBe(state);
  });

  it("accepts the server quote after a legitimate catalog price edit", () => {
    const state = quoting();
    const updatedQuote = {
      ...quote,
      title: "Lua de mel atualizada",
      nominalCents: 12_500,
      commissionCents: 250,
      processingCents: 350,
      totalCents: 13_100,
      mode: "live" as const,
    };
    const next = giftCheckoutReducer(state, {
      type: "QUOTE_RESOLVED",
      quote: updatedQuote,
      revision: state.revision,
    });
    expect(next).toMatchObject({ phase: "READY", quote: updatedQuote });
    expect(next.gift?.nominalCents).toBe(10_000);
  });

  it("ignores a quote failure from a previous generation", () => {
    const state = quoting();
    expect(
      giftCheckoutReducer(state, {
        type: "QUOTE_FAILED",
        message: "Erro anterior.",
        revision: state.revision - 1,
      }),
    ).toBe(state);
    expect(
      giftCheckoutReducer(state, {
        type: "QUOTE_FAILED",
        message: "Não foi possível atualizar o valor.",
        revision: state.revision,
      }),
    ).toMatchObject({
      phase: "SELECTED",
      quote: null,
      requestId: null,
      error: "Não foi possível atualizar o valor.",
    });
  });

  it("ignores completed quote callbacks outside the quoting phase", () => {
    const state = ready();
    expect(
      giftCheckoutReducer(state, {
        type: "QUOTE_RESOLVED",
        quote: { ...quote, id: "quote-b" },
        revision: state.revision,
      }),
    ).toBe(state);
    expect(
      giftCheckoutReducer(state, {
        type: "QUOTE_FAILED",
        message: "Erro tardio.",
        revision: state.revision,
      }),
    ).toBe(state);
  });
});

describe("gift checkout attempt", () => {
  it("starts only with a valid unexpired quote and request", () => {
    expect(creating()).toMatchObject({
      phase: "CREATING",
      requestId: "request-a",
      recoveryToken,
      pending,
      pendingSiteId: gift.siteId,
      quote,
      checkout: null,
      error: null,
    });
  });

  it.each(["", "invalid date", "2026-13-01T00:00:00.000Z"])(
    "refuses an invalid attempt time %s",
    (time) => {
      const state = ready();
      expect(
        giftCheckoutReducer(state, {
          type: "CHECKOUT_STARTED",
          recoveryToken,
          requestId: "request-a",
          now: time,
        }),
      ).toBe(state);
    },
  );

  it.each([quote.expiresAt, "2026-10-12T18:05:00.001Z"])(
    "requires a new quote at or after expiry %s",
    (time) => {
      const next = giftCheckoutReducer(ready(), {
        type: "CHECKOUT_STARTED",
        recoveryToken,
        requestId: "request-a",
        now: time,
      });
      expect(next).toMatchObject({
        phase: "SELECTED",
        quote: null,
        requestId: null,
        checkout: null,
        error:
          "O valor precisa ser atualizado. Escolha novamente a forma de pagamento.",
      });
    },
  );

  it.each(["", "request with spaces", "../request"])(
    "refuses invalid request identity %s",
    (requestId) => {
      const state = ready();
      expect(
        giftCheckoutReducer(state, {
          type: "CHECKOUT_STARTED",
          recoveryToken,
          requestId,
          now,
        }),
      ).toBe(state);
    },
  );

  it.each([
    { quote: { ...quote, mode: "disabled" } },
    { quote: { ...quote, totalCents: -1 } },
    { quote: { ...quote, giftId: "gift-b" } },
    { quote: { ...quote, siteId: "wedding-b" } },
    { method: "CREDIT_CARD" },
  ])("revalidates quote authority when starting an attempt", (changes) => {
    const state = { ...ready(), ...changes } as GiftCheckoutState;
    expect(
      giftCheckoutReducer(state, {
        type: "CHECKOUT_STARTED",
        recoveryToken,
        requestId: "request-a",
        now,
      }),
    ).toBe(state);
  });

  it("preserves the request and recovery token across duplicate clicks and a known failure retry", () => {
    const active = creating();
    expect(
      giftCheckoutReducer(active, {
        type: "CHECKOUT_STARTED",
        requestId: "request-b",
        recoveryToken: otherRecoveryToken,
        now,
      }),
    ).toBe(active);
    const retryable = giftCheckoutReducer(active, {
      type: "CHECKOUT_FAILED",
      message: "Tente novamente.",
      unknown: false,
    });
    expect(retryable).toMatchObject({
      phase: "READY",
      requestId: "request-a",
      recoveryToken,
      pending,
      quote,
      error: "Tente novamente.",
    });
    expect(
      giftCheckoutReducer(retryable, {
        type: "CHECKOUT_STARTED",
        requestId: "request-b",
        recoveryToken: otherRecoveryToken,
        now,
      }),
    ).toMatchObject({
      phase: "CREATING",
      requestId: "request-a",
      recoveryToken,
      pending,
      error: null,
    });
  });

  it("drops invalidated quotes and attempt identity after a known rejection", () => {
    expect(
      giftCheckoutReducer(creating(), {
        type: "CHECKOUT_FAILED",
        message: "Escolha novamente a forma de pagamento.",
        unknown: false,
        invalidateQuote: true,
      }),
    ).toMatchObject({
      phase: "SELECTED",
      quote: null,
      requestId: null,
      recoveryToken: null,
      pending: null,
      pendingSiteId: null,
      checkout: null,
    });
  });

  it("tracks an accepted checkout as pending payment without marking it successful", () => {
    const next = giftCheckoutReducer(creating(), {
      type: "CHECKOUT_RESOLVED",
      checkout,
    });
    expect(next).toMatchObject({
      phase: "UNKNOWN",
      checkout,
      quote,
      pending: { ...pending, giftId: gift.id },
      checkoutStatus: null,
    });
    expect(next).not.toHaveProperty("paid");
    expect(next).not.toHaveProperty("receipt");
    for (const event of [
      { type: "CLOSE" },
      { type: "SELECT_GIFT", gift },
      { type: "SELECT_METHOD", method: "CREDIT_CARD" },
    ] as GiftCheckoutEvent[])
      expect(giftCheckoutReducer(next, event)).toBe(next);
  });

  it.each([
    ["a Pix on a card quote", {}, "CREDIT_CARD"],
    ["a script QR URL", { pix: { ...pix, qrCodeUrl: "javascript:alert(1)" } }],
    [
      "an insecure QR URL",
      { pix: { ...pix, qrCodeUrl: "http://pix.example.test/qr.png" } },
    ],
    ["an unknown state", { status: "CONFIRMED_BY_GUEST" }],
    ["an invalid checkout id", { checkoutId: "../checkout" }],
    ["private fields", { walletId: "private-wallet" }],
  ] as [string, object, GiftQuote["method"]?][])(
    "locks an uncertain attempt for %s without trusting the result",
    (_label, extra, method = "PIX") => {
      const start = creating();
      const state =
        method === "PIX"
          ? start
          : { ...start, quote: { ...quote, method }, method };
      const next = giftCheckoutReducer(state, {
        type: "CHECKOUT_RESOLVED",
        checkout: { ...checkout, ...extra },
      } as never);
      expect(next).toMatchObject({
        phase: "UNKNOWN",
        requestId: "request-a",
        checkout: null,
        error:
          "O pagamento ainda está sendo verificado. Aguarde antes de tentar novamente.",
      });
    },
  );

  it("ignores checkout callbacks outside an active creation", () => {
    const state = ready();
    expect(
      giftCheckoutReducer(state, { type: "CHECKOUT_RESOLVED", checkout }),
    ).toBe(state);
    expect(
      giftCheckoutReducer(state, {
        type: "CHECKOUT_FAILED",
        unknown: false,
        message: "Erro tardio.",
      }),
    ).toBe(state);
  });
});

describe("checkout recovery identity and authoritative status", () => {
  function restored(): GiftCheckoutState {
    return giftCheckoutReducer(createGiftCheckoutState(), {
      type: "RESTORE_UNKNOWN",
      siteId: gift.siteId,
      pending,
    });
  }

  it.each([undefined, "", "A".repeat(42), "_".repeat(43), `${recoveryToken}=`])(
    "requires a canonical 32-byte recovery capability before creation (%s)",
    (token) => {
      const state = ready();
      expect(
        giftCheckoutReducer(state, {
          type: "CHECKOUT_STARTED",
          requestId: "request-a",
          recoveryToken: token,
          now,
        } as never),
      ).toBe(state);
    },
  );

  it("does not repair a partially missing retained request identity with a new token", () => {
    const state = { ...ready(), requestId: "request-a", recoveryToken: null };
    expect(
      giftCheckoutReducer(state, {
        type: "CHECKOUT_STARTED",
        requestId: "request-b",
        recoveryToken: otherRecoveryToken,
        now,
      }),
    ).toBe(state);
  });

  it("restores the exact operation without fabricating a gift, price or checkout", () => {
    expect(restored()).toMatchObject({
      phase: "UNKNOWN",
      gift: null,
      quote: null,
      checkout: null,
      method: pending.method,
      requestId: pending.requestId,
      recoveryToken,
      pending,
      pendingSiteId: gift.siteId,
      checkoutStatus: null,
    });
  });

  it.each([
    {},
    { pending },
    { siteId: "../wedding", pending },
    { siteId: gift.siteId, pending: { ...pending, recoveryToken: undefined } },
    { siteId: gift.siteId, pending: { ...pending, accountId: "private" } },
    { siteId: gift.siteId, pending: { ...pending, mode: "disabled" } },
  ])(
    "keeps unbound, legacy or corrupt restored operations locked",
    (identity) => {
      const state = giftCheckoutReducer(createGiftCheckoutState(), {
        type: "RESTORE_UNKNOWN",
        ...identity,
      } as never);
      expect(state).toMatchObject({
        phase: "UNKNOWN",
        pending: null,
        recoveryToken: null,
      });
      expect(
        giftCheckoutReducer(state, {
          type: "STATUS_RESOLVED",
          status: awaitingStatus,
        }),
      ).toBe(state);
      expect(giftCheckoutReducer(state, { type: "CLOSE" })).toBe(state);
    },
  );

  it("refuses replacing a locked operation during restoration", () => {
    const state = restored();
    expect(
      giftCheckoutReducer(state, {
        type: "RESTORE_UNKNOWN",
        siteId: "wedding-b",
        pending: {
          ...pending,
          requestId: "request-b",
          recoveryToken: otherRecoveryToken,
        },
      }),
    ).toBe(state);
  });

  it.each(["IDLE", "READY", "CREATING"] as const)(
    "ignores status outside UNKNOWN to avoid racing creation (%s)",
    (phase) => {
      const state =
        phase === "IDLE"
          ? createGiftCheckoutState()
          : phase === "READY"
            ? ready()
            : creating();
      expect(
        giftCheckoutReducer(state, {
          type: "STATUS_RESOLVED",
          status: awaitingStatus,
        }),
      ).toBe(state);
    },
  );

  it.each([
    { siteId: "wedding-b" },
    { quoteId: "quote-b" },
    { requestId: "request-b" },
    { method: "CREDIT_CARD", pix: null },
    { mode: "live" },
    { walletId: "private" },
    { mayStartNewAttempt: true },
    { state: "RECEIVED" },
    { pix: { ...pix, qrCodeUrl: "http://pix.example.test/qr.png" } },
    { pix: undefined },
  ])(
    "ignores statuses outside the exact operation and strict C1 contract",
    (extra) => {
      const state = restored();
      expect(
        giftCheckoutReducer(state, {
          type: "STATUS_RESOLVED",
          status: { ...awaitingStatus, ...extra },
        } as never),
      ).toBe(state);
    },
  );

  it.each([
    "CREATING",
    "OUTCOME_UNKNOWN",
    "AWAITING_PAYMENT",
    "RECEIVED",
    "REFUNDED",
  ] as const)(
    "stores truthful %s status while keeping another checkout locked",
    (paymentState) => {
      const status: GiftCheckoutStatus = {
        ...awaitingStatus,
        state: paymentState,
        pix: paymentState === "AWAITING_PAYMENT" ? pix : null,
        observedAt:
          paymentState === "CREATING" || paymentState === "OUTCOME_UNKNOWN"
            ? null
            : now,
      };
      const state = giftCheckoutReducer(restored(), {
        type: "STATUS_RESOLVED",
        status,
      });
      expect(state).toMatchObject({
        phase: "UNKNOWN",
        checkoutStatus: status,
        pending,
        recoveryToken,
      });
      for (const event of [
        { type: "CLOSE" },
        { type: "SELECT_GIFT", gift },
        { type: "SELECT_METHOD", method: "PIX" },
        {
          type: "CHECKOUT_STARTED",
          requestId: "request-b",
          recoveryToken: otherRecoveryToken,
          now,
        },
      ] as GiftCheckoutEvent[])
        expect(giftCheckoutReducer(state, event)).toBe(state);
      if (paymentState === "RECEIVED" || paymentState === "REFUNDED")
        expect(state.error).toBeNull();
    },
  );

  it("binds later statuses to the already observed checkout", () => {
    const state = giftCheckoutReducer(restored(), {
      type: "STATUS_RESOLVED",
      status: awaitingStatus,
    });
    expect(
      giftCheckoutReducer(state, {
        type: "STATUS_RESOLVED",
        status: { ...awaitingStatus, checkoutId: "checkout-b" },
      }),
    ).toBe(state);
  });

  it("checks the checkout it just created as well", () => {
    const state = giftCheckoutReducer(creating(), {
      type: "CHECKOUT_RESOLVED",
      checkout,
    });
    expect(
      giftCheckoutReducer(state, {
        type: "STATUS_RESOLVED",
        status: { ...awaitingStatus, checkoutId: "checkout-b" },
      }),
    ).toBe(state);
    expect(
      giftCheckoutReducer(state, {
        type: "STATUS_RESOLVED",
        status: awaitingStatus,
      }),
    ).toMatchObject({
      phase: "UNKNOWN",
      checkout,
      checkoutStatus: awaitingStatus,
    });
  });

  it("releases only an authoritative CLOSED_UNPAID status for a fresh quote and identity", () => {
    const status: GiftCheckoutStatus = {
      ...awaitingStatus,
      state: "CLOSED_UNPAID",
      pix: null,
      closedReason: "EXPIRED",
      mayStartNewAttempt: true,
    };
    const state = restored();
    const closed = giftCheckoutReducer(state, {
      type: "STATUS_RESOLVED",
      status,
    });
    expect(closed).toMatchObject({
      phase: "IDLE",
      quote: null,
      gift: null,
      method: null,
      checkout: null,
      requestId: null,
      recoveryToken: null,
      pending: null,
      pendingSiteId: null,
      checkoutStatus: status,
      revision: state.revision + 1,
    });
    const newGift = giftCheckoutReducer(closed, { type: "SELECT_GIFT", gift });
    const newMethod = giftCheckoutReducer(newGift, {
      type: "SELECT_METHOD",
      method: "PIX",
    });
    const newQuote = giftCheckoutReducer(newMethod, {
      type: "QUOTE_RESOLVED",
      quote: { ...quote, id: "quote-b" },
      revision: newMethod.revision,
    });
    expect(
      giftCheckoutReducer(newQuote, {
        type: "CHECKOUT_STARTED",
        requestId: "request-b",
        recoveryToken: otherRecoveryToken,
        now,
      }),
    ).toMatchObject({
      phase: "CREATING",
      requestId: "request-b",
      recoveryToken: otherRecoveryToken,
    });
    expect(
      giftCheckoutReducer(closed, {
        type: "STATUS_RESOLVED",
        status: awaitingStatus,
      }),
    ).toBe(closed);
  });

  it.each(["RECEIVED", "REFUNDED"] as const)(
    "never unlocks a recorded %s payment through a later unpaid status",
    (paymentState) => {
      const status: GiftCheckoutStatus = {
        ...awaitingStatus,
        state: paymentState,
        pix: null,
      };
      const state = giftCheckoutReducer(restored(), {
        type: "STATUS_RESOLVED",
        status,
      });
      expect(
        giftCheckoutReducer(state, {
          type: "STATUS_RESOLVED",
          status: {
            ...awaitingStatus,
            state: "CLOSED_UNPAID",
            pix: null,
            observedAt: "2026-10-12T18:01:00.000Z",
            closedReason: "CANCELED",
            mayStartNewAttempt: true,
          },
        }),
      ).toBe(state);
    },
  );

  it("accepts a refund after receipt while ignoring older or less-final observations", () => {
    const received: GiftCheckoutStatus = {
      ...awaitingStatus,
      state: "RECEIVED",
      pix: null,
    };
    const state = giftCheckoutReducer(restored(), {
      type: "STATUS_RESOLVED",
      status: received,
    });
    expect(
      giftCheckoutReducer(state, {
        type: "STATUS_RESOLVED",
        status: awaitingStatus,
      }),
    ).toBe(state);
    const refunded: GiftCheckoutStatus = {
      ...received,
      state: "REFUNDED",
      observedAt: "2026-10-12T18:01:00.000Z",
    };
    const final = giftCheckoutReducer(state, {
      type: "STATUS_RESOLVED",
      status: refunded,
    });
    expect(final.checkoutStatus).toEqual(refunded);
    expect(
      giftCheckoutReducer(final, { type: "STATUS_RESOLVED", status: received }),
    ).toBe(final);
  });

  it("ignores an older unpaid observation and an earlier unobserved creation after awaiting payment", () => {
    const state = giftCheckoutReducer(restored(), {
      type: "STATUS_RESOLVED",
      status: awaitingStatus,
    });
    const older: GiftCheckoutStatus = {
      ...awaitingStatus,
      state: "CLOSED_UNPAID",
      pix: null,
      observedAt: "2026-10-12T17:59:00.000Z",
      closedReason: "FAILED",
      mayStartNewAttempt: true,
    };
    expect(
      giftCheckoutReducer(state, { type: "STATUS_RESOLVED", status: older }),
    ).toBe(state);
    expect(
      giftCheckoutReducer(state, {
        type: "STATUS_RESOLVED",
        status: {
          ...awaitingStatus,
          state: "CREATING",
          pix: null,
          observedAt: null,
        },
      }),
    ).toBe(state);
  });
});

describe("current uncertainty after historical receipt", () => {
  const newer = "2026-10-12T18:01:00.000Z";
  const newest = "2026-10-12T18:02:00.000Z";
  function terminal(paymentState: "RECEIVED" | "REFUNDED") {
    const restored = giftCheckoutReducer(createGiftCheckoutState(), {
      type: "RESTORE_UNKNOWN",
      siteId: gift.siteId,
      pending,
    });
    return giftCheckoutReducer(restored, {
      type: "STATUS_RESOLVED",
      status: { ...awaitingStatus, state: paymentState, pix: null },
    });
  }
  function uncertain(
    state: GiftCheckoutState,
    observedAt: string | null = newer,
  ) {
    return giftCheckoutReducer(state, {
      type: "STATUS_RESOLVED",
      status: {
        ...awaitingStatus,
        state: "OUTCOME_UNKNOWN",
        pix: null,
        observedAt,
      },
    });
  }
  it.each(["RECEIVED", "REFUNDED"] as const)(
    "replaces historical %s certainty with newer current verification",
    (paymentState) => {
      const previous = terminal(paymentState);
      const next = uncertain(previous);
      expect(next.checkoutStatus?.state).toBe("OUTCOME_UNKNOWN");
      expect(next.checkout).toBeNull();
      expect(next.error).toContain("verificado");
      expect(next.phase).toBe("UNKNOWN");
      expect(next.pending).toMatchObject({
        ...pending,
        terminalStatus: previous.checkoutStatus,
        lastStatus: next.checkoutStatus,
      });
      expect(giftCheckoutReducer(next, { type: "CLOSE" })).toBe(next);
      expect(giftCheckoutReducer(next, { type: "SELECT_GIFT", gift })).toBe(
        next,
      );
      expect(
        giftCheckoutReducer(next, { type: "SELECT_METHOD", method: "PIX" }),
      ).toBe(next);
      expect(
        giftCheckoutReducer(next, {
          type: "CHECKOUT_STARTED",
          requestId: "new-request",
          recoveryToken: otherRecoveryToken,
          now: newest,
        }),
      ).toBe(next);
    },
  );
  it.each(["RECEIVED", "REFUNDED"] as const)(
    "gives equal-timestamp uncertainty precedence over %s without permitting certainty to overwrite the tie",
    (paymentState) => {
      const previous = terminal(paymentState);
      const next = uncertain(previous, now);
      expect(next.checkoutStatus?.state).toBe("OUTCOME_UNKNOWN");
      if (!previous.checkoutStatus)
        throw new Error("Expected historical status");
      expect(
        giftCheckoutReducer(next, {
          type: "STATUS_RESOLVED",
          status: previous.checkoutStatus,
        }),
      ).toBe(next);
    },
  );
  it.each([null, "2026-10-12T17:59:00.000Z", "invalid"])(
    "ignores missing, stale or invalid uncertainty timestamps: %s",
    (observedAt) => {
      const previous = terminal("RECEIVED");
      expect(uncertain(previous, observedAt)).toBe(previous);
    },
  );
  it.each([
    { siteId: "wedding-b" },
    { quoteId: "quote-b" },
    { requestId: "request-b" },
    { checkoutId: "checkout-b" },
    { method: "CREDIT_CARD" },
    { mode: "live" },
  ])("ignores foreign uncertainty after a receipt: %j", (identity) => {
    const previous = terminal("RECEIVED");
    expect(
      giftCheckoutReducer(previous, {
        type: "STATUS_RESOLVED",
        status: {
          ...awaitingStatus,
          ...identity,
          state: "OUTCOME_UNKNOWN",
          pix: null,
          observedAt: newer,
        },
      } as never),
    ).toBe(previous);
  });
  it.each(["RECEIVED", "REFUNDED"] as const)(
    "retains a %s floor through uncertainty, close and remount",
    (paymentState) => {
      const next = uncertain(terminal(paymentState));
      if (!next.pending) throw new Error("Expected retained operation");
      const remounted = giftCheckoutReducer(createGiftCheckoutState(), {
        type: "RESTORE_UNKNOWN",
        siteId: gift.siteId,
        pending: next.pending,
      });
      expect(remounted.checkoutStatus).toBeNull();
      expect(remounted.pending).toEqual(next.pending);
      expect(giftCheckoutReducer(remounted, { type: "CLOSE" })).toBe(remounted);
      for (const state of [next, remounted]) {
        for (const status of [
          { ...awaitingStatus, observedAt: newest },
          {
            ...awaitingStatus,
            state: "CREATING",
            pix: null,
            observedAt: newest,
          },
          {
            ...awaitingStatus,
            state: "CLOSED_UNPAID",
            pix: null,
            closedReason: "EXPIRED",
            mayStartNewAttempt: true,
            observedAt: newest,
          },
        ] as GiftCheckoutStatus[])
          expect(
            giftCheckoutReducer(state, { type: "STATUS_RESOLVED", status }),
          ).toBe(state);
        expect(uncertain(state, now)).toBe(state);
        expect(uncertain(state, null)).toBe(state);
        expect(
          giftCheckoutReducer(state, {
            type: "STATUS_RESOLVED",
            status: {
              ...awaitingStatus,
              state: paymentState,
              pix: null,
              observedAt: newer,
            },
          }),
        ).toBe(state);
      }
    },
  );
  it("accepts newer terminal resolution while preserving refund's historical floor", () => {
    const received = uncertain(terminal("RECEIVED"));
    const resolved = giftCheckoutReducer(received, {
      type: "STATUS_RESOLVED",
      status: {
        ...awaitingStatus,
        state: "RECEIVED",
        pix: null,
        observedAt: newest,
      },
    });
    expect(resolved.checkoutStatus?.state).toBe("RECEIVED");
    expect(resolved.error).toBeNull();
    const refunded = uncertain(terminal("REFUNDED"));
    expect(
      giftCheckoutReducer(refunded, {
        type: "STATUS_RESOLVED",
        status: {
          ...awaitingStatus,
          state: "RECEIVED",
          pix: null,
          observedAt: newest,
        },
      }),
    ).toBe(refunded);
    expect(
      giftCheckoutReducer(refunded, {
        type: "STATUS_RESOLVED",
        status: {
          ...awaitingStatus,
          state: "REFUNDED",
          pix: null,
          observedAt: newest,
        },
      }).checkoutStatus?.state,
    ).toBe("REFUNDED");
  });
  it.each(["RECEIVED", "REFUNDED"] as const)(
    "allows a fresh identical %s consultation after remount when no subsequent uncertainty was recorded",
    (paymentState) => {
      const previous = terminal(paymentState);
      if (!previous.pending || !previous.checkoutStatus)
        throw new Error("Expected historical status");
      const remounted = giftCheckoutReducer(createGiftCheckoutState(), {
        type: "RESTORE_UNKNOWN",
        siteId: gift.siteId,
        pending: previous.pending,
      });
      expect(remounted.checkoutStatus).toBeNull();
      const confirmed = giftCheckoutReducer(remounted, {
        type: "STATUS_RESOLVED",
        status: previous.checkoutStatus,
      });
      expect(confirmed.checkoutStatus?.state).toBe(paymentState);
      expect(confirmed.phase).toBe("UNKNOWN");
    },
  );
  it.each(["RECEIVED", "REFUNDED"] as const)(
    "never treats different UTC precision as newer %s proof",
    (paymentState) => {
      const state = uncertain(terminal(paymentState));
      expect(
        giftCheckoutReducer(state, {
          type: "STATUS_RESOLVED",
          status: {
            ...awaitingStatus,
            state: paymentState,
            pix: null,
            observedAt: "2026-10-12T18:01:00Z",
          },
        }),
      ).toBe(state);
    },
  );
});

describe("uncertain gift checkout and closure", () => {
  const blockedEvents: GiftCheckoutEvent[] = [
    { type: "SELECT_GIFT", gift: { ...gift, id: "gift-b" } },
    { type: "SELECT_METHOD", method: "CREDIT_CARD" },
    { type: "CHECKOUT_STARTED", requestId: "request-b", recoveryToken, now },
    { type: "CLOSE" },
  ];

  it.each(["CREATING", "AWAITING_PAYMENT", "UNKNOWN"] as const)(
    "blocks replacement choices and closure while %s",
    (phase) => {
      const state =
        phase === "AWAITING_PAYMENT"
          ? giftCheckoutReducer(creating(), {
              type: "CHECKOUT_RESOLVED",
              checkout,
            })
          : phase === "UNKNOWN"
            ? giftCheckoutReducer(creating(), {
                type: "CHECKOUT_FAILED",
                unknown: true,
                message: "O pagamento ainda está sendo verificado.",
              })
            : creating();
      for (const event of blockedEvents)
        expect(giftCheckoutReducer(state, event)).toBe(state);
    },
  );

  it("preserves uncertain quote/request even if the failure also claims invalidation", () => {
    expect(
      giftCheckoutReducer(creating(), {
        type: "CHECKOUT_FAILED",
        message: "O pagamento ainda está sendo verificado.",
        unknown: true,
        invalidateQuote: true,
      }),
    ).toMatchObject({
      phase: "UNKNOWN",
      quote,
      requestId: "request-a",
      checkout: null,
    });
  });

  it("restores an uncertain reload without fabricating a quote or payment", () => {
    const state = giftCheckoutReducer(createGiftCheckoutState(), {
      type: "RESTORE_UNKNOWN",
    });
    expect(state).toMatchObject({
      phase: "UNKNOWN",
      gift: null,
      method: null,
      quote: null,
      checkout: null,
      requestId: null,
      error:
        "O pagamento ainda está sendo verificado. Aguarde antes de tentar novamente.",
    });
    for (const event of blockedEvents)
      expect(giftCheckoutReducer(state, event)).toBe(state);
  });

  it("invalidates pending quote generations when closing a nonbusy selection", () => {
    const state = quoting();
    const closed = giftCheckoutReducer(state, { type: "CLOSE" });
    expect(closed).toEqual({
      ...createGiftCheckoutState(),
      revision: state.revision + 1,
    });
    expect(
      giftCheckoutReducer(closed, {
        type: "QUOTE_RESOLVED",
        quote,
        revision: state.revision,
      }),
    ).toBe(closed);
  });
});

it("invalidates payment when switching to a different installment count", () => {
  const state = giftCheckoutReducer(selected(), {
    type: "SELECT_METHOD",
    method: "CREDIT_CARD",
  });
  const installmentOptions = [
    {
      installmentCount: 1,
      installmentCents: [10500],
      installmentSurchargeCents: 0,
      totalCents: 10500,
    },
    {
      installmentCount: 2,
      installmentCents: [5300, 5300],
      installmentSurchargeCents: 100,
      totalCents: 10600,
    },
  ];
  const one = {
    ...quote,
    method: "CREDIT_CARD" as const,
    feeAllocation: "BUYER_GROSS_UP" as const,
    settlementVersion: "PLATFORM_FEE_GUARANTEE_V1" as const,
    ...installmentOptions[0],
    installmentOptions,
  };
  const ready = giftCheckoutReducer(state, {
    type: "QUOTE_RESOLVED",
    quote: one,
    revision: state.revision,
  });
  const next = giftCheckoutReducer(ready, {
    type: "SELECT_METHOD",
    method: "CREDIT_CARD",
    installmentCount: 2,
  });
  expect(next).toMatchObject({ phase: "QUOTING", installmentCount: 2 });
  expect(
    giftCheckoutReducer(next, {
      type: "QUOTE_RESOLVED",
      quote: one,
      revision: next.revision,
    }),
  ).toBe(next);
  expect(
    giftCheckoutReducer(next, {
      type: "CHECKOUT_STARTED",
      requestId: "request-a",
      recoveryToken,
      now,
    }),
  ).toBe(next);
  expect(
    giftCheckoutReducer(next, {
      type: "QUOTE_RESOLVED",
      quote: {
        ...one,
        id: "quote-two",
        processingCents: 400,
        ...installmentOptions[1],
      },
      revision: next.revision,
    }),
  ).toMatchObject({ phase: "READY", quote: { id: "quote-two" } });
});

describe("guest-facing payment follow-up", () => {
  const restoredWith = (status: GiftCheckoutStatus) =>
    giftCheckoutReducer(
      giftCheckoutReducer(createGiftCheckoutState(), {
        type: "RESTORE_UNKNOWN",
        siteId: gift.siteId,
        pending,
      }),
      { type: "STATUS_RESOLVED", status },
    );
  const settledStatus = (state: "RECEIVED" | "REFUNDED") => ({
    ...awaitingStatus,
    state,
    pix: null,
  });

  it("binds the saved attempt to the chosen gift", () => {
    expect(creating().pending).toMatchObject({ ...pending, giftId: gift.id });
  });

  it("releases the list when the provider definitively rejects the attempt", () => {
    const state = giftCheckoutReducer(creating(), {
      type: "CHECKOUT_FAILED",
      unknown: false,
      rejected: true,
      invalidateQuote: true,
      message: "Não foi possível abrir o Pix. Tente novamente ou use cartão.",
    });
    expect(state).toMatchObject({
      phase: "IDLE",
      gift: null,
      quote: null,
      pending: null,
      requestId: null,
      recoveryToken: null,
      error: null,
    });
    expect(
      giftCheckoutReducer(state, { type: "SELECT_GIFT", gift }).phase,
    ).toBe("SELECTED");
  });

  it.each(["RECEIVED", "REFUNDED"] as const)(
    "settles a verified %s attempt back to the normal list",
    (paymentState) => {
      const resolved = restoredWith(settledStatus(paymentState));
      expect(resolved.phase).toBe("UNKNOWN");
      const settled = giftCheckoutReducer(resolved, { type: "SETTLED" });
      expect(settled.phase).toBe("IDLE");
      expect(settled.pending).toBeNull();
      expect(settled.checkoutStatus?.state).toBe(paymentState);
    },
  );

  it("does not settle an attempt that is still pending", () => {
    const awaiting = restoredWith(awaitingStatus);
    expect(giftCheckoutReducer(awaiting, { type: "SETTLED" })).toBe(awaiting);
    const unresolved = giftCheckoutReducer(createGiftCheckoutState(), {
      type: "RESTORE_UNKNOWN",
      siteId: gift.siteId,
      pending,
    });
    expect(giftCheckoutReducer(unresolved, { type: "SETTLED" })).toBe(
      unresolved,
    );
  });
});

describe("re-selecting the current payment method", () => {
  const installmentOptions = [1, 2, 3, 4, 5, 6].map((count) => {
    const totalCents = quote.totalCents + 100 * (count - 1);
    return {
      installmentCount: count,
      installmentCents: allocateGiftInstallmentCents(totalCents, count),
      installmentSurchargeCents: totalCents - quote.totalCents,
      totalCents,
    };
  });
  const cardQuote = (count: number): GiftQuote => ({
    ...quote,
    id: `quote-card-${count}`,
    method: "CREDIT_CARD",
    feeAllocation: "BUYER_GROSS_UP",
    settlementVersion: "PLATFORM_FEE_GUARANTEE_V1",
    processingCents:
      quote.processingCents +
      installmentOptions[count - 1].installmentSurchargeCents,
    ...installmentOptions[count - 1],
    installmentOptions,
  });
  const beforeExpiry = "2026-10-12T18:01:00.000Z";
  function cardReady(): GiftCheckoutState {
    const state = giftCheckoutReducer(selected(), {
      type: "SELECT_METHOD",
      method: "CREDIT_CARD",
    });
    return giftCheckoutReducer(state, {
      type: "QUOTE_RESOLVED",
      quote: cardQuote(1),
      revision: state.revision,
    });
  }
  function sixWhileQuoting(): GiftCheckoutState {
    return giftCheckoutReducer(cardReady(), {
      type: "SELECT_METHOD",
      method: "CREDIT_CARD",
      installmentCount: 6,
    });
  }

  it("keeps 6x and the previous options while the 6x quote loads", () => {
    const state = sixWhileQuoting();
    expect(state).toMatchObject({ phase: "QUOTING", installmentCount: 6 });
    expect(state.quote?.installmentOptions).toEqual(installmentOptions);
  });

  it("re-selecting CREDIT_CARD keeps 6x and the quote", () => {
    const quoting = sixWhileQuoting();
    expect(
      giftCheckoutReducer(quoting, {
        type: "SELECT_METHOD",
        method: "CREDIT_CARD",
        now: beforeExpiry,
      }),
    ).toBe(quoting);
    const ready = giftCheckoutReducer(quoting, {
      type: "QUOTE_RESOLVED",
      quote: cardQuote(6),
      revision: quoting.revision,
    });
    expect(ready).toMatchObject({
      phase: "READY",
      installmentCount: 6,
      quote: { id: "quote-card-6" },
    });
    expect(
      giftCheckoutReducer(ready, {
        type: "SELECT_METHOD",
        method: "CREDIT_CARD",
        now: beforeExpiry,
      }),
    ).toBe(ready);
  });

  it("still refreshes an expired or failed quote when the method is re-selected", () => {
    const ready = cardReady();
    const expired = giftCheckoutReducer(ready, {
      type: "SELECT_METHOD",
      method: "CREDIT_CARD",
      now: quote.expiresAt,
    });
    expect(expired).toMatchObject({
      phase: "QUOTING",
      quote: null,
      revision: ready.revision + 1,
    });
    const failed = giftCheckoutReducer(expired, {
      type: "QUOTE_FAILED",
      message: "Tente novamente.",
      revision: expired.revision,
    });
    expect(
      giftCheckoutReducer(failed, {
        type: "SELECT_METHOD",
        method: "CREDIT_CARD",
        now: beforeExpiry,
      }),
    ).toMatchObject({ phase: "QUOTING", revision: failed.revision + 1 });
  });

  it("switching to the other method still asks for a new quote", () => {
    const ready = cardReady();
    expect(
      giftCheckoutReducer(ready, {
        type: "SELECT_METHOD",
        method: "PIX",
        now: beforeExpiry,
      }),
    ).toMatchObject({ phase: "QUOTING", method: "PIX", quote: null });
  });
});
