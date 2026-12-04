import { describe, expect, it } from "vitest";
import {
  receivingBankAccountChangeInputSchema,
  receivingBankAccountChangeResultSchema,
  receivingBankAccountViewSchema,
} from "./index";

const token = `fr1.payload.${"a".repeat(43)}`;
const bankAccount = {
  bank: "336",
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
      holderName: "Fixture Holder",
      changeBlock: null,
      account: {
        bankCode: "260",
        branch: "0001",
        maskedNumber: "•••• 90-1",
        type: "savings",
        holderName: "FIXTURE HOLDER",
      },
      recipient: {
        name: "FIXTURE HOLDER",
        maskedDocument: "***.456.789-**",
        email: "holder@example.test",
        maskedPhone: "(21) *****-7568",
        city: "Rio de Janeiro",
        state: "RJ",
      },
    };
    expect(receivingBankAccountViewSchema.safeParse(view).success).toBe(true);
    for (const leak of [
      { maskedAccount: "Conta 123456789" },
      { account: { ...view.account, maskedNumber: "1234567890-1" } },
      { recipient: { ...view.recipient, maskedDocument: "123.456.789-09" } },
      { recipient: { ...view.recipient, maskedPhone: "(21) 99464-7568" } },
    ])
      expect(
        receivingBankAccountViewSchema.safeParse({ ...view, ...leak }).success,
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

describe("bank rules in the request contracts", () => {
  const nubank = {
    bank: "260",
    branchNumber: "0001",
    accountNumber: "5216125",
    accountCheckDigit: "1",
    type: "checking",
  };
  it("refuses a wrong Banco do Brasil digit on the account field", () => {
    const parsed = receivingBankAccountChangeInputSchema.safeParse({
      bankAccount: {
        bank: "001",
        branchNumber: "1584",
        branchCheckDigit: "9",
        accountNumber: "00210169",
        accountCheckDigit: "7",
        type: "checking",
      },
      reauthenticationToken: token,
      confirmSameHolderDocument: true,
    });
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues).toEqual([
      expect.objectContaining({
        path: ["bankAccount", "accountCheckDigit"],
        message: "ACCOUNT_CHECK_DIGIT",
      }),
    ]);
  });

  it("refuses an Itaú account longer than 5 digits, even with a leading 0", () => {
    const parsed = receivingBankAccountChangeInputSchema.safeParse({
      bankAccount: {
        bank: "341",
        branchNumber: "2545",
        accountNumber: "002366",
        accountCheckDigit: "1",
        type: "checking",
      },
      reauthenticationToken: token,
      confirmSameHolderDocument: true,
    });
    expect(parsed.error?.issues).toEqual([
      expect.objectContaining({
        path: ["bankAccount", "accountNumber"],
        message: "ACCOUNT_FORMAT",
      }),
    ]);
  });

  it("lets a Nubank digit through only once the holder confirmed it", () => {
    const base = {
      bankAccount: nubank,
      reauthenticationToken: token,
      confirmSameHolderDocument: true,
    };
    const unconfirmed = receivingBankAccountChangeInputSchema.safeParse(base);
    expect(unconfirmed.error?.issues).toEqual([
      expect.objectContaining({
        path: ["bankAccount", "accountCheckDigit"],
        message: "ACCOUNT_CHECK_DIGIT_UNCONFIRMED",
      }),
    ]);
    expect(
      receivingBankAccountChangeInputSchema.safeParse({
        ...base,
        confirmBankCheckDigit: true,
      }).success,
    ).toBe(true);
  });
});
