import { describe, expect, it } from "vitest";
import { ApiError } from "../lib/apiClient";
import {
  bankAccountChangeProblem,
  describeBankAccountChange,
  readBankAccountChange,
} from "./receivingBankAccountForm";

describe("bank account change form", () => {
  it("reads the masks people type into the change contract, without holder fields", () => {
    expect(
      readBankAccountChange({
        bank: "260",
        accountType: "savings",
        branch: "0001",
        account: "1234567890-1",
        holderName: "ignored",
      }),
    ).toEqual({
      account: {
        bank: "260",
        branchNumber: "0001",
        accountNumber: "1234567890",
        accountCheckDigit: "1",
        type: "savings",
      },
    });
    expect(
      readBankAccountChange({
        bank: "other",
        bankCode: "0336",
        accountType: "checking",
        branch: "1234-5",
        account: "12.345x",
      }),
    ).toEqual({
      account: {
        bank: "336",
        branchNumber: "1234",
        branchCheckDigit: "5",
        accountNumber: "12345",
        accountCheckDigit: "X",
        type: "checking",
      },
    });
  });

  it("points each invalid input at the registration's pt-BR hint", () => {
    const result = readBankAccountChange({
      bank: "",
      accountType: "",
      branch: "12345",
      account: "1".repeat(15),
    });
    expect(result).toEqual({
      errors: {
        bank: "Banco: escolha o banco ou informe o código de 3 números.",
        accountType: "Tipo de conta: escolha o tipo de conta.",
        branch:
          "Agência: use até 4 números; o dígito, se houver, vai depois do hífen.",
        account:
          "Conta com dígito: informe a conta, com até 13 números, e o dígito.",
      },
    });
  });

  it("summarizes the change with the registration's account confirmation", () => {
    expect(
      describeBankAccountChange({
        bank: "260",
        branchNumber: "0001",
        accountNumber: "1234567890",
        accountCheckDigit: "1",
        type: "savings",
      }),
    ).toEqual({
      bank: "Nubank (260)",
      branch: "0001",
      account: "Conta 1234567890, dígito 1",
      type: "Conta poupança",
    });
    expect(
      describeBankAccountChange({
        bank: "999",
        branchNumber: "1234",
        branchCheckDigit: "5",
        accountNumber: "12345",
        accountCheckDigit: "X",
        type: "checking",
      }),
    ).toMatchObject({
      bank: "Banco 999",
      branch: "1234, dígito 5",
      type: "Conta corrente",
    });
  });

  it.each([
    [
      new ApiError(409, "BANK_ACCOUNT_CHANGE_BLOCKED"),
      "blocked",
      "Há um saque em andamento",
    ],
    [
      new ApiError(502, "BANK_ACCOUNT_CHANGE_PLATFORM_ERROR"),
      "platform",
      "Nada foi alterado",
    ],
    [new ApiError(403, "RECENT_AUTH_REQUIRED"), "auth", "senha"],
    [new ApiError(403, "RECIPIENT_REQUIRED"), "holder", "titular"],
    [
      new ApiError(503, "BANK_ACCOUNT_CHANGE_UNAVAILABLE"),
      "unavailable",
      "Nada foi alterado",
    ],
  ])("explains %s in pt-BR", (cause, kind, text) => {
    const problem = bankAccountChangeProblem(cause);
    expect(problem.kind).toBe(kind);
    expect(problem.text).toContain(text);
  });

  it("maps a Pagar.me refusal onto the inputs it names", () => {
    const problem = bankAccountChangeProblem(
      new ApiError(422, "BANK_ACCOUNT_CHANGE_REJECTED", {
        code: "BANK_ACCOUNT_CHANGE_REJECTED",
        provider: {
          message: "The request is invalid.",
          fields: [
            {
              field: "bank_account.account_number",
              messages: ["Invalid account."],
            },
          ],
        },
      }),
    );
    expect(problem).toMatchObject({
      kind: "rejected",
      text: "A Pagar.me recusou a nova conta. Nada foi alterado: corrija os dados indicados e revise de novo.",
      fieldErrors: {
        account:
          "Conta com dígito: confira o número da conta e o dígito, como aparecem no app do banco.",
      },
    });
  });
});
