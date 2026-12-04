import { isValidBankAccount } from "@brazilian-utils/brazilian-utils";
import { describe, expect, it } from "vitest";
import {
  type BankAccountRuleInput,
  bankAccountFormat,
  checkBankAccount,
} from "./bankAccountRules";

function issues(input: BankAccountRuleInput) {
  return checkBankAccount(input).map(({ level, field, code }) => ({
    level,
    field,
    code,
  }));
}
const ok = (input: BankAccountRuleInput) => expect(issues(input)).toEqual([]);
const dvError = (input: BankAccountRuleInput) =>
  expect(issues(input)).toEqual([
    {
      level: "error",
      field: "accountCheckDigit",
      code: "ACCOUNT_CHECK_DIGIT",
    },
  ]);
/** Another digit than `digit`, so the vector becomes invalid. */
const other = (digit: string) =>
  digit === "X" || digit === "P" ? "5" : String((Number(digit) + 1) % 10);

describe("bank account rules: published examples", () => {
  // Examples from the sources the rules come from: Icatu Seguros compendium
  // (via brazilian-utils), Santander debit layout v08 (its example reads
  // 038237 for the 01038237 account), Caixa CNAB 400/240 layouts.
  it.each<[string, BankAccountRuleInput]>([
    [
      "Banco do Brasil",
      {
        bank: "001",
        branchNumber: "1584",
        branchCheckDigit: "9",
        accountNumber: "00210169",
        accountCheckDigit: "6",
      },
    ],
    [
      "Banrisul",
      {
        bank: "041",
        branchNumber: "2664",
        accountNumber: "358507670",
        accountCheckDigit: "6",
      },
    ],
    [
      "Santander (debit layout example)",
      {
        bank: "033",
        branchNumber: "2001",
        accountNumber: "01038237",
        accountCheckDigit: "7",
      },
    ],
    [
      "Itaú (compendium example)",
      {
        bank: "341",
        branchNumber: "2545",
        accountNumber: "02366",
        accountCheckDigit: "1",
      },
    ],
    [
      "Nubank",
      {
        bank: "260",
        branchNumber: "0001",
        accountNumber: "5216125",
        accountCheckDigit: "0",
      },
    ],
  ])("accepts %s", (_label, input) => ok(input));

  it("only warns on a Caixa 12-digit (NSGD) account, accepting its layout example", () => {
    ok({
      bank: "104",
      branchNumber: "0161",
      accountNumber: "000000109990",
      accountCheckDigit: "6",
    });
    expect(
      issues({
        bank: "104",
        branchNumber: "0161",
        accountNumber: "000000109990",
        accountCheckDigit: "7",
      }),
    ).toEqual([
      {
        level: "warning",
        field: "accountCheckDigit",
        code: "ACCOUNT_CHECK_DIGIT_UNVERIFIED",
      },
    ]);
  });
});

describe("bank account rules: agency check digits", () => {
  it("computes the Banco do Brasil agency digit (mod 11, 5-4-3-2, 10 → X)", () => {
    const account = { accountNumber: "00210169", accountCheckDigit: "6" };
    ok({
      bank: "001",
      branchNumber: "0001",
      branchCheckDigit: "9",
      ...account,
    });
    expect(
      issues({
        bank: "001",
        branchNumber: "0001",
        branchCheckDigit: "8",
        ...account,
      }),
    ).toEqual([
      { level: "error", field: "branchCheckDigit", code: "BRANCH_CHECK_DIGIT" },
    ]);
    // 0005: 5*2 = 10, 11 - 10 = 1; 0011: 1*3 + 1*2 = 5, 11 - 5 = 6.
    ok({
      bank: "001",
      branchNumber: "0005",
      branchCheckDigit: "1",
      ...account,
    });
    ok({
      bank: "001",
      branchNumber: "0011",
      branchCheckDigit: "6",
      ...account,
    });
    // 0038: 3*3 + 8*2 = 25, r = 3, 11 - 3 = 8.
    ok({
      bank: "001",
      branchNumber: "0038",
      branchCheckDigit: "8",
      ...account,
    });
    // 0009: 9*2 = 18, r = 7, 11 - 7 = 4.
    ok({
      bank: "001",
      branchNumber: "0009",
      branchCheckDigit: "4",
      ...account,
    });
  });

  it("asks for the agency digit at Banco do Brasil and Bradesco", () => {
    expect(
      issues({
        bank: "001",
        branchNumber: "1584",
        accountNumber: "00210169",
        accountCheckDigit: "6",
      }),
    ).toEqual([
      {
        level: "error",
        field: "branchCheckDigit",
        code: "BRANCH_CHECK_DIGIT_REQUIRED",
      },
    ]);
  });

  it("computes the Bradesco agency digit (mod 11, 5-4-3-2, 10 → P, accepting 0)", () => {
    const account = { accountNumber: "0238069", accountCheckDigit: "2" };
    // 1425: 5 + 16 + 6 + 10 = 37, r = 4, 11 - 4 = 7.
    ok({
      bank: "237",
      branchNumber: "1425",
      branchCheckDigit: "7",
      ...account,
    });
    // 0003: 3*2 = 6, r = 6, 11 - 6 = 5.
    ok({
      bank: "237",
      branchNumber: "0003",
      branchCheckDigit: "5",
      ...account,
    });
    // 0100: 1*4 = 4, r = 4, 11 - 4 = 7.
    ok({
      bank: "237",
      branchNumber: "0100",
      branchCheckDigit: "7",
      ...account,
    });
    // 0006: 6*2 = 12, r = 1, 11 - 1 = 10 → P, typed as 0.
    ok({
      bank: "237",
      branchNumber: "0006",
      branchCheckDigit: "0",
      ...account,
    });
    expect(
      issues({
        bank: "237",
        branchNumber: "1425",
        branchCheckDigit: "6",
        ...account,
      }),
    ).toEqual([
      { level: "error", field: "branchCheckDigit", code: "BRANCH_CHECK_DIGIT" },
    ]);
  });
});

describe("bank account rules: X and P typed as 0", () => {
  it("accepts X or 0 when the Banco do Brasil account digit is X", () => {
    // 00000006: 6*2 = 12, r = 1, 11 - 1 = 10 → X.
    const base = { bank: "001", branchNumber: "0001", branchCheckDigit: "9" };
    ok({ ...base, accountNumber: "00000006", accountCheckDigit: "X" });
    ok({ ...base, accountNumber: "00000006", accountCheckDigit: "x" });
    ok({ ...base, accountNumber: "00000006", accountCheckDigit: "0" });
    dvError({ ...base, accountNumber: "00000006", accountCheckDigit: "1" });
  });

  it("accepts 0 when the Bradesco account digit is P", () => {
    // 0000006: 6*2 = 12, r = 1 → P.
    const base = { bank: "237", branchNumber: "1425", branchCheckDigit: "7" };
    ok({ ...base, accountNumber: "0000006", accountCheckDigit: "0" });
    // 0000011: 1*3 + 1*2 = 5, r = 5 → 6; 0000000 → r = 0 → 0.
    ok({ ...base, accountNumber: "0000011", accountCheckDigit: "6" });
    dvError({ ...base, accountNumber: "0000011", accountCheckDigit: "0" });
  });
});

describe("bank account rules: generated invalid digits", () => {
  it.each<BankAccountRuleInput>([
    {
      bank: "001",
      branchNumber: "1584",
      branchCheckDigit: "9",
      accountNumber: "00210169",
      accountCheckDigit: "6",
    },
    {
      bank: "033",
      branchNumber: "2001",
      accountNumber: "01038237",
      accountCheckDigit: "7",
    },
    {
      bank: "041",
      branchNumber: "2664",
      accountNumber: "358507670",
      accountCheckDigit: "6",
    },
    {
      bank: "237",
      branchNumber: "1425",
      branchCheckDigit: "7",
      accountNumber: "0238069",
      accountCheckDigit: "2",
    },
    {
      bank: "341",
      branchNumber: "2545",
      accountNumber: "02366",
      accountCheckDigit: "1",
    },
    {
      bank: "104",
      branchNumber: "0161",
      accountNumber: "00100000448",
      // Cross-checked with brazilian-utils (compendium rule).
      accountCheckDigit: "5",
    },
  ])("blocks a wrong account digit at $bank", (valid) => {
    ok(valid);
    dvError({ ...valid, accountCheckDigit: other(valid.accountCheckDigit) });
  });

  it("asks only for a confirmation on a Nubank digit that does not match", () => {
    expect(
      issues({
        bank: "260",
        branchNumber: "0001",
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

describe("bank account rules: formats", () => {
  it("pads short accounts the banks pad, and refuses longer ones", () => {
    ok({
      bank: "341",
      branchNumber: "2545",
      accountNumber: "2366",
      accountCheckDigit: "1",
    });
    expect(
      issues({
        bank: "341",
        branchNumber: "2545",
        accountNumber: "123456",
        accountCheckDigit: "1",
      }),
    ).toEqual([
      { level: "error", field: "accountNumber", code: "ACCOUNT_FORMAT" },
    ]);
    ok({
      bank: "001",
      branchNumber: "1584",
      branchCheckDigit: "9",
      accountNumber: "210169",
      accountCheckDigit: "6",
    });
  });

  it.each([
    // An extra leading 0 used to pass: zeros were stripped before padding,
    // and the account was then sent to Pagar.me as typed.
    {
      bank: "341",
      branchNumber: "2545",
      accountNumber: "002366",
      accountCheckDigit: "1",
    },
    {
      bank: "001",
      branchNumber: "1584",
      branchCheckDigit: "9",
      accountNumber: "000210169",
      accountCheckDigit: "6",
    },
    {
      bank: "237",
      branchNumber: "1425",
      branchCheckDigit: "7",
      accountNumber: "00238069",
      accountCheckDigit: "2",
    },
    {
      bank: "033",
      branchNumber: "2001",
      accountNumber: "001038237",
      accountCheckDigit: "7",
    },
    {
      bank: "041",
      branchNumber: "2664",
      accountNumber: "0358507670",
      accountCheckDigit: "6",
    },
  ])(
    "blocks a $bank account with more digits than the bank uses, even leading zeros",
    (input) => {
      expect(issues(input)).toEqual([
        { level: "error", field: "accountNumber", code: "ACCOUNT_FORMAT" },
      ]);
    },
  );

  it("never blocks a Nubank account on its length: no source publishes one", () => {
    for (const accountNumber of ["5216125", "52161250", "052161250"])
      expect(
        checkBankAccount({
          bank: "260",
          branchNumber: "0001",
          accountNumber,
          accountCheckDigit: "0",
        }).every((issue) => issue.level !== "error"),
      ).toBe(true);
  });

  it("requires a 4-digit agency where the digit depends on it", () => {
    expect(
      issues({
        bank: "341",
        branchNumber: "545",
        accountNumber: "02366",
        accountCheckDigit: "1",
      }),
    ).toEqual([
      { level: "error", field: "branchNumber", code: "BRANCH_FORMAT" },
    ]);
  });

  it("requires agency 0001 at Nubank", () => {
    expect(
      issues({
        bank: "260",
        branchNumber: "0002",
        accountNumber: "5216125",
        accountCheckDigit: "0",
      }),
    ).toEqual([
      { level: "error", field: "branchNumber", code: "BRANCH_FORMAT" },
    ]);
  });

  it("asks Caixa for the operation before an 8-digit account", () => {
    expect(
      issues({
        bank: "104",
        branchNumber: "0161",
        accountNumber: "00000448",
        accountCheckDigit: "6",
      }),
    ).toEqual([
      { level: "error", field: "accountNumber", code: "ACCOUNT_FORMAT" },
    ]);
    // Savings 1288 + 9 digits: no published rule, format only.
    ok({
      bank: "104",
      branchNumber: "0161",
      accountNumber: "1288000012345",
      accountCheckDigit: "3",
    });
  });

  it.each(["077", "208", "290", "323", "336", "748", "756", "999"])(
    "only checks the shape of %s accounts",
    (bank) => {
      ok({
        bank,
        branchNumber: "1",
        branchCheckDigit: "2",
        accountNumber: "1234567890123",
        accountCheckDigit: "X",
      });
      expect(bankAccountFormat(bank).accountCheckDigit).toBe("any");
    },
  );

  it("describes each bank's format for the hints", () => {
    expect(bankAccountFormat("001")).toEqual({
      branchDigits: 4,
      branchCheckDigit: "required",
      accountDigits: 8,
      accountCheckDigit: "digit-or-x",
    });
    expect(bankAccountFormat("237")).toMatchObject({
      accountDigits: 7,
      accountCheckDigit: "digit-or-p",
    });
    expect(bankAccountFormat("341")).toMatchObject({
      branchCheckDigit: "none",
      accountDigits: 5,
    });
    expect(bankAccountFormat("104")).toMatchObject({ accountDigits: 11 });
  });
});

describe("bank account rules agree with brazilian-utils on the account digit", () => {
  const cases: [string, string, number][] = [
    ["001", "1584", 8],
    ["033", "2001", 8],
    ["041", "2664", 9],
    ["237", "1425", 7],
    ["341", "2545", 5],
    ["104", "0161", 11],
    ["260", "0001", 7],
  ];
  it.each(cases)("bank %s", (bank, branchNumber, length) => {
    let seed = 7;
    for (let sample = 0; sample < 60; sample++) {
      let accountNumber = "";
      for (let index = 0; index < length; index++) {
        seed = (seed * 1103515245 + 12345) % 2147483648;
        accountNumber += String(seed % 10);
      }
      for (const digit of ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"]) {
        const ours = checkBankAccount({
          bank,
          branchNumber,
          ...(bank === "001"
            ? { branchCheckDigit: "9" }
            : bank === "237"
              ? { branchCheckDigit: "7" }
              : {}),
          accountNumber,
          accountCheckDigit: digit,
        }).some((issue) => issue.field === "accountCheckDigit");
        const theirs = !isValidBankAccount({
          bankCode: bank,
          agency: branchNumber,
          account: accountNumber,
          digit,
        });
        // brazilian-utils refuses "0" for an X/P digit; ours accepts it.
        const xOrP =
          theirs &&
          !ours &&
          digit === "0" &&
          ["001", "237"].includes(bank) &&
          (isValidBankAccount({
            bankCode: bank,
            agency: branchNumber,
            account: accountNumber,
            digit: "X",
          }) ||
            isValidBankAccount({
              bankCode: bank,
              agency: branchNumber,
              account: accountNumber,
              digit: "P",
            }));
        if (!xOrP)
          expect([bank, accountNumber, digit, ours]).toEqual([
            bank,
            accountNumber,
            digit,
            theirs,
          ]);
      }
    }
  });
});
