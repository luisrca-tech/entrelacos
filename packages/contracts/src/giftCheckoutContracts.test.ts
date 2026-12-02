import { describe, expect, it } from "vitest";
import {
  giftCheckoutCreateInputSchema,
  giftCheckoutCreateResultSchema,
  giftCheckoutStatusSchema,
  internalGiftsEndpointPaths,
} from "./internalGifts";

const base = {
  quoteId: "quote-1",
  requestId: "request-1",
  recoveryToken: `${"a".repeat(42)}A`,
  buyer: {
    name: "Maria Convidada",
    email: "maria@example.com",
    cpf: "12345678909",
    phone: "11987654321",
  },
};

const billingAddress = {
  zipCode: "01310100",
  street: "Avenida Paulista",
  streetNumber: "1000",
  neighborhood: "Bela Vista",
  city: "São Paulo",
  state: "SP",
};

describe("transparent gift checkout contract", () => {
  it("accepts a Pix checkout and a tokenized card checkout", () => {
    expect(
      giftCheckoutCreateInputSchema.safeParse({
        ...base,
        method: "PIX",
        installments: 1,
      }).success,
    ).toBe(true);
    expect(
      giftCheckoutCreateInputSchema.safeParse({
        ...base,
        method: "CREDIT_CARD",
        installments: 6,
        cardToken: "token_abc123",
        billingAddress,
      }).success,
    ).toBe(true);
  });

  it.each([
    ["number", { number: "4000000000000010" }],
    ["cvv", { cvv: "123" }],
    ["card object", { card: { number: "4000000000000010", cvv: "123" } }],
    ["holder name", { holder_name: "Maria" }],
    ["expiry", { exp_month: 1, exp_year: 30 }],
  ])("rejects raw card data (%s)", (_label, extra) => {
    expect(
      giftCheckoutCreateInputSchema.safeParse({
        ...base,
        method: "CREDIT_CARD",
        installments: 1,
        cardToken: "token_abc123",
        ...extra,
      }).success,
    ).toBe(false);
  });

  it("rejects raw card data inside the buyer", () => {
    expect(
      giftCheckoutCreateInputSchema.safeParse({
        ...base,
        buyer: { ...base.buyer, cvv: "123" },
        method: "CREDIT_CARD",
        installments: 1,
        cardToken: "token_abc123",
      }).success,
    ).toBe(false);
  });

  it("requires a token for cards and forbids it (and installments) on Pix", () => {
    expect(
      giftCheckoutCreateInputSchema.safeParse({
        ...base,
        method: "CREDIT_CARD",
        installments: 2,
      }).success,
    ).toBe(false);
    expect(
      giftCheckoutCreateInputSchema.safeParse({
        ...base,
        method: "PIX",
        installments: 1,
        cardToken: "token_abc123",
      }).success,
    ).toBe(false);
    expect(
      giftCheckoutCreateInputSchema.safeParse({
        ...base,
        method: "PIX",
        installments: 2,
      }).success,
    ).toBe(false);
    expect(
      giftCheckoutCreateInputSchema.safeParse({
        ...base,
        method: "CREDIT_CARD",
        installments: 1,
        cardToken: "4000000000000010",
      }).success,
    ).toBe(false);
  });

  describe("card billing address", () => {
    const card = {
      ...base,
      method: "CREDIT_CARD",
      installments: 1,
      cardToken: "token_abc123",
    } as const;

    it("requires the billing address on card checkouts", () => {
      expect(giftCheckoutCreateInputSchema.safeParse(card).success).toBe(false);
    });

    it("accepts an optional complement and trims the text fields", () => {
      const parsed = giftCheckoutCreateInputSchema.parse({
        ...card,
        billingAddress: {
          ...billingAddress,
          street: "  Avenida Paulista ",
          complement: "Apto 12",
        },
      });
      expect(parsed.billingAddress).toEqual({
        ...billingAddress,
        complement: "Apto 12",
      });
    });

    it("stores the address text in NFC, like the recipient address", () => {
      const parsed = giftCheckoutCreateInputSchema.parse({
        ...card,
        billingAddress: {
          ...billingAddress,
          city: "Sa\u0303o Paulo",
          street: " Rua Joa\u0303o ",
        },
      });
      expect(parsed.billingAddress?.city).toBe("S\u00e3o Paulo");
      expect(parsed.billingAddress?.street).toBe("Rua Jo\u00e3o");
    });

    it("counts the 128-character street limit after NFC normalization", () => {
      // 127 "a" + "a" + combining tilde: 129 code units decomposed, 128 in NFC.
      const street = `${"a".repeat(127)}a\u0303`;
      expect(
        giftCheckoutCreateInputSchema.safeParse({
          ...card,
          billingAddress: { ...billingAddress, street },
        }).success,
      ).toBe(true);
    });

    it("forbids a billing address on Pix", () => {
      expect(
        giftCheckoutCreateInputSchema.safeParse({
          ...base,
          method: "PIX",
          installments: 1,
          billingAddress,
        }).success,
      ).toBe(false);
    });

    it.each([
      ["a 7-digit CEP", { zipCode: "0131010" }],
      ["a formatted CEP", { zipCode: "01310-100" }],
      ["a lowercase UF", { state: "sp" }],
      ["a 3-letter UF", { state: "SPX" }],
      ["an empty street", { street: " " }],
      ["an empty number", { streetNumber: "" }],
      ["an empty neighborhood", { neighborhood: "" }],
      ["an empty city", { city: "" }],
      ["an unknown field", { country: "BR" }],
      ["a line break in the street", { street: "Avenida\nPaulista" }],
      ["a tab in the neighborhood", { neighborhood: "Bela\tVista" }],
      ["a DEL in the city", { city: "São\u007fPaulo" }],
      ["a control character in the complement", { complement: "Apto\u000012" }],
      ["a street over 128 characters", { street: "a".repeat(129) }],
    ])("rejects %s", (_label, change) => {
      expect(
        giftCheckoutCreateInputSchema.safeParse({
          ...card,
          billingAddress: { ...billingAddress, ...change },
        }).success,
      ).toBe(false);
    });
  });

  it("returns the checkout id, status and the Pix QR data", () => {
    expect(
      giftCheckoutCreateResultSchema.parse({
        checkoutId: "attempt-1",
        status: "AWAITING_PAYMENT",
        pix: {
          qrCode: "00020101021226820014br.gov.bcb.pix",
          qrCodeUrl: "https://api.pagar.me/core/v5/transactions/tran_1/qrcode",
          expiresAt: "2026-11-18T12:05:00.000Z",
        },
      }).pix?.qrCode,
    ).toContain("br.gov.bcb.pix");
  });

  it("only exposes Pix data while a Pix checkout awaits payment", () => {
    const status = {
      siteId: "site-1",
      quoteId: "quote-1",
      requestId: "request-1",
      checkoutId: "attempt-1",
      method: "PIX",
      mode: "sandbox",
      state: "RECEIVED",
      observedAt: "2026-11-18T12:00:00.000Z",
      closedReason: null,
      mayStartNewAttempt: false,
      pix: null,
    };
    expect(giftCheckoutStatusSchema.safeParse(status).success).toBe(true);
    expect(
      giftCheckoutStatusSchema.safeParse({
        ...status,
        pix: {
          qrCode: "x",
          qrCodeUrl: "https://example.com/qr",
          expiresAt: "2026-11-18T12:05:00.000Z",
        },
      }).success,
    ).toBe(false);
  });

  it("accepts a card decline only on a failed card checkout", () => {
    const decline = { reason: "ANTIFRAUD", noCaptureConfirmed: true };
    const closed = {
      siteId: "site-1",
      quoteId: "quote-1",
      requestId: "request-1",
      checkoutId: "attempt-1",
      method: "CREDIT_CARD",
      mode: "sandbox",
      state: "CLOSED_UNPAID",
      observedAt: "2026-11-18T12:00:00.000Z",
      closedReason: "FAILED",
      mayStartNewAttempt: true,
      pix: null,
    };
    expect(giftCheckoutStatusSchema.safeParse(closed).success).toBe(true);
    expect(
      giftCheckoutStatusSchema.parse({ ...closed, decline }).decline,
    ).toEqual(decline);
    for (const change of [
      { method: "PIX" },
      { closedReason: "CANCELED" },
      { closedReason: "EXPIRED" },
      {
        state: "AWAITING_PAYMENT",
        closedReason: null,
        mayStartNewAttempt: false,
      },
    ])
      expect(
        giftCheckoutStatusSchema.safeParse({ ...closed, ...change, decline })
          .success,
      ).toBe(false);
    for (const invalid of [
      { reason: "BANK", noCaptureConfirmed: true },
      { reason: "ISSUER" },
      { reason: "ISSUER", noCaptureConfirmed: false, message: "x" },
    ])
      expect(
        giftCheckoutStatusSchema.safeParse({ ...closed, decline: invalid })
          .success,
      ).toBe(false);

    expect(
      giftCheckoutCreateResultSchema.parse({
        checkoutId: "attempt-1",
        status: "CLOSED_UNPAID",
        decline,
      }).decline,
    ).toEqual(decline);
    expect(
      giftCheckoutCreateResultSchema.safeParse({
        checkoutId: "attempt-1",
        status: "RECEIVED",
        decline,
      }).success,
    ).toBe(false);
    expect(
      giftCheckoutCreateResultSchema.safeParse({
        checkoutId: "attempt-1",
        status: "CLOSED_UNPAID",
        decline,
        pix: {
          qrCode: "x",
          qrCodeUrl: "https://example.com/qr",
          expiresAt: "2026-11-18T12:05:00.000Z",
        },
      }).success,
    ).toBe(false);
  });

  it("routes the webhook to the Pagar.me endpoint", () => {
    expect(internalGiftsEndpointPaths.pagarmeWebhook).toBe(
      "POST /v1/webhooks/pagarme",
    );
  });
});
