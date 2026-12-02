import type { GiftQuote } from "@entrelacos/contracts";
import { describe, expect, it, vi } from "vitest";
import {
  type GiftCheckoutPayment,
  giftCardDeclineCopy,
  submitGiftCheckout,
} from "./giftCheckoutSubmission";
import { WeddingGiftsApiError } from "./gifts";

const pending = {
  quoteId: "quote-a",
  requestId: "request-a",
  recoveryToken: "A".repeat(43),
  method: "PIX",
  mode: "sandbox",
} as const;
const quote = {
  id: pending.quoteId,
  siteId: "wedding-a",
  method: pending.method,
  mode: pending.mode,
  installmentCount: 1,
} as GiftQuote;
const payment: GiftCheckoutPayment = {
  buyer: {
    name: "Ana Souza",
    email: "ana@example.com",
    cpf: "12345678909",
    phone: "11987654321",
  },
};
function storage(value: unknown = pending) {
  return {
    getItem: vi.fn().mockReturnValue(JSON.stringify(value)),
    removeItem: vi.fn(),
  };
}
describe("checkout submission ownership", () => {
  it("ignores a late successful response after disposal or API replacement", async () => {
    let finish: (value: never) => void = () => {};
    let current = true;
    const target = storage();
    const api = {
      createCheckout: vi.fn(
        () =>
          new Promise<never>((resolve) => {
            finish = resolve;
          }),
      ),
    };
    const result = submitGiftCheckout(
      api,
      quote,
      pending,
      () => target,
      () => current,
      payment,
    );
    current = false;
    finish({ checkoutId: "checkout-a", status: "AWAITING_PAYMENT" } as never);
    expect(await result).toBeNull();
    expect(target.removeItem).not.toHaveBeenCalled();
  });
  it("ignores a late known rejection before touching the marker", async () => {
    let fail: (error: Error) => void = () => {};
    let current = true;
    const target = storage();
    const api = {
      createCheckout: vi.fn(
        () =>
          new Promise<never>((_, reject) => {
            fail = reject;
          }),
      ),
    };
    const result = submitGiftCheckout(
      api,
      quote,
      pending,
      () => target,
      () => current,
      payment,
    );
    current = false;
    fail(new WeddingGiftsApiError(409, "QUOTE_EXPIRED"));
    expect(await result).toBeNull();
    expect(target.getItem).not.toHaveBeenCalled();
    expect(target.removeItem).not.toHaveBeenCalled();
  });
  it("releases a known refusal only after clearing the identical operation", async () => {
    const target = storage();
    const result = await submitGiftCheckout(
      {
        createCheckout: vi
          .fn()
          .mockRejectedValue(new WeddingGiftsApiError(409, "QUOTE_EXPIRED")),
      },
      quote,
      pending,
      () => target,
      () => true,
      payment,
    );
    expect(target.removeItem).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({
      type: "CHECKOUT_FAILED",
      unknown: false,
      invalidateQuote: true,
    });
  });
  it("asks for a silent re-quote when a V1 reservation is refused", async () => {
    const result = await submitGiftCheckout(
      {
        createCheckout: vi
          .fn()
          .mockRejectedValue(new WeddingGiftsApiError(409, "QUOTE_INVALID")),
      },
      quote,
      pending,
      () => storage(),
      () => true,
      payment,
    );
    expect(result).toMatchObject({
      type: "CHECKOUT_FAILED",
      unknown: false,
      invalidateQuote: true,
      requote: true,
      message: "Os valores foram atualizados.",
    });
  });
  it("does not re-quote a refused V2 quote", async () => {
    const result = await submitGiftCheckout(
      {
        createCheckout: vi
          .fn()
          .mockRejectedValue(new WeddingGiftsApiError(409, "QUOTE_EXPIRED")),
      },
      { ...quote, settlementVersion: "PLATFORM_ACCOUNT_SPLIT_V2" } as GiftQuote,
      pending,
      () => storage(),
      () => true,
      payment,
    );
    expect(result).not.toHaveProperty("requote");
  });
  it.each(["replaced", "corrupt", "missing", "denied"])(
    "keeps a known refusal locked when recovery storage is %s",
    async (scenario) => {
      const target = storage(
        scenario === "replaced"
          ? { ...pending, requestId: "new-request" }
          : pending,
      );
      if (scenario === "corrupt") target.getItem.mockReturnValue("broken");
      if (scenario === "missing") target.getItem.mockReturnValue(null);
      if (scenario === "denied")
        target.removeItem.mockImplementation(() => {
          throw new Error("private failure");
        });
      const event = await submitGiftCheckout(
        {
          createCheckout: vi
            .fn()
            .mockRejectedValue(new WeddingGiftsApiError(409, "QUOTE_EXPIRED")),
        },
        quote,
        pending,
        () => target,
        () => true,
        payment,
      );
      expect(event).toMatchObject({
        type: "CHECKOUT_FAILED",
        unknown: true,
        invalidateQuote: false,
      });
      expect(JSON.stringify(event)).not.toContain("private failure");
      if (scenario !== "denied")
        expect(target.removeItem).not.toHaveBeenCalled();
    },
  );
  it("preserves unknown outcomes without removing recovery", async () => {
    const target = storage();
    const event = await submitGiftCheckout(
      {
        createCheckout: vi
          .fn()
          .mockRejectedValue(new Error("private provider error")),
      },
      quote,
      pending,
      () => target,
      () => true,
      payment,
    );
    expect(event).toMatchObject({ type: "CHECKOUT_FAILED", unknown: true });
    expect(target.removeItem).not.toHaveBeenCalled();
    expect(JSON.stringify(event)).not.toContain("private provider error");
  });
  it("keeps a declined card locked when its marker cannot be cleared", async () => {
    const target = storage({ ...pending, requestId: "new-request" });
    const checkout = { checkoutId: "checkout-a", status: "CLOSED_UNPAID" };
    const event = await submitGiftCheckout(
      { createCheckout: vi.fn().mockResolvedValue(checkout) },
      quote,
      pending,
      () => target,
      () => true,
      payment,
    );
    expect(event).toEqual({ type: "CHECKOUT_RESOLVED", checkout });
    expect(target.removeItem).not.toHaveBeenCalled();
  });
  it("passes the card decline on instead of a notice", async () => {
    const target = storage();
    const decline = { reason: "ANTIFRAUD", noCaptureConfirmed: true } as const;
    const event = await submitGiftCheckout(
      {
        createCheckout: vi.fn().mockResolvedValue({
          checkoutId: "checkout-a",
          status: "CLOSED_UNPAID",
          decline,
        }),
      },
      quote,
      pending,
      () => target,
      () => true,
      payment,
    );
    expect(event).toMatchObject({
      type: "CHECKOUT_FAILED",
      unknown: false,
      invalidateQuote: true,
      requote: true,
      decline,
    });
    expect(target.removeItem).toHaveBeenCalled();
  });
  it("reads a decline without a reason from an older API as UNKNOWN", async () => {
    const event = await submitGiftCheckout(
      {
        createCheckout: vi.fn().mockResolvedValue({
          checkoutId: "checkout-a",
          status: "CLOSED_UNPAID",
        }),
      },
      quote,
      pending,
      () => storage(),
      () => true,
      payment,
    );
    expect(event).toMatchObject({
      type: "CHECKOUT_FAILED",
      requote: true,
      decline: { reason: "UNKNOWN", noCaptureConfirmed: false },
    });
  });
});

describe("card decline copy", () => {
  it.each([
    [
      { reason: "ANTIFRAUD", noCaptureConfirmed: true },
      "Pagamento não aprovado pela análise de segurança.",
      "Nenhum valor foi cobrado. Se aparecer uma reserva no app do banco, ela é desfeita automaticamente. Tente outro cartão ou pague com Pix.",
    ],
    [
      { reason: "ANTIFRAUD", noCaptureConfirmed: false },
      "Pagamento não aprovado pela análise de segurança.",
      "Tente outro cartão ou pague com Pix.",
    ],
    [
      { reason: "CARD_DATA", noCaptureConfirmed: true },
      "Confira os dados do cartão.",
      "O número, a validade ou o código de segurança não conferem.",
    ],
    [
      { reason: "ISSUER", noCaptureConfirmed: true },
      "O banco recusou o pagamento.",
      "Fale com o banco ou use outro cartão.",
    ],
    [
      { reason: "UNKNOWN", noCaptureConfirmed: true },
      "O pagamento não foi aprovado.",
      "Tente novamente, use outro cartão ou pague com Pix.",
    ],
  ] as const)("words %o", (decline, title, guidance) => {
    expect(giftCardDeclineCopy(decline)).toEqual({ title, guidance });
  });
});
