import { describe, expect, it } from "vitest";
import { supportMessage, supportWhatsAppUrl } from "./supportContact";

const decodedText = (url: string) =>
  new URL(url).searchParams.get("text") ?? "";

const activeSite = {
  displayName: "Daphnne e Samuel",
  publicUrl: "https://daphnne-e-samuel.entrelacosbr.site/",
  lifecycle: "ACTIVE",
} as const;

describe("supportWhatsAppUrl", () => {
  it("opens the Entrelaços WhatsApp Business number", () => {
    const url = new URL(supportWhatsAppUrl(null));
    expect(url.origin).toBe("https://wa.me");
    expect(url.pathname).toBe("/5562991339861");
  });

  it("names the active couple site and its address in the ready message", () => {
    const url = supportWhatsAppUrl(activeSite);
    expect(decodedText(url)).toBe(
      "Olá! Sou responsável pelo site Daphnne e Samuel (daphnne-e-samuel.entrelacosbr.site) no Entrelaços e preciso de ajuda com os recebimentos.",
    );
    expect(url).not.toContain(" ");
  });

  it("asks a general question when the topic is general", () => {
    expect(decodedText(supportWhatsAppUrl(activeSite, "general"))).toBe(
      "Olá! Sou responsável pelo site Daphnne e Samuel (daphnne-e-samuel.entrelacosbr.site) no Entrelaços e tenho uma dúvida.",
    );
    expect(supportMessage(null, "general")).toBe(
      "Olá! Tenho uma dúvida sobre o painel do Entrelaços.",
    );
  });

  it.each(["DRAFT", "IN_REVIEW", "INACTIVE", undefined])(
    "leaves the address out while the site is %s",
    (lifecycle) => {
      expect(supportMessage({ ...activeSite, lifecycle })).toBe(
        "Olá! Sou responsável pelo site Daphnne e Samuel no Entrelaços e preciso de ajuda com os recebimentos.",
      );
    },
  );

  it("keeps the site name when the site has no public address yet", () => {
    expect(supportMessage({ ...activeSite, publicUrl: null })).toBe(
      "Olá! Sou responsável pelo site Daphnne e Samuel no Entrelaços e preciso de ajuda com os recebimentos.",
    );
  });

  it("ignores an address that is not a valid URL", () => {
    expect(supportMessage({ ...activeSite, publicUrl: "not a url" })).toBe(
      "Olá! Sou responsável pelo site Daphnne e Samuel no Entrelaços e preciso de ajuda com os recebimentos.",
    );
  });

  it("falls back to a generic message without site context", () => {
    expect(supportMessage(null)).toBe(
      "Olá! Preciso de ajuda com os recebimentos do meu site no Entrelaços.",
    );
    expect(supportMessage({ displayName: "  ", publicUrl: null })).toBe(
      "Olá! Preciso de ajuda com os recebimentos do meu site no Entrelaços.",
    );
  });
});

describe("anticipation pending topic", () => {
  // Paid Tuesday 2026-12-01 at 22:19 in Brasília (01:19 UTC on the 2nd).
  const gift: {
    name: string;
    netCents: number;
    paidAt: Date;
    installments: number;
    reference: string;
    releaseOn?: string;
  } = {
    name: "Jantar da lua de mel",
    netCents: 1180,
    paidAt: new Date("2026-12-02T01:19:00.000Z"),
    installments: 1,
    reference: "3f9a1c2e",
    // The receivable's São Paulo civil date.
    releaseOn: "2027-01-04",
  };
  const request = (change: Partial<typeof gift> = {}) =>
    ({ topic: "anticipation_pending", gift: { ...gift, ...change } }) as const;

  it("names the site, the gift, its amount, paid date, installments and reference", () => {
    expect(supportMessage(activeSite, request())).toBe(
      'Olá! Sou responsável pelo site Daphnne e Samuel (daphnne-e-samuel.entrelacosbr.site) no Entrelaços. O presente "Jantar da lua de mel", de R$ 11,80, pago em 01/12/2026, não foi antecipado no prazo e está com liberação prevista para 04/01/2027. Podem verificar? Referência: 3f9a1c2e',
    );
  });

  it("states a 1x card without a date when its receivable date is unknown", () => {
    expect(supportMessage(null, request({ releaseOn: undefined }))).toContain(
      "pago em 01/12/2026, não foi antecipado no prazo. Podem verificar? Referência: 3f9a1c2e",
    );
  });

  it("states installments with the next upcoming one", () => {
    expect(
      supportMessage(
        activeSite,
        request({ installments: 6, releaseOn: "2026-12-30" }),
      ),
    ).toContain(
      "não foi antecipado no prazo e está com liberação em 6 parcelas (próxima em 30/12/2026). Podem verificar?",
    );
  });

  it("drops the parenthesis when no installment is still upcoming", () => {
    const text = supportMessage(
      null,
      request({ installments: 6, releaseOn: undefined }),
    );
    expect(text).toContain(
      "não foi antecipado no prazo e está com liberação em 6 parcelas. Podem verificar?",
    );
    expect(text).not.toContain("(");
  });

  it("leaves the address out unless the site is ACTIVE", () => {
    expect(
      supportMessage({ ...activeSite, lifecycle: "DRAFT" }, request()),
    ).toMatch(
      /^Olá! Sou responsável pelo site Daphnne e Samuel no Entrelaços\. O presente /,
    );
  });

  it("has a variant without a site name", () => {
    for (const site of [null, { ...activeSite, displayName: "  " }])
      expect(supportMessage(site, request())).toMatch(
        /^Olá! Sou responsável por um site no Entrelaços\. O presente "Jantar da lua de mel", /,
      );
  });

  it("formats the amount in BRL and the date on the São Paulo calendar", () => {
    const text = supportMessage(
      null,
      request({
        netCents: 123_456,
        // 23:30 on 31/12 in São Paulo is already 01/01 in UTC.
        paidAt: new Date("2027-01-01T02:30:00.000Z"),
      }),
    );
    expect(text).toContain("de R$ 1.234,56, pago em 31/12/2026,");
    expect(text).not.toContain(" ");
  });

  it("encodes a percent sign so the link decodes to the exact message", () => {
    const value = request({ name: "Jogo de cama 100% algodão" });
    const url = supportWhatsAppUrl(activeSite, value);
    expect(url).toContain("100%25%20algod%C3%A3o");
    expect(decodedText(url)).toBe(supportMessage(activeSite, value));
  });

  it("encodes quotes, accents and parentheses in the link", () => {
    const url = supportWhatsAppUrl(
      activeSite,
      request({ name: 'Vinho "Reserva" (safra 2020) & taças' }),
    );
    expect(url).not.toMatch(/[ "()&]/);
    expect(url.split("?text=")[1]).not.toMatch(/[^A-Za-z0-9%._~-]/);
    expect(decodedText(url)).toContain(
      'O presente "Vinho "Reserva" (safra 2020) & taças", de R$ 11,80',
    );
    expect(decodedText(url)).toContain("não foi antecipado");
  });
});

describe("withdrawal not received topic", () => {
  const withdrawal = {
    netCents: 9633,
    // 04/12 21:30 in São Paulo, already 05/12 in UTC.
    requestedAt: new Date("2026-12-05T00:30:00.000Z"),
    transferReference: "544417786",
  };

  it("names the site, the net amount, the request day and the transfer", () => {
    expect(
      supportMessage(activeSite, {
        topic: "withdrawal_not_received",
        withdrawal,
      }),
    ).toBe(
      "Olá! Sou do site Daphnne e Samuel. Meu saque de R$ 96,33, pedido em 04/12 (transferência 544417786), ainda não chegou na minha conta.",
    );
  });

  it("drops the transfer when the provider gave none and the site when unknown", () => {
    expect(
      supportMessage(null, {
        topic: "withdrawal_not_received",
        withdrawal: { ...withdrawal, transferReference: null },
      }),
    ).toBe(
      "Olá! Meu saque de R$ 96,33, pedido em 04/12, ainda não chegou na minha conta.",
    );
  });

  it("never carries bank account data, even when it is at hand", () => {
    const text = decodedText(
      supportWhatsAppUrl(activeSite, {
        topic: "withdrawal_not_received",
        withdrawal: {
          ...withdrawal,
          bankName: "Banco Exemplo",
          branch: "0001",
          account: "12345-6",
          document: "123.456.789-09",
          holderName: "Daphnne Souza",
        } as never,
      }),
    );
    for (const secret of [
      "Banco Exemplo",
      "0001",
      "12345-6",
      "123.456.789-09",
      "Daphnne Souza",
      "agência",
      "CPF",
      "CNPJ",
    ])
      expect(text).not.toContain(secret);
  });
});
