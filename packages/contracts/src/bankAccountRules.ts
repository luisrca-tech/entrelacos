/**
 * Per-bank agency and account check digit rules for the payout account.
 *
 * No Banco Central or FEBRABAN rule defines these digits: the FEBRABAN CNAB
 * 240 v11 layout (notes G009, G011, G012) leaves each one to the bank. The
 * rules below come from the Icatu Seguros compendium ("Regras de Validação de
 * dígito verificador de agência e conta corrente") and, where the bank
 * publishes it, from its own layout: Santander's debit layout v08 (account
 * digit), Caixa's CNAB 400/240 layouts (12-digit account) and Banco do
 * Brasil's boleto specification (agency digit). Nubank publishes nothing; its
 * Verhoeff digit was derived by open source validators from real accounts, so
 * a mismatch only asks the holder to confirm.
 *
 * Levels: `error` blocks; `confirm` blocks until the holder confirms the
 * digit in the bank app; `warning` is shown and never blocks.
 * A digit the bank writes as a letter (X at Banco do Brasil, P at Bradesco) is
 * also accepted as 0, as the Banco Central DICT API asks.
 */

export interface BankAccountRuleInput {
  readonly bank: string;
  readonly branchNumber: string;
  readonly branchCheckDigit?: string;
  readonly accountNumber: string;
  readonly accountCheckDigit: string;
}

export type BankAccountRuleField =
  | "branchNumber"
  | "branchCheckDigit"
  | "accountNumber"
  | "accountCheckDigit";

export type BankAccountRuleCode =
  | "BRANCH_FORMAT"
  | "BRANCH_CHECK_DIGIT_REQUIRED"
  | "BRANCH_CHECK_DIGIT"
  | "ACCOUNT_FORMAT"
  | "ACCOUNT_CHECK_DIGIT"
  | "ACCOUNT_CHECK_DIGIT_UNCONFIRMED"
  | "ACCOUNT_CHECK_DIGIT_UNVERIFIED";

export interface BankAccountIssue {
  readonly level: "error" | "confirm" | "warning";
  readonly field: BankAccountRuleField;
  readonly code: BankAccountRuleCode;
}

/** What each bank expects, for the hints under the inputs. */
export interface BankAccountFormat {
  /** Exact agency digits, or null when any 1 to 4 digits are accepted. */
  readonly branchDigits: number | null;
  readonly branchCheckDigit: "required" | "none" | "optional";
  /**
   * Most account digits before the check digit, or null when no source gives
   * one. Shorter is padded for the digit math; longer is an `error`, except
   * Caixa, whose 12- and 13-digit forms are checked by their own shapes.
   */
  readonly accountDigits: number | null;
  readonly accountCheckDigit: "digit" | "digit-or-x" | "digit-or-p" | "any";
}

type Rule = BankAccountFormat & {
  /** The expected account digit, or null when the account cannot carry one. */
  account?(branch: string, account: string): RuleResult;
  branch?(branch: string): string;
};
type RuleResult =
  | {
      readonly expected: string;
      readonly level: "error" | "confirm" | "warning";
    }
  | { readonly format: true }
  | null;

const digitsOnly = (value: string) => /^\d+$/.test(value);

function weighted(value: string, weights: readonly number[]): number {
  let sum = 0;
  for (let index = 0; index < value.length; index++)
    sum += Number(value[index]) * weights[index];
  return sum;
}
/** Weights 2, 3, … up to `max`, cycling, applied from the rightmost digit. */
function fromRight(value: string, max: number): number {
  let sum = 0;
  let weight = 2;
  for (let index = value.length - 1; index >= 0; index--) {
    sum += Number(value[index]) * weight;
    weight = weight === max ? 2 : weight + 1;
  }
  return sum;
}
/**
 * Pads to `length` for the digit math only, or null when longer. The account
 * is sent to Pagar.me as typed, so a leading 0 beyond the bank's length is
 * refused too: it would reach the bank as another account.
 */
function pad(value: string, length: number): string | null {
  return value.length > length ? null : value.padStart(length, "0");
}

// Mod 11 of the 4-digit agency with weights 5-4-3-2 (BB, Bradesco).
function agencyMod11(branch: string, ten: "X" | "P"): string {
  const remainder = weighted(branch, [5, 4, 3, 2]) % 11;
  const digit = 11 - remainder;
  return digit === 10 ? ten : digit === 11 ? "0" : String(digit);
}

const verhoeffMultiplication = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
  [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
  [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
  [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];
const verhoeffPermutation = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
  [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
  [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];
const verhoeffInverse = [0, 4, 3, 2, 1, 5, 6, 7, 8, 9];
function verhoeff(value: string): string {
  const number = value.replace(/^0+(?=\d)/, "");
  let check = 0;
  for (let index = number.length - 1, step = 1; index >= 0; index--, step++)
    check =
      verhoeffMultiplication[check][
        verhoeffPermutation[step % 8][Number(number[index])]
      ];
  return String(verhoeffInverse[check]);
}

const generic: Rule = {
  branchDigits: null,
  branchCheckDigit: "optional",
  accountDigits: null,
  accountCheckDigit: "any",
};

const rules: Record<string, Rule> = {
  // Banco do Brasil: account up to 8 digits, mod 11 weights 9..2 aligned
  // right; 10 → X, 11 → 0.
  "001": {
    branchDigits: 4,
    branchCheckDigit: "required",
    accountDigits: 8,
    accountCheckDigit: "digit-or-x",
    branch: (branch) => agencyMod11(branch, "X"),
    account(_branch, account) {
      const padded = pad(account, 8);
      if (!padded) return null;
      const digit = 11 - (weighted(padded, [9, 8, 7, 6, 5, 4, 3, 2]) % 11);
      return {
        expected: digit === 10 ? "X" : digit === 11 ? "0" : String(digit),
        level: "error",
      };
    },
  },
  // Santander: over agency + "00" + account(8), weights 9,7,3,1,0,0,9,7,1,3,
  // 1,9,7,3, summing only the units of each product.
  "033": {
    branchDigits: 4,
    branchCheckDigit: "none",
    accountDigits: 8,
    accountCheckDigit: "digit",
    account(branch, account) {
      const padded = pad(account, 8);
      if (!padded) return null;
      const base = `${branch}00${padded}`;
      const weights = [9, 7, 3, 1, 0, 0, 9, 7, 1, 3, 1, 9, 7, 3];
      let sum = 0;
      for (let index = 0; index < base.length; index++)
        sum += (Number(base[index]) * weights[index]) % 10;
      return { expected: String((10 - (sum % 10)) % 10), level: "error" };
    },
  },
  // Banrisul: account(9), weights 3,2,4,7,6,5,4,3,2; r 0 → 0, r 1 → 6.
  "041": {
    branchDigits: 4,
    branchCheckDigit: "optional",
    accountDigits: 9,
    accountCheckDigit: "digit",
    account(_branch, account) {
      const padded = pad(account, 9);
      if (!padded) return null;
      const remainder = weighted(padded, [3, 2, 4, 7, 6, 5, 4, 3, 2]) % 11;
      return {
        expected:
          remainder === 0
            ? "0"
            : remainder === 1
              ? "6"
              : String(11 - remainder),
        level: "error",
      };
    },
  },
  // Caixa: operação(3) + account(8), digit over agency + operação + account
  // (15 digits), weights 8..2,9..2, (sum * 10) % 11, 10 → 0. The 12-digit
  // account of the Caixa layouts (mod 11 from the right, weights 2..9, above
  // 9 → 0) and the 1288 savings form are not confirmed at the source here, so
  // they never block.
  "104": {
    branchDigits: 4,
    branchCheckDigit: "optional",
    accountDigits: 11,
    accountCheckDigit: "digit",
    account(branch, account) {
      if (account.length === 11) {
        const base = `${branch}${account}`;
        const weights = [8, 7, 6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
        const digit = ((weighted(base, weights) * 10) % 11) % 10;
        return { expected: String(digit), level: "error" };
      }
      if (account.length === 12) {
        const digit = 11 - (fromRight(account, 9) % 11);
        return {
          expected: String(digit > 9 ? 0 : digit),
          level: "warning",
        };
      }
      if (account.length === 13 && account.startsWith("1288"))
        return { format: true };
      return null;
    },
  },
  // Bradesco: account(7), weights 2,7,6,5,4,3,2; r 0 → 0, r 1 → P.
  "237": {
    branchDigits: 4,
    branchCheckDigit: "required",
    accountDigits: 7,
    accountCheckDigit: "digit-or-p",
    branch: (branch) => agencyMod11(branch, "P"),
    account(_branch, account) {
      const padded = pad(account, 7);
      if (!padded) return null;
      const remainder = weighted(padded, [2, 7, 6, 5, 4, 3, 2]) % 11;
      return {
        expected:
          remainder === 0
            ? "0"
            : remainder === 1
              ? "P"
              : String(11 - remainder),
        level: "error",
      };
    },
  },
  // Nubank: agency 0001, Verhoeff over the account (not published). No
  // reliable source gives the account length: consumer guides say 7 digits,
  // yet 8-digit accounts exist, so the length never blocks here; the holder
  // checks it in full before the first withdrawal to the account.
  "260": {
    branchDigits: 4,
    branchCheckDigit: "none",
    accountDigits: null,
    accountCheckDigit: "digit",
    account: (_branch, account) => ({
      expected: verhoeff(account),
      level: "confirm",
    }),
  },
  // Itaú: mod 10 over agency(4) + account(5), weights 2,1,2,1… from the
  // left, a product above 9 adds its digits.
  "341": {
    branchDigits: 4,
    branchCheckDigit: "none",
    accountDigits: 5,
    accountCheckDigit: "digit",
    account(branch, account) {
      const padded = pad(account, 5);
      if (!padded) return null;
      const base = `${branch}${padded}`;
      let sum = 0;
      for (let index = 0; index < base.length; index++) {
        const product = Number(base[index]) * (index % 2 === 0 ? 2 : 1);
        sum += product > 9 ? product - 9 : product;
      }
      return { expected: String((10 - (sum % 10)) % 10), level: "error" };
    },
  },
};

export function bankAccountFormat(bank: string): BankAccountFormat {
  const { branchDigits, branchCheckDigit, accountDigits, accountCheckDigit } =
    rules[bank] ?? generic;
  return { branchDigits, branchCheckDigit, accountDigits, accountCheckDigit };
}

/** Whether `typed` is `expected`, also taking 0 for a letter digit. */
function sameDigit(typed: string, expected: string): boolean {
  const value = typed.toUpperCase();
  return (
    value === expected ||
    ((expected === "X" || expected === "P") && value === "0")
  );
}

/**
 * The problems of a bank account under its bank's rule. Shape checks shared
 * by every bank (lengths, characters) stay in the contract schema; a value
 * that fails them is not judged here.
 */
export function checkBankAccount(
  input: BankAccountRuleInput,
): BankAccountIssue[] {
  const rule = rules[input.bank];
  if (!rule) return [];
  const issues: BankAccountIssue[] = [];
  const branch = input.branchNumber;
  if (
    !digitsOnly(branch) ||
    (rule.branchDigits !== null && branch.length !== rule.branchDigits) ||
    (input.bank === "260" && branch !== "0001")
  )
    issues.push({
      level: "error",
      field: "branchNumber",
      code: "BRANCH_FORMAT",
    });
  else if (rule.branch) {
    if (!input.branchCheckDigit)
      issues.push({
        level: "error",
        field: "branchCheckDigit",
        code: "BRANCH_CHECK_DIGIT_REQUIRED",
      });
    else if (!sameDigit(input.branchCheckDigit, rule.branch(branch)))
      issues.push({
        level: "error",
        field: "branchCheckDigit",
        code: "BRANCH_CHECK_DIGIT",
      });
  }
  if (!digitsOnly(input.accountNumber) || !rule.account) return issues;
  if (issues.some((issue) => issue.field === "branchNumber")) return issues;
  const result = rule.account(branch, input.accountNumber);
  if (result === null) {
    issues.push({
      level: "error",
      field: "accountNumber",
      code: "ACCOUNT_FORMAT",
    });
    return issues;
  }
  if ("format" in result || sameDigit(input.accountCheckDigit, result.expected))
    return issues;
  issues.push({
    level: result.level,
    field: "accountCheckDigit",
    code:
      result.level === "error"
        ? "ACCOUNT_CHECK_DIGIT"
        : result.level === "confirm"
          ? "ACCOUNT_CHECK_DIGIT_UNCONFIRMED"
          : "ACCOUNT_CHECK_DIGIT_UNVERIFIED",
  });
  return issues;
}
