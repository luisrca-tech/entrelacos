import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  PagarmeRejectedError,
  PagarmeUnknownOutcomeError,
} from "./pagarmeHttpClient";
import {
  createPagarmeOrderClient,
  readPagarmeCharge,
} from "./pagarmeOrderClient";
import { buildPagarmeOrderRequest } from "./pagarmeOrderPayload";

const secretKey = "sk_test_fixtureSecretKey";

function fixture(name: string): unknown {
  return JSON.parse(
    readFileSync(
      new URL(`./__fixtures__/pagarme/${name}.json`, import.meta.url),
      "utf8",
    ),
  );
}

function respond(status: number, body: unknown) {
  return vi.fn(
    async (_url: string | URL | Request, _init?: RequestInit) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      }),
  );
}

const request = buildPagarmeOrderRequest({
  checkoutId: "checkout-fixture-1",
  giftId: "gift-fixture-1",
  giftTitle: "Jogo de jantar",
  method: "PIX",
  installments: 1,
  totalCents: 10369,
  coupleSplitCents: 10000,
  quoteExpiresAt: new Date("2026-11-18T12:30:00.000Z"),
  now: new Date("2026-11-18T12:00:00.000Z"),
  buyer: {
    name: "Maria Convidada",
    email: "maria@example.com",
    cpf: "12345678909",
    phone: "11987654321",
  },
  platformRecipientId: "rp_platformFixture01",
  coupleRecipientId: "rp_fixtureRecipient01",
});

describe("Pagar.me order client", () => {
  it("creates an order with the checkout id as Idempotency-Key", async () => {
    const fetch = respond(200, fixture("order-pix-pending"));
    const order = await createPagarmeOrderClient({
      secretKey,
      fetch,
    }).createOrder(request);
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe("https://api.pagar.me/core/v5/orders");
    expect(init?.method).toBe("POST");
    expect(new Headers(init?.headers).get("idempotency-key")).toBe(
      "checkout-fixture-1",
    );
    expect(JSON.parse(String(init?.body))).toEqual(request.body);
    expect(order).toMatchObject({
      id: "or_fixtureOrder0001",
      code: "checkout-fixture-1",
      status: "pending",
      amountCents: 10369,
    });
    expect(order.charges[0]).toMatchObject({
      id: "ch_fixtureCharge001",
      status: "pending",
      paymentMethod: "pix",
      pix: {
        qrCode: "00020101021226820014br.gov.bcb.pix2560fixture",
        qrCodeUrl:
          "https://api.pagar.me/core/v5/transactions/tran_fixtureTx0001/qrcode?payment_method=pix",
        expiresAt: "2026-11-18T12:30:00.000Z",
      },
    });
  });

  it("reads a paid card order with installments and the split rules", async () => {
    const fetch = respond(200, fixture("order-card-paid"));
    const order = await createPagarmeOrderClient({
      secretKey,
      fetch,
    }).getOrder("or_fixtureOrder0002");
    expect(fetch.mock.calls[0][0]).toBe(
      "https://api.pagar.me/core/v5/orders/or_fixtureOrder0002",
    );
    expect(fetch.mock.calls[0][1]?.method).toBe("GET");
    expect(order.status).toBe("paid");
    expect(order.charges[0]).toMatchObject({
      id: "ch_fixtureCharge002",
      status: "paid",
      paidAmountCents: 11890,
      installments: 6,
      pix: null,
      split: [
        { recipientId: "rp_platformFixture01", amountCents: 859 },
        { recipientId: "rp_fixtureRecipient01", amountCents: 11031 },
      ],
    });
  });

  it("reads split rules echoed for re_ and pp_ recipients", async () => {
    const body = JSON.parse(
      JSON.stringify(fixture("order-card-paid"))
        .replaceAll('"rp_platformFixture01"', '"re_platformFixture01"')
        .replaceAll('"rp_fixtureRecipient01"', '"pp_fixtureRecipient01"'),
    );
    const order = await createPagarmeOrderClient({
      secretKey,
      fetch: respond(200, body),
    }).getOrder("or_fixtureOrder0002");
    expect(order.charges[0].split).toEqual([
      { recipientId: "re_platformFixture01", amountCents: 859 },
      { recipientId: "pp_fixtureRecipient01", amountCents: 11031 },
    ]);
  });

  it("finds an order by its code and returns null when absent", async () => {
    const found = respond(200, fixture("orders-list-by-code"));
    expect(
      (
        await createPagarmeOrderClient({
          secretKey,
          fetch: found,
        }).findOrderByCode("checkout-fixture-2")
      )?.id,
    ).toBe("or_fixtureOrder0002");
    expect(found.mock.calls[0][0]).toBe(
      "https://api.pagar.me/core/v5/orders?code=checkout-fixture-2",
    );
    expect(
      await createPagarmeOrderClient({
        secretKey,
        fetch: respond(200, fixture("orders-list-empty")),
      }).findOrderByCode("checkout-fixture-9"),
    ).toBeNull();
  });

  it("cancels (refunds) a whole charge with DELETE /charges/{id}", async () => {
    const fetch = respond(200, fixture("charge-canceled"));
    const charge = await createPagarmeOrderClient({
      secretKey,
      fetch,
    }).cancelCharge("ch_fixtureCharge002", "refund-op-1");
    expect(fetch.mock.calls[0][0]).toBe(
      "https://api.pagar.me/core/v5/charges/ch_fixtureCharge002",
    );
    expect(fetch.mock.calls[0][1]?.method).toBe("DELETE");
    expect(
      new Headers(fetch.mock.calls[0][1]?.headers).get("idempotency-key"),
    ).toBe("refund-op-1");
    expect(charge).toMatchObject({
      id: "ch_fixtureCharge002",
      status: "canceled",
      transactionStatus: "refunded",
      canceledAmountCents: 11890,
    });
  });

  it("keeps 4xx as a rejection and 5xx as an unknown outcome", async () => {
    await expect(
      createPagarmeOrderClient({
        secretKey,
        fetch: respond(422, fixture("error-422-validation")),
      }).createOrder(request),
    ).rejects.toBeInstanceOf(PagarmeRejectedError);
    await expect(
      createPagarmeOrderClient({
        secretKey,
        fetch: respond(500, fixture("error-500")),
      }).createOrder(request),
    ).rejects.toBeInstanceOf(PagarmeUnknownOutcomeError);
  });

  it("reads only the decline signals of a refused card charge", () => {
    const raw = JSON.parse(JSON.stringify(fixture("order-card-failed")));
    const transaction = raw.charges[0].last_transaction;
    transaction.acquirer_return_code = "51";
    transaction.acquirer_message = "Saldo insuficiente para Maria";
    transaction.antifraud_response = { status: "Approved", score: "12" };
    const charge = readPagarmeCharge(raw.charges[0]);
    expect(charge).toMatchObject({
      status: "failed",
      transactionStatus: "not_authorized",
      paidAmountCents: null,
      acquirerReturnCode: "51",
      antifraudStatus: "approved",
    });
    expect(JSON.stringify(charge)).not.toMatch(/Maria|insuficiente|MARIA C/);
  });

  it("ignores decline signals with an unexpected shape instead of failing the read", () => {
    const raw = JSON.parse(JSON.stringify(fixture("order-card-failed")));
    const transaction = raw.charges[0].last_transaction;
    transaction.acquirer_return_code = { code: 51 };
    transaction.antifraud_response = "reproved";
    expect(readPagarmeCharge(raw.charges[0])).toMatchObject({
      acquirerReturnCode: null,
      antifraudStatus: null,
    });
    expect(readPagarmeCharge(fixture("charge-canceled"))).toMatchObject({
      acquirerReturnCode: null,
      antifraudStatus: null,
    });
  });

  it("treats a malformed order body as an unknown outcome", async () => {
    await expect(
      createPagarmeOrderClient({
        secretKey,
        fetch: respond(200, { id: "not-an-order", charges: "x" }),
      }).createOrder(request),
    ).rejects.toBeInstanceOf(PagarmeUnknownOutcomeError);
  });

  it("refuses unsafe identifiers before calling the API", async () => {
    const fetch = respond(200, {});
    const client = createPagarmeOrderClient({ secretKey, fetch });
    await expect(client.getOrder("../recipients")).rejects.toThrow();
    await expect(client.cancelCharge("or_1", "key")).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("Pagar.me charge lookup by code", () => {
  /** The paid card charge of order-card-paid, with another id. */
  function chargeBody(id: string, code = "checkout-fixture-2") {
    const order = JSON.parse(JSON.stringify(fixture("order-card-paid")));
    return { ...order.charges[0], id, code };
  }

  it("lists the charges of a checkout with GET /charges?code=", async () => {
    const fetch = respond(200, {
      data: [
        chargeBody("ch_fixtureCharge002"),
        chargeBody("ch_fixtureExtra0002"),
      ],
      paging: { total: 2 },
    });
    const charges = await createPagarmeOrderClient({
      secretKey,
      fetch,
    }).findChargesByCode("checkout-fixture-2");
    expect(fetch.mock.calls[0][0]).toBe(
      "https://api.pagar.me/core/v5/charges?code=checkout-fixture-2&size=100",
    );
    expect(fetch.mock.calls[0][1]?.method).toBe("GET");
    expect(charges.map((charge) => charge.id)).toEqual([
      "ch_fixtureCharge002",
      "ch_fixtureExtra0002",
    ]);
    expect(charges[1]).toMatchObject({
      status: "paid",
      paidAmountCents: 11890,
      code: "checkout-fixture-2",
    });
  });

  it("keeps only charges whose code matches exactly and reads an empty list", async () => {
    const charges = await createPagarmeOrderClient({
      secretKey,
      fetch: respond(200, {
        data: [
          chargeBody("ch_fixtureCharge002"),
          chargeBody("ch_fixtureOther0001", "checkout-fixture-20"),
        ],
      }),
    }).findChargesByCode("checkout-fixture-2");
    expect(charges.map((charge) => charge.id)).toEqual(["ch_fixtureCharge002"]);
    expect(
      await createPagarmeOrderClient({
        secretKey,
        fetch: respond(200, { data: [] }),
      }).findChargesByCode("checkout-fixture-9"),
    ).toEqual([]);
  });

  it.each([
    ["a body without a data list", { charges: [] }],
    ["a list that is not an object", []],
    ["a malformed charge", { data: [{ id: "not-a-charge" }] }],
    [
      "a listed charge without a code",
      { data: [{ ...chargeBody("ch_fixtureCharge002"), code: null }] },
    ],
    [
      "more charges than one page may hold",
      {
        data: Array.from({ length: 101 }, (_, index) =>
          chargeBody(`ch_fixtureMany${String(index).padStart(4, "0")}`),
        ),
      },
    ],
    [
      "a page that says more charges exist than it lists",
      { data: [chargeBody("ch_fixtureCharge002")], paging: { total: 2 } },
    ],
  ])("treats %s as an unreadable lookup", async (_label, body) => {
    await expect(
      createPagarmeOrderClient({
        secretKey,
        fetch: respond(200, body),
      }).findChargesByCode("checkout-fixture-2"),
    ).rejects.toBeInstanceOf(PagarmeUnknownOutcomeError);
  });

  it("keeps 4xx as a rejection and 5xx as an unknown outcome", async () => {
    await expect(
      createPagarmeOrderClient({
        secretKey,
        fetch: respond(401, fixture("error-401-unauthorized")),
      }).findChargesByCode("checkout-fixture-2"),
    ).rejects.toBeInstanceOf(PagarmeRejectedError);
    await expect(
      createPagarmeOrderClient({
        secretKey,
        fetch: respond(500, fixture("error-500")),
      }).findChargesByCode("checkout-fixture-2"),
    ).rejects.toBeInstanceOf(PagarmeUnknownOutcomeError);
  });

  it("refuses an unsafe code before calling the API", async () => {
    const fetch = respond(200, { data: [] });
    await expect(
      createPagarmeOrderClient({ secretKey, fetch }).findChargesByCode(
        "x&status=paid",
      ),
    ).rejects.toThrow(TypeError);
    expect(fetch).not.toHaveBeenCalled();
  });
});
