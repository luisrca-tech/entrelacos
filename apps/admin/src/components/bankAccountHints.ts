import {
  type BankAccountIssue,
  type BankAccountRuleCode,
  bankAccountFormat,
  checkBankAccount,
  PAGARME_WITHDRAWAL_FEE_CENTS,
} from "@entrelacos/contracts";
import { normalizeBankCode } from "./brazilianBanks";
import { parseBranch } from "./receivingSetupForm";

/** pt-BR hints under the agency, account and digit inputs, per bank; the label above names the input. */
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
      ? "No Nubank é 0001."
      : format.branchCheckDigit === "required"
        ? `4 números + dígito, como 1234-5. Se o dígito for ${letter}, digite 0.`
        : format.branchCheckDigit === "none"
          ? "4 números, sem o dígito."
          : format.branchDigits === 4
            ? "4 números. Se tiver dígito, use hífen: 1234-5."
            : "Até 4 números. Se tiver dígito, use hífen: 1234-5.";
  // Leading zeros beyond the bank's length make another account at the bank.
  const noZeros = " Não acrescente zeros.";
  // Caixa's operation + account is a fixed length, zeros included.
  const account =
    bank === "104"
      ? "Operação (3 números) + conta (8 números), ou a conta nova de 12 números. Copie como aparece no app."
      : (bank === "341"
          ? "5 números, sem o dígito."
          : format.accountDigits !== null
            ? `Até ${format.accountDigits} números, sem o dígito.`
            : "Até 13 números, sem o dígito.") + noZeros;
  const checkDigit =
    format.accountCheckDigit === "any"
      ? "Só o dígito. Se for X, digite 0."
      : letter
        ? `Só o dígito. Se for ${letter}, digite 0.`
        : "Só o dígito.";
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
        ? "O dígito da conta não confere com a agência e a conta. No Itaú o dígito depende da agência: confira as duas no app do banco."
        : "O dígito da conta não confere com o número. Confira no app do banco.";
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

const money = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});

/** pt-BR copy around the payout account, at registration and change. */
export const bankAccountCopy = {
  /** Above the bank fields: what a wrong account costs. */
  feeNotice: (feeCents: number = PAGARME_WITHDRAWAL_FEE_CENTS) =>
    `Confira com atenção. Se o banco, a agência ou a conta estiverem errados, o banco devolve o saque, mas a tarifa de transferência (hoje ${money.format(feeCents / 100)}) não volta.`,
  /** Under the bank select. */
  bankHint: "Copie banco, agência e conta do app do seu banco.",
  reviewTitle: "Confira os dados bancários",
  reviewConfirm: "Conferi esses dados no app do meu banco",
  reviewEdit: "Voltar e editar",
  /** Why the send stays disabled while the review is unchecked. */
  reviewNeeded: (to: string) =>
    `Marque “Conferi esses dados no app do meu banco” para ${to}.`,
  /** The first withdrawal, when this account was reviewed at registration or change. */
  reviewedBefore: (account: string) =>
    `Você já conferiu esta conta no app do banco: ${account}.`,
} as const;
