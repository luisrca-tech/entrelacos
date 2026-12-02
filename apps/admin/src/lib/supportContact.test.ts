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
  const gift = {
    name: "Jantar da lua de mel",
    netCents: 1180,
    paidAt: new Date("2026-12-02T01:19:00.000Z"),
    installments: 1,
    reference: "3f9a1c2e",
  };
  const request = (change: Partial<typeof gift> = {}) =>
    ({ topic: "anticipation_pending", gift: { ...gift, ...change } }) as const;

  it("names the site, the gift, its amount, paid date, installments and reference", () => {
    expect(supportMessage(activeSite, request())).toBe(
      'Olá! Sou responsável pelo site Daphnne e Samuel (daphnne-e-samuel.entrelacosbr.site) no Entrelaços. O presente "Jantar da lua de mel", de R$ 11,80, pago em 01/12/2026, não foi antecipado no prazo e aparece com liberação em 1 parcela. Podem verificar? Referência: 3f9a1c2e',
    );
  });

  it("counts installments in the plural", () => {
    expect(supportMessage(activeSite, request({ installments: 6 }))).toContain(
      "aparece com liberação em 6 parcelas.",
    );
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
