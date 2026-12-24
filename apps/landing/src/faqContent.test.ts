import { describe, expect, it } from "vitest";
import { GIFT_PLATFORM_TARIFFS } from "../../../packages/contracts/src/giftTariffs";
import { faqTopics } from "./faqContent";
import { faqMeta } from "./pageMeta";

const brl = (cents: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" })
    .format(cents / 100)
    .replace(/\s/g, " ");
const questions = faqTopics.flatMap((topic) => topic.questions);
const text = faqTopics
  .flatMap((topic) => [
    topic.title,
    ...topic.questions.flatMap((item) => [
      item.question,
      item.answer,
      item.reference?.label ?? "",
    ]),
  ])
  .join("\n")
  .replace(/\s/g, " ");

describe("public FAQ payment content", () => {
  it("says that the purchase day changes card prices", () => {
    const answer = questions.find(
      ({ question }) => question === "O preço de um presente pode mudar?",
    )?.answer;
    expect(answer).toMatch(/^Pode\. No cartão, o total varia conforme a data/);
  });

  it("names Pagar.me as the payment provider", () => {
    expect(text).toContain("Pagar.me");
    for (const { reference } of questions)
      if (reference)
        expect(new URL(reference.href).hostname).toMatch(/(^|\.)pagar\.me$/);
  });

  it("states the card installment limit from the tariff table", () => {
    expect(GIFT_PLATFORM_TARIFFS.maxInstallments).toBe(6);
    expect(text).toContain(`até ${GIFT_PLATFORM_TARIFFS.maxInstallments}x`);
    expect(text).not.toMatch(/12 parcelas|12x/);
  });

  it("explains that the couple receives the whole gift", () => {
    expect(text).toContain("100%");
    expect(text).toMatch(/convidado paga/i);
  });

  it("explains card and Pix release times", () => {
    expect(text).toMatch(/até 2 dias úteis/);
    // Pix is not anticipated, so it is available once confirmed (decision
    // register, "Receiving"); the copy ties it to confirmation, not "imediato".
    expect(text).toMatch(/Pix[^.]*assim que o pagamento é confirmado/);
    expect(text).not.toMatch(/imediat/);
  });

  it("explains the holder declaration and the Entrelaços check before receiving", () => {
    expect(text).toMatch(/declara que o CPF e a conta bancária são dele/);
    expect(text).toMatch(/18 anos ou mais/);
    expect(text).not.toMatch(
      /selfie|prova de vida|20 minutos|Verificar identidade/i,
    );
  });

  it("states the withdrawal fee from the tariff table", () => {
    expect(brl(GIFT_PLATFORM_TARIFFS.withdrawalFeeCents)).toBe("R$ 3,67");
    expect(text).toContain(brl(GIFT_PLATFORM_TARIFFS.withdrawalFeeCents));
  });

  it("does not promise free withdrawals to any bank", () => {
    expect(text).not.toMatch(/Banco Stone|gratuit|sem custo|grátis/i);
  });

  it("explains how card and identity data are protected", () => {
    expect(text).toMatch(/número do cartão[^.]*direto[^.]*Pagar\.me/);
    expect(text).toMatch(/nunca o número nem o CVV/);
  });

  it("never names the previous provider", () => {
    expect(text).not.toMatch(/asaas/i);
  });

  it("does not repeat a question", () => {
    const unique = new Set(questions.map((item) => item.question));
    expect(unique.size).toBe(questions.length);
  });

  it("answers every subject promised by the page description", () => {
    const text = faqTopics
      .flatMap((topic) =>
        topic.questions.flatMap((item) => [item.question, item.answer]),
      )
      .join("\n");
    expect(faqMeta.description).toMatch(
      /^Preço, prazo, personalização, presentes em Pix ou cartão, taxas e saques:/,
    );
    for (const subject of [
      /custa R\$/,
      /prazo/,
      /personalização/,
      /Pix e cartão/,
      /taxas/,
      /saque/,
    ])
      expect(text).toMatch(subject);
    expect(text).toContain("Pagar.me");
  });
});
