import { receivingSetupAccountSchema } from "@entrelacos/contracts";
import { describe, expect, it } from "vitest";
import {
  accountFieldErrors,
  incomeToCents,
  normalizeSetupAccount,
  parseBranch,
  parseIncome,
  unconfirmedBankCheckDigit,
} from "./receivingSetupForm";

describe("receiving setup form", () => {
  const masked = {
    name: "  Ana Souza ",
    email: "ana@example.test",
    cpf: "123.456.789-09",
    mobilePhone: "(11) 98765-4321",
    birthDate: "1990-05-20",
    monthlyIncome: "R$ 3.500,50",
    professionalOccupation: " Designer ",
    street: "Avenida Paulista",
    streetNumber: "1000",
    complement: "",
    neighborhood: "Bela Vista",
    city: "São Paulo",
    state: "sp",
    zipCode: "01310-100",
    referencePoint: "Perto do metrô",
    bank: "341",
    branch: "1234",
    accountNumber: "12.345",
    accountCheckDigit: "1",
    accountType: "checking",
    holderName: " Ana  Souza ",
  };

  it("builds the Pagar.me recipient from masked form values", () => {
    const account = normalizeSetupAccount(masked);
    expect(account).toEqual({
      name: "Ana Souza",
      email: "ana@example.test",
      cpf: "12345678909",
      mobilePhone: "11987654321",
      birthDate: "1990-05-20",
      monthlyIncomeCents: 350050,
      professionalOccupation: "Designer",
      address: {
        street: "Avenida Paulista",
        streetNumber: "1000",
        neighborhood: "Bela Vista",
        city: "São Paulo",
        state: "SP",
        zipCode: "01310100",
        referencePoint: "Perto do metrô",
      },
      bankAccount: {
        bank: "341",
        branchNumber: "1234",
        accountNumber: "12345",
        accountCheckDigit: "1",
        holderName: "Ana  Souza",
        type: "checking",
      },
    });
    expect(
      receivingSetupAccountSchema.parse(account).bankAccount.holderName,
    ).toBe("ANA SOUZA");
  });

  it("keeps optional complement and branch check digit when given", () => {
    const account = normalizeSetupAccount({
      ...masked,
      complement: " Apto 12 ",
      branch: "1234-7",
      accountType: "savings",
    });
    expect(account.address.complement).toBe("Apto 12");
    expect(account.bankAccount.branchCheckDigit).toBe("7");
    expect(account.bankAccount.type).toBe("savings");
    expect(receivingSetupAccountSchema.safeParse(account).success).toBe(true);
  });

  it.each([
    ["empty", ""],
    ["blank", "   "],
  ])("omits a %s reference point so the contract accepts it", (_l, value) => {
    const account = normalizeSetupAccount({ ...masked, referencePoint: value });
    expect(account.address).not.toHaveProperty("referencePoint");
    expect(receivingSetupAccountSchema.safeParse(account).success).toBe(true);
  });

  it("reads the bank from the list or from the other-bank code", () => {
    const bank = (values: Record<string, string>) =>
      normalizeSetupAccount({ ...masked, ...values }).bankAccount.bank;
    expect(bank({ bank: "260" })).toBe("260");
    expect(bank({ bank: "other", bankCode: "0260" })).toBe("260");
    expect(bank({ bank: "other", bankCode: " 260 " })).toBe("260");
    expect(bank({ bank: "other", bankCode: "" })).toBe("");
    for (const values of [
      { bank: "other", bankCode: "34" },
      { bank: "other" },
      { bank: "" },
    ])
      expect(
        receivingSetupAccountSchema.safeParse(
          normalizeSetupAccount({ ...masked, ...values }),
        ).success,
      ).toBe(false);
  });

  it("splits the branch check digit only at a hyphen", () => {
    expect(parseBranch("1234-5")).toEqual({
      branchNumber: "1234",
      branchCheckDigit: "5",
    });
    expect(parseBranch("0001")).toEqual({ branchNumber: "0001" });
    expect(parseBranch(" 0001 ")).toEqual({ branchNumber: "0001" });
    expect(parseBranch("12345")).toBeNull();
    expect(parseBranch("12-34-5")).toBeNull();
    expect(parseBranch("1234-")).toBeNull();
    expect(parseBranch("abc")).toBeNull();
    expect(parseBranch("")).toBeNull();
  });

  it("rejects invalid branch and account input through the contract", () => {
    for (const values of [
      { branch: "12-34-5" },
      { branch: "" },
      { accountNumber: "" },
      { accountCheckDigit: "" },
      { accountNumber: "12a45" },
      { accountCheckDigit: "12" },
    ])
      expect(
        receivingSetupAccountSchema.safeParse(
          normalizeSetupAccount({ ...masked, ...values }),
        ).success,
      ).toBe(false);
  });

  it("converts income in reais to integer cents without float drift", () => {
    expect(incomeToCents("R$ 1.234,56")).toBe(123456);
    expect(incomeToCents("0,29")).toBe(29);
    expect(incomeToCents("2500.75")).toBe(250075);
    expect(incomeToCents("0")).toBe(0);
    expect(incomeToCents("abc")).toBeNaN();
  });

  it("keeps invalid input invalid instead of guessing", () => {
    expect(parseIncome("")).toBeNaN();
    expect(parseIncome("abc")).toBeNaN();
    expect(parseIncome("1,234")).toBeNaN();
    expect(parseIncome("1.000")).toBe(1000);
    expect(parseIncome("0")).toBe(0);
    expect(parseIncome("2500.75")).toBe(2500.75);
    for (const values of [
      { cpf: null, monthlyIncome: "x" },
      { ...masked, monthlyIncome: "x" },
      { ...masked, accountType: "salary" },
      { ...masked, state: "São Paulo" },
    ])
      expect(
        receivingSetupAccountSchema.safeParse(normalizeSetupAccount(values))
          .success,
      ).toBe(false);
  });

  it("accepts a 29-character holder name", () => {
    expect(
      receivingSetupAccountSchema.safeParse(
        normalizeSetupAccount({
          ...masked,
          holderName: "MARIA APARECIDA DOS SANTOS LI",
        }),
      ).success,
    ).toBe(true);
  });

  it("names each invalid field in pt-BR before sending", () => {
    const parsed = receivingSetupAccountSchema.safeParse(
      normalizeSetupAccount({
        ...masked,
        holderName: "MARIA APARECIDA DOS SANTOS LIM",
        zipCode: "0131",
        branch: "12345",
      }),
    );
    expect(parsed.success).toBe(false);
    expect(accountFieldErrors(parsed.error?.issues ?? [], "341")).toEqual({
      holderName:
        "Nome do titular da conta: use de 2 a 29 caracteres, só letras, espaços, apóstrofo ou hífen, como aparece no banco.",
      zipCode: "CEP: informe os 8 números do CEP.",
      // Itaú's rule says more than the generic hint.
      branch: "Agência: use os 4 números da agência.",
    });
  });

  it("reads the account and its digit from separate inputs, keeping an X digit", () => {
    expect(
      normalizeSetupAccount({
        ...masked,
        bank: "001",
        branch: "1584-9",
        accountNumber: " 0021.0169 ",
        accountCheckDigit: "x",
      }).bankAccount,
    ).toMatchObject({ accountNumber: "00210169", accountCheckDigit: "X" });
  });

  it("blocks an account with more digits than the bank uses, even a leading 0", () => {
    const checked = receivingSetupAccountSchema.safeParse(
      normalizeSetupAccount({
        ...masked,
        bank: "341",
        branch: "2545",
        accountNumber: "002366",
        accountCheckDigit: "1",
      }),
    );
    expect(checked.success).toBe(false);
    expect(accountFieldErrors(checked.error?.issues ?? [], "341")).toEqual({
      accountNumber: "Conta: use até 5 números, sem o dígito.",
    });
  });

  it("keeps every typed account digit, adding none, from separate inputs", () => {
    // Incident 2026-12-03: the form only drops masks; it never pads.
    for (const [typed, digits] of [
      ["12345678", "12345678"],
      ["1234.5678", "12345678"],
      [" 1234-5678 ", "12345678"],
      ["012345678", "012345678"],
      ["1234567", "1234567"],
    ])
      expect(
        normalizeSetupAccount({
          ...masked,
          bank: "260",
          branch: "0001",
          accountNumber: typed,
          accountCheckDigit: "1",
        }).bankAccount,
      ).toMatchObject({ accountNumber: digits, accountCheckDigit: "1" });
  });

  it("names the bank rule that refused an input, for the bank typed", () => {
    const checked = receivingSetupAccountSchema.safeParse(
      normalizeSetupAccount({ ...masked, accountCheckDigit: "7" }),
    );
    expect(checked.success).toBe(false);
    expect(accountFieldErrors(checked.error?.issues ?? [], "341")).toEqual({
      accountCheckDigit:
        "O dígito da conta não confere com a agência e a conta. No Itaú o dígito depende da agência: confira as duas no app do banco.",
    });
  });
});

describe("unconfirmedBankCheckDigit", () => {
  const nubank = {
    bank: "260",
    branchNumber: "0001",
    accountNumber: "5216125",
    accountCheckDigit: "1",
  };
  it("asks for the holder's check when the Nubank digit does not match", () => {
    expect(unconfirmedBankCheckDigit(nubank, false)).toEqual({
      accountCheckDigit:
        "Marque “Conferi no app do banco” depois de conferir o dígito.",
    });
  });
  it("accepts the digit once the holder checked it in the bank app", () => {
    expect(unconfirmedBankCheckDigit(nubank, true)).toEqual({});
  });
  it("asks nothing for a digit that matches", () => {
    expect(
      unconfirmedBankCheckDigit({ ...nubank, accountCheckDigit: "0" }, false),
    ).toEqual({});
  });
});
