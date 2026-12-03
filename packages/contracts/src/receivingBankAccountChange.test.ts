import { describe, expect, it } from "vitest";
import {
  receivingBankAccountChangeInputSchema,
  receivingBankAccountChangeResultSchema,
  receivingBankAccountViewSchema,
} from "./index";

const token = `fr1.payload.${"a".repeat(43)}`;
const bankAccount = {
  bank: "341",
  branchNumber: "1234",
  branchCheckDigit: "5",
  accountNumber: "1234567890123",
  accountCheckDigit: "X",
  type: "checking",
};

describe("receiving bank account change contract", () => {
  it("accepts the payout account without any holder field", () => {
    expect(
      receivingBankAccountChangeInputSchema.safeParse({
        bankAccount,
        reauthenticationToken: token,
        confirmSameHolderDocument: true,
      }).success,
    ).toBe(true);
  });

  it.each([
    ["a holder name", { ...bankAccount, holderName: "MARIA" }],
    ["a holder document", { ...bankAccount, holderDocument: "00000000000" }],
    ["a 14-digit account", { ...bankAccount, accountNumber: "1".repeat(14) }],
    ["a 5-digit branch", { ...bankAccount, branchNumber: "12345" }],
    ["a 2-digit bank", { ...bankAccount, bank: "34" }],
    ["an unknown type", { ...bankAccount, type: "payment" }],
    ["no account check digit", { ...bankAccount, accountCheckDigit: "" }],
  ])("refuses %s", (_label, value) => {
    expect(
      receivingBankAccountChangeInputSchema.safeParse({
        bankAccount: value,
        reauthenticationToken: token,
        confirmSameHolderDocument: true,
      }).success,
    ).toBe(false);
  });

  it("requires the same-document confirmation and the password proof", () => {
    expect(
      receivingBankAccountChangeInputSchema.safeParse({
        bankAccount,
        reauthenticationToken: token,
      }).success,
    ).toBe(false);
    expect(
      receivingBankAccountChangeInputSchema.safeParse({
        bankAccount,
        confirmSameHolderDocument: true,
      }).success,
    ).toBe(false);
  });

  it("only exposes a masked account", () => {
    const view = {
      siteId: "site-one",
      mode: "sandbox",
      maskedAccount: "Conta **** 1234",
      destinationVersion: 2,
      bankState: "PENDING",
      isHolder: true,
      changeBlock: null,
    };
    expect(receivingBankAccountViewSchema.safeParse(view).success).toBe(true);
    expect(
      receivingBankAccountViewSchema.safeParse({
        ...view,
        maskedAccount: "Conta 123456789",
      }).success,
    ).toBe(false);
    expect(
      receivingBankAccountChangeResultSchema.safeParse({
        outcome: "CHANGED",
        bankAccount: view,
      }).success,
    ).toBe(true);
    expect(
      receivingBankAccountChangeResultSchema.safeParse({
        outcome: "CONFIRMING",
      }).success,
    ).toBe(true);
  });
});
