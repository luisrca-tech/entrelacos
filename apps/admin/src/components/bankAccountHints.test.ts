import { PAGARME_WITHDRAWAL_FEE_CENTS } from "@entrelacos/contracts";
import { describe, expect, it } from "vitest";
import {
  bankAccountCopy,
  bankAccountHints,
  bankRuleMessage,
  liveBankAccountIssues,
} from "./bankAccountHints";

describe("bank account hints", () => {
  it("describes each bank's format under the inputs", () => {
    expect(bankAccountHints("001")).toEqual({
      branch: "4 números + dígito, como 1234-5. Se o dígito for X, digite 0.",
      account: "Até 8 números, sem o dígito. Não acrescente zeros.",
      checkDigit: "Só o dígito. Se for X, digite 0.",
    });
    expect(bankAccountHints("237")).toMatchObject({
      branch: "4 números + dígito, como 1234-5. Se o dígito for P, digite 0.",
      account: "Até 7 números, sem o dígito. Não acrescente zeros.",
      checkDigit: "Só o dígito. Se for P, digite 0.",
    });
    expect(bankAccountHints("341")).toMatchObject({
      branch: "4 números, sem o dígito.",
      account: "5 números, sem o dígito. Não acrescente zeros.",
    });
    expect(bankAccountHints("260").branch).toBe("No Nubank é 0001.");
    expect(bankAccountHints("104").account).toBe(
      "Operação (3 números) + conta (8 números), ou a conta nova de 12 números. Copie como aparece no app.",
    );
    expect(bankAccountHints("")).toEqual({
      branch: "Até 4 números. Se tiver dígito, use hífen: 1234-5.",
      account: "Até 13 números, sem o dígito. Não acrescente zeros.",
      checkDigit: "Só o dígito. Se for X, digite 0.",
    });
  });

  it("explains a refused Itaú digit pointing at the agency too", () => {
    expect(bankRuleMessage("ACCOUNT_CHECK_DIGIT", "341")).toBe(
      "O dígito da conta não confere com a agência e a conta. No Itaú o dígito depende da agência: confira as duas no app do banco.",
    );
    expect(bankRuleMessage("ACCOUNT_CHECK_DIGIT", "001")).toBe(
      "O dígito da conta não confere com o número. Confira no app do banco.",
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

describe("bank account registration copy", () => {
  it("warns about the fee from the single fee constant", () => {
    expect(PAGARME_WITHDRAWAL_FEE_CENTS).toBe(367);
    expect(bankAccountCopy.feeNotice()).toBe(
      "Confira com atenção. Se o banco, a agência ou a conta estiverem errados, o banco devolve o saque, mas a tarifa de transferência (hoje R$ 3,67) não volta.",
    );
    // Formatted from the cents it is given, never typed as text.
    expect(bankAccountCopy.feeNotice(500)).toContain("(hoje R$ 5,00)");
  });

  it("tells where the data comes from", () => {
    expect(bankAccountCopy.bankHint).toBe(
      "Copie banco, agência e conta do app do seu banco.",
    );
    expect(bankAccountCopy.reviewConfirm).toBe(
      "Conferi esses dados no app do meu banco",
    );
  });
});
