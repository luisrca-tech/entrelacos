import { describe, expect, it } from "vitest";
import { ApiError } from "../lib/apiClient";
import {
  bankAccountChangeProblem,
  bankAccountChangeSentence,
  changedTo,
  describeCurrentAccount,
  readBankAccountChange,
} from "./receivingBankAccountForm";

describe("bank account change form", () => {
  it("reads the account and its digit from separate inputs, without holder fields", () => {
    expect(
      readBankAccountChange({
        bank: "336",
        accountType: "savings",
        branch: "0001",
        accountNumber: "1234567890",
        accountCheckDigit: "1",
        holderName: "ignored",
      }),
    ).toEqual({
      account: {
        bank: "336",
        branchNumber: "0001",
        accountNumber: "1234567890",
        accountCheckDigit: "1",
        type: "savings",
      },
      confirmBankCheckDigit: false,
    });
    expect(
      readBankAccountChange({
        bank: "other",
        bankCode: "0336",
        accountType: "checking",
        branch: "1234-5",
        accountNumber: "12.345",
        accountCheckDigit: "x",
      }),
    ).toMatchObject({
      account: {
        bank: "336",
        branchNumber: "1234",
        branchCheckDigit: "5",
        accountNumber: "12345",
        accountCheckDigit: "X",
      },
    });
  });

  it("points each invalid input at its pt-BR hint", () => {
    expect(
      readBankAccountChange({
        bank: "",
        accountType: "",
        branch: "12345",
        accountNumber: "1".repeat(15),
        accountCheckDigit: "",
      }),
    ).toEqual({
      errors: {
        bank: "Banco: escolha o banco ou informe o código de 3 números.",
        accountType: "Tipo de conta: escolha o tipo de conta.",
        branch:
          "Agência: use até 4 números; o dígito, se houver, vai depois do hífen.",
        accountNumber:
          "Conta: informe a conta, com até 13 números, sem o dígito.",
        accountCheckDigit: "Dígito: informe o dígito da conta: 1 número ou X.",
      },
    });
  });

  it("refuses a Banco do Brasil digit that does not match the account", () => {
    expect(
      readBankAccountChange({
        bank: "001",
        accountType: "checking",
        branch: "1584-9",
        accountNumber: "00210169",
        accountCheckDigit: "7",
      }),
    ).toEqual({
      errors: {
        accountCheckDigit:
          "O dígito da conta não confere com o número. Confira no app do banco.",
      },
    });
  });

  it("blocks an account with more digits than the bank uses, even a leading 0", () => {
    expect(
      readBankAccountChange({
        bank: "001",
        accountType: "checking",
        branch: "1584-9",
        accountNumber: "000210169",
        accountCheckDigit: "6",
      }),
    ).toEqual({
      errors: { accountNumber: "Conta: use até 8 números, sem o dígito." },
    });
  });

  it("sends a Nubank digit off the bank pattern only after the holder's check", () => {
    const typed = {
      bank: "260",
      accountType: "checking",
      branch: "0001",
      accountNumber: "5216125",
      accountCheckDigit: "1",
    };
    expect(readBankAccountChange(typed)).toEqual({
      errors: {
        accountCheckDigit:
          "Marque “Conferi no app do banco” depois de conferir o dígito.",
      },
    });
    expect(
      readBankAccountChange({ ...typed, confirmBankCheckDigit: "on" }),
    ).toMatchObject({ confirmBankCheckDigit: true });
  });

  it("states the new account as the holder should find it in the bank app", () => {
    expect(
      bankAccountChangeSentence({
        bank: "260",
        branchNumber: "0001",
        accountNumber: "5216125",
        accountCheckDigit: "0",
        type: "checking",
      }),
    ).toBe(
      "Banco Nubank (260), agência 0001, conta 5216125, dígito 0. Confira no app do seu banco.",
    );
    expect(
      bankAccountChangeSentence({
        bank: "001",
        branchNumber: "1584",
        branchCheckDigit: "9",
        accountNumber: "00210169",
        accountCheckDigit: "6",
        type: "checking",
      }),
    ).toBe(
      "Banco do Brasil (001), agência 1584-9, conta 00210169, dígito 6. Confira no app do seu banco.",
    );
    expect(
      bankAccountChangeSentence({
        bank: "999",
        branchNumber: "1234",
        accountNumber: "12345",
        accountCheckDigit: "1",
        type: "savings",
      }),
    ).toBe(
      "Banco 999, agência 1234, conta 12345, dígito 1. Confira no app do seu banco.",
    );
  });

  it("says a letter digit goes as 0", () => {
    expect(
      bankAccountChangeSentence({
        bank: "001",
        branchNumber: "1584",
        branchCheckDigit: "9",
        accountNumber: "00210169",
        accountCheckDigit: "X",
        type: "checking",
      }),
    ).toContain("dígito 0 (X no app do banco)");
  });

  it("describes the account in use from the masked view", () => {
    expect(
      describeCurrentAccount({
        bankCode: "341",
        branch: "1234",
        maskedNumber: "•••• 45-1",
        type: "savings",
        holderName: "FIXTURE HOLDER",
      }),
    ).toEqual({
      bank: "Itaú (341)",
      branch: "1234",
      number: "•••• 45-1",
      type: "Conta poupança",
      holderName: "FIXTURE HOLDER",
    });
  });

  it("recognizes the new account in a later read", () => {
    const sent = {
      bank: "341",
      branchNumber: "1234",
      accountNumber: "12345",
      accountCheckDigit: "1",
      type: "checking" as const,
    };
    const account = {
      bankCode: "341",
      branch: "1234",
      maskedNumber: "•••• 45-1",
      type: "checking" as const,
      holderName: null,
    };
    expect(changedTo(account, sent)).toBe(true);
    expect(changedTo({ ...account, maskedNumber: "•••• 44-1" }, sent)).toBe(
      false,
    );
    expect(changedTo(null, sent)).toBe(false);
    // A change of branch alone is not seen in the masked number.
    expect(changedTo({ ...account, branch: "4321" }, sent)).toBe(false);
    expect(changedTo({ ...account, type: "savings" }, sent)).toBe(false);
    // A letter digit is sent, and so read back, as 0.
    expect(
      changedTo(
        { ...account, maskedNumber: "•••• 45-0" },
        { ...sent, accountCheckDigit: "X" },
      ),
    ).toBe(true);
    expect(
      changedTo(
        { ...account, maskedNumber: "•••• 07-1" },
        { ...sent, accountNumber: "7" },
      ),
    ).toBe(true);
  });

  it.each([
    [
      new ApiError(409, "BANK_ACCOUNT_CHANGE_BLOCKED"),
      "blocked",
      "Há um saque em andamento. Você poderá trocar a conta quando ele for concluído.",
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

  it("asks to sign in again when the session expired, with nothing sent", () => {
    const problem = bankAccountChangeProblem(new ApiError(401, "UNAUTHORIZED"));
    expect(problem.kind).toBe("auth");
    expect(problem.text).toContain("sessão expirou");
  });

  it("says nothing changed for any other refusal the API answered", () => {
    for (const cause of [
      new ApiError(403, "FORBIDDEN"),
      new ApiError(503, "REAUTHENTICATION_UNAVAILABLE"),
      new ApiError(409, "RECEIVING_ACCOUNT_REQUIRED"),
    ]) {
      const problem = bankAccountChangeProblem(cause);
      expect(problem.kind).toBe("unavailable");
      expect(problem.text).toContain("Nada foi alterado");
    }
  });

  it("does not claim nothing changed when the answer never arrived", () => {
    for (const cause of [
      new TypeError("Failed to fetch"),
      new ApiError(500, "INTERNAL_ERROR"),
    ]) {
      const problem = bankAccountChangeProblem(cause);
      expect(problem.kind).toBe("unknown");
      expect(problem.text).not.toContain("Nada foi alterado");
      expect(problem.text).toContain("verificando");
    }
  });

  it("maps a Pagar.me refusal onto the inputs it names", () => {
    const problem = bankAccountChangeProblem(
      new ApiError(422, "BANK_ACCOUNT_CHANGE_REJECTED", {
        code: "BANK_ACCOUNT_CHANGE_REJECTED",
        provider: {
          message: "The request is invalid.",
          fields: [
            {
              field: "bank_account.account_check_digit",
              messages: ["Invalid account."],
            },
          ],
        },
      }),
    );
    expect(problem).toMatchObject({
      kind: "rejected",
      text: "A Pagar.me recusou a nova conta. Nada foi alterado: corrija os dados indicados e revise de novo.",
      fieldErrors: { accountCheckDigit: expect.stringMatching(/^Dígito: /) },
    });
  });

  it("says the account must be under the holder's CPF when Pagar.me refuses the document", () => {
    const problem = bankAccountChangeProblem(
      new ApiError(422, "BANK_ACCOUNT_CHANGE_REJECTED", {
        code: "BANK_ACCOUNT_CHANGE_REJECTED",
        provider: {
          message: "Bank account holder document must match recipient",
          fields: [],
        },
      }),
    );
    expect(problem.kind).toBe("document");
    expect(problem.text).toBe(
      "A Pagar.me recusou a conta porque ela não está no seu CPF. Nada foi alterado: use uma conta em seu nome.",
    );
  });

  it("names the inputs a bank rule refused on the server", () => {
    const problem = bankAccountChangeProblem(
      new ApiError(400, "VALIDATION_ERROR", {
        code: "VALIDATION_ERROR",
        fields: [
          {
            field: "bankAccount.accountCheckDigit",
            code: "ACCOUNT_CHECK_DIGIT",
          },
        ],
      }),
      "001",
    );
    expect(problem).toMatchObject({
      kind: "rejected",
      fieldErrors: {
        accountCheckDigit:
          "O dígito da conta não confere com o número. Confira no app do banco.",
      },
    });
  });
});
