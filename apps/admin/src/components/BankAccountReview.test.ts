import { describe, expect, it } from "vitest";
import { bankAccountReviewRows } from "./BankAccountReview";

/** Fictitious account. */
const account = {
  bank: "001",
  branchNumber: "1584",
  branchCheckDigit: "9",
  accountNumber: "00210169",
  accountCheckDigit: "x",
  type: "savings" as const,
  holderName: "TITULAR FICTICIO",
};

describe("bank account review rows", () => {
  it("shows bank name and code, agency, account, digit, type and holder in full", () => {
    expect(bankAccountReviewRows(account)).toEqual([
      ["Banco", "Banco do Brasil (001)"],
      ["Agência", "1584-9"],
      ["Conta", "00210169"],
      ["Dígito", "X"],
      ["Tipo", "Conta poupança"],
      ["Titular", "TITULAR FICTICIO"],
    ]);
  });

  it("says a letter digit goes as 0 where it is sent so", () => {
    expect(bankAccountReviewRows(account, true)[3]).toEqual([
      "Dígito",
      "0 (X no app do banco)",
    ]);
    expect(
      bankAccountReviewRows({ ...account, accountCheckDigit: "1x" }, true)[3],
    ).toEqual(["Dígito", "10 (1X no app do banco)"]);
  });

  it("names a bank outside the list by its code and leaves out a missing holder", () => {
    expect(
      bankAccountReviewRows({
        bank: "999",
        branchNumber: "1234",
        accountNumber: "12345",
        accountCheckDigit: "1",
      }),
    ).toEqual([
      ["Banco", "Banco 999"],
      ["Agência", "1234"],
      ["Conta", "12345"],
      ["Dígito", "1"],
    ]);
  });
});
