import { describe, expect, it } from "vitest";
import {
  bankAccountHints,
  bankRuleMessage,
  liveBankAccountIssues,
} from "./bankAccountHints";

describe("bank account hints", () => {
  it("describes each bank's format under the inputs", () => {
    expect(bankAccountHints("001")).toEqual({
      branch:
        "Agência: 4 números + dígito, como 1234-5. Se o dígito for X, digite 0.",
      account: "Conta: até 8 números, sem o dígito.",
      checkDigit: "1 número ou X.",
    });
    expect(bankAccountHints("237")).toMatchObject({
      branch:
        "Agência: 4 números + dígito, como 1234-5. Se o dígito for P, digite 0.",
      account: "Conta: até 7 números, sem o dígito.",
      checkDigit: "1 número. Se for P, digite 0.",
    });
    expect(bankAccountHints("341")).toMatchObject({
      branch: "Agência: 4 números, sem dígito.",
      account: "Conta: 5 números, sem o dígito.",
    });
    expect(bankAccountHints("260").branch).toBe("Agência: no Nubank é 0001.");
    expect(bankAccountHints("104").account).toBe(
      "Conta: operação (3 números) + conta (8 números), ou a conta nova de 12 números.",
    );
    expect(bankAccountHints("")).toEqual({
      branch: "Agência: até 4 números. Se tiver dígito, use hífen: 1234-5.",
      account: "Conta: até 13 números, sem o dígito.",
      checkDigit: "1 número ou X.",
    });
  });

  it("explains a refused Itaú digit pointing at the agency too", () => {
    expect(bankRuleMessage("ACCOUNT_CHECK_DIGIT", "341")).toBe(
      "Dígito: não confere com a agência e a conta. No Itaú o dígito depende da agência: confira as duas no app do banco.",
    );
    expect(bankRuleMessage("ACCOUNT_CHECK_DIGIT", "001")).toBe(
      "Dígito: não confere com o número da conta. Confira no app do banco.",
    );
    expect(bankRuleMessage("ACCOUNT_CHECK_DIGIT_UNCONFIRMED", "260")).toBe(
      "O dígito não confere com o padrão do Nubank. Confira no app: Perfil › Dados da conta.",
    );
  });

  it("checks what was typed only once the digit is there", () => {
    const typed = {
      bank: "001",
      branch: "1584-9",
      accountNumber: "00210169",
      accountCheckDigit: "",
    };
    expect(liveBankAccountIssues(typed)).toEqual([]);
    expect(liveBankAccountIssues({ ...typed, accountCheckDigit: "7" })).toEqual(
      [
        {
          level: "error",
          field: "accountCheckDigit",
          code: "ACCOUNT_CHECK_DIGIT",
        },
      ],
    );
    expect(
      liveBankAccountIssues({
        bank: "260",
        branch: "0001",
        accountNumber: "5216125",
        accountCheckDigit: "1",
      }),
    ).toEqual([
      {
        level: "confirm",
        field: "accountCheckDigit",
        code: "ACCOUNT_CHECK_DIGIT_UNCONFIRMED",
      },
    ]);
  });
});
