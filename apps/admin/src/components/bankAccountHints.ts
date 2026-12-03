import {
  type BankAccountIssue,
  type BankAccountRuleCode,
  bankAccountFormat,
  checkBankAccount,
} from "@entrelacos/contracts";
import { normalizeBankCode } from "./brazilianBanks";
import { parseBranch } from "./receivingSetupForm";

/** pt-BR hints under the agency, account and digit inputs, per bank. */
export function bankAccountHints(bank: string) {
  const format = bankAccountFormat(bank);
  const letter =
    format.accountCheckDigit === "digit-or-x"
      ? "X"
      : format.accountCheckDigit === "digit-or-p"
        ? "P"
        : null;
  const branch =
    bank === "260"
      ? "Agência: no Nubank é 0001."
      : format.branchCheckDigit === "required"
        ? `Agência: 4 números + dígito, como 1234-5. Se o dígito for ${letter}, digite 0.`
        : format.branchCheckDigit === "none"
          ? "Agência: 4 números, sem dígito."
          : format.branchDigits === 4
            ? "Agência: 4 números. Se tiver dígito, use hífen: 1234-5."
            : "Agência: até 4 números. Se tiver dígito, use hífen: 1234-5.";
  const account =
    bank === "104"
      ? "Conta: operação (3 números) + conta (8 números), ou a conta nova de 12 números."
      : bank === "341"
        ? "Conta: 5 números, sem o dígito."
        : format.accountDigits !== null
          ? `Conta: até ${format.accountDigits} números, sem o dígito.`
          : "Conta: até 13 números, sem o dígito.";
  const checkDigit =
    format.accountCheckDigit === "digit-or-x" ||
    format.accountCheckDigit === "any"
      ? "1 número ou X."
      : format.accountCheckDigit === "digit-or-p"
        ? "1 número. Se for P, digite 0."
        : "1 número.";
  return { branch, account, checkDigit };
}

/** What to fix, in pt-BR, for a bank rule code. */
export function bankRuleMessage(
  code: BankAccountRuleCode,
  bank: string,
): string {
  const format = bankAccountFormat(bank);
  switch (code) {
    case "BRANCH_FORMAT":
      return bank === "260"
        ? "Agência: no Nubank, a agência é 0001."
        : "Agência: use os 4 números da agência.";
    case "BRANCH_CHECK_DIGIT_REQUIRED":
      return "Agência: informe o dígito depois do hífen, como 1234-5. Se for letra, digite 0.";
    case "BRANCH_CHECK_DIGIT":
      return "Agência: o dígito não confere com o número da agência. Confira no app do banco.";
    case "ACCOUNT_FORMAT":
      return bank === "104"
        ? "Conta: na Caixa, informe a operação (3 números) e a conta (8 números), ou a conta nova de 12 números."
        : `Conta: use até ${format.accountDigits ?? 13} números, sem o dígito.`;
    case "ACCOUNT_CHECK_DIGIT":
      return bank === "341"
        ? "Dígito: não confere com a agência e a conta. No Itaú o dígito depende da agência: confira as duas no app do banco."
        : "Dígito: não confere com o número da conta. Confira no app do banco.";
    case "ACCOUNT_CHECK_DIGIT_UNCONFIRMED":
      return "O dígito não confere com o padrão do Nubank. Confira no app: Perfil › Dados da conta.";
    case "ACCOUNT_CHECK_DIGIT_UNVERIFIED":
      return "Não conseguimos conferir o dígito desta conta da Caixa. Confira no app do banco antes de continuar.";
  }
}

/**
 * The bank rule result for what is typed so far: nothing until the account
 * digit is there, so the holder is not warned mid-typing.
 */
export function liveBankAccountIssues(typed: {
  bank: string;
  branch: string;
  accountNumber: string;
  accountCheckDigit: string;
}): BankAccountIssue[] {
  const branch = parseBranch(typed.branch);
  const accountNumber = typed.accountNumber.replace(/[\s.-]/g, "");
  const checkDigit = typed.accountCheckDigit.trim();
  if (
    !branch ||
    !/^\d{3}$/.test(normalizeBankCode(typed.bank)) ||
    !/^\d{1,13}$/.test(accountNumber) ||
    !/^[0-9Xx]$/.test(checkDigit)
  )
    return [];
  return checkBankAccount({
    bank: normalizeBankCode(typed.bank),
    ...branch,
    accountNumber,
    accountCheckDigit: checkDigit,
  });
}
