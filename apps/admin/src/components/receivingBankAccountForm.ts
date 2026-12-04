import {
  type ReceivingBankAccountChangeAccount,
  type ReceivingBankAccountView,
  receivingBankAccountChangeAccountSchema,
} from "@entrelacos/contracts";
import { ApiError } from "../lib/apiClient";
import { brazilianBanks } from "./brazilianBanks";
import {
  readProviderRejection,
  rejectionFieldErrors,
} from "./receivingProviderRejection";
import {
  accountFieldErrors,
  normalizeSetupAccount,
  type ReceivingFormField,
  unconfirmedBankCheckDigit,
} from "./receivingSetupForm";

export type BankAccountFieldErrors = Partial<
  Record<ReceivingFormField, string>
>;

/**
 * Reads the bank inputs of the registration form (same masks, same
 * normalizer, same bank rules) into the change contract. Holder fields are
 * never sent: the API copies them from the recipient.
 */
export function readBankAccountChange(values: Partial<Record<string, unknown>>):
  | {
      account: ReceivingBankAccountChangeAccount;
      confirmBankCheckDigit: boolean;
    }
  | { errors: BankAccountFieldErrors } {
  const { holderName: _holderName, ...bankAccount } =
    normalizeSetupAccount(values).bankAccount;
  const parsed = receivingBankAccountChangeAccountSchema.safeParse(bankAccount);
  if (!parsed.success)
    return {
      errors: accountFieldErrors(
        parsed.error.issues.map((issue) => ({
          ...issue,
          path: ["bankAccount", ...issue.path],
        })),
        bankAccount.bank,
      ),
    };
  const confirmBankCheckDigit = values.confirmBankCheckDigit === "on";
  const unconfirmed = unconfirmedBankCheckDigit(
    parsed.data,
    confirmBankCheckDigit,
  );
  if (Object.keys(unconfirmed).length) return { errors: unconfirmed };
  return { account: parsed.data, confirmBankCheckDigit };
}

/** "Nubank (260)"; "Banco 999" for a bank outside the list. */
export function bankLabel(code: string): string {
  return (
    brazilianBanks.find((bank) => bank.code === code)?.label ?? `Banco ${code}`
  );
}

/** The new account, as the holder should find it in the bank app. */
export function bankAccountChangeSentence(
  account: ReceivingBankAccountChangeAccount,
): string {
  const label = bankLabel(account.bank);
  const bank = label.startsWith("Banco ") ? label : `Banco ${label}`;
  const branch = account.branchCheckDigit
    ? `${account.branchNumber}-${account.branchCheckDigit}`
    : account.branchNumber;
  // A letter digit is sent to Pagar.me as 0: the sentence says so.
  const digit = /^[Xx]$/.test(account.accountCheckDigit)
    ? "0 (X no app do banco)"
    : account.accountCheckDigit;
  return `${bank}, agência ${branch}, conta ${account.accountNumber}, dígito ${digit}. Confira no app do seu banco.`;
}

export function accountTypeLabel(type: "checking" | "savings" | null) {
  return type === "savings"
    ? "Conta poupança"
    : type === "checking"
      ? "Conta corrente"
      : null;
}

/** The account in use, from the API's masked view. */
export function describeCurrentAccount(
  account: NonNullable<ReceivingBankAccountView["account"]>,
) {
  return {
    bank: bankLabel(account.bankCode),
    branch: account.branch,
    number: account.maskedNumber,
    type: accountTypeLabel(account.type),
    holderName: account.holderName,
  };
}

/** Whether the masked account read back is the one the holder sent. */
export function changedTo(
  account: ReceivingBankAccountView["account"],
  sent: ReceivingBankAccountChangeAccount,
): boolean {
  const branch = sent.branchCheckDigit
    ? `${sent.branchNumber}-${sent.branchCheckDigit}`
    : sent.branchNumber;
  // A letter digit is sent to Pagar.me as 0, so it is read back as 0.
  const digit = sent.accountCheckDigit.replace(/[Xx]/g, "0");
  return (
    !!account &&
    account.bankCode === sent.bank &&
    account.branch === branch &&
    account.type === sent.type &&
    account.maskedNumber ===
      `•••• ${sent.accountNumber.padStart(2, "0").slice(-2)}-${digit}`
  );
}

export type BankAccountChangeProblem = {
  kind:
    | "rejected"
    | "document"
    | "blocked"
    | "platform"
    | "auth"
    | "holder"
    | "unavailable"
    | "unknown";
  text: string;
  /** Only with "rejected": the reason under each input it names. */
  fieldErrors?: BankAccountFieldErrors;
};

export const bankAccountChangeBlockedText =
  "Há um saque em andamento. Você poderá trocar a conta quando ele for concluído.";

/**
 * Why a change did not happen, in pt-BR, from the API problem. "Nada foi
 * alterado" is said only when the API proves it; a lost answer is checked.
 */
export function bankAccountChangeProblem(
  cause: unknown,
  bank = "",
): BankAccountChangeProblem {
  const code = cause instanceof ApiError ? cause.code : null;
  if (code === "VALIDATION_ERROR" && cause instanceof ApiError) {
    const fields = (cause.problem as { fields?: unknown } | undefined)?.fields;
    const issues = Array.isArray(fields)
      ? fields.flatMap((item) =>
          item &&
          typeof item.field === "string" &&
          typeof item.code === "string"
            ? [{ path: item.field.split("."), message: item.code as string }]
            : [],
        )
      : [];
    const fieldErrors = accountFieldErrors(issues, bank);
    return {
      kind: "rejected",
      text: "Nada foi alterado: corrija os dados indicados e revise de novo.",
      fieldErrors,
    };
  }
  if (code === "BANK_ACCOUNT_CHANGE_REJECTED") {
    const rejection =
      cause instanceof ApiError ? readProviderRejection(cause.problem) : null;
    if (rejection?.formFields.includes("cpf"))
      return {
        kind: "document",
        text: "A Pagar.me recusou a conta porque ela não está no seu CPF. Nada foi alterado: use uma conta em seu nome.",
      };
    const fieldErrors = rejection ? rejectionFieldErrors(rejection) : {};
    return {
      kind: "rejected",
      text: Object.keys(fieldErrors).length
        ? "A Pagar.me recusou a nova conta. Nada foi alterado: corrija os dados indicados e revise de novo."
        : `A Pagar.me recusou a nova conta. Nada foi alterado: confira banco, agência e conta no app do banco.${
            rejection?.message ? ` ${rejection.message}` : ""
          }`,
      fieldErrors,
    };
  }
  if (code === "BANK_ACCOUNT_CHANGE_BLOCKED")
    return { kind: "blocked", text: bankAccountChangeBlockedText };
  if (code === "BANK_ACCOUNT_CHANGE_PLATFORM_ERROR")
    return {
      kind: "platform",
      text: "A Pagar.me não aceitou o pedido por um ajuste do cadastro ou da conta do EntreLaços, não por um dado seu. Nada foi alterado. Fale com o suporte do EntreLaços pelo WhatsApp.",
    };
  if (code === "RECENT_AUTH_REQUIRED")
    return {
      kind: "auth",
      text: "Sua confirmação de senha expirou. Confirme a senha de novo para trocar a conta.",
    };
  if (code === "RECIPIENT_REQUIRED" || code === "MEMBERSHIP_DENIED")
    return {
      kind: "holder",
      text: "Só o titular do recebimento pode trocar a conta bancária.",
    };
  if (cause instanceof ApiError && cause.status === 401)
    return {
      kind: "auth",
      text: "Sua sessão expirou. Entre novamente para trocar a conta. Nada foi alterado.",
    };
  // Any other refusal the API answered came before the change: a 4xx, or a
  // 503 named for a step that runs before Pagar.me is called.
  if (
    cause instanceof ApiError &&
    (cause.status < 500 ||
      code === "BANK_ACCOUNT_CHANGE_UNAVAILABLE" ||
      code === "REAUTHENTICATION_UNAVAILABLE")
  )
    return {
      kind: "unavailable",
      text: "Não foi possível trocar a conta agora. Nada foi alterado; tente de novo em alguns minutos.",
    };
  return {
    kind: "unknown",
    text: "A resposta da Pagar.me não chegou. Estamos verificando se a troca foi feita: não envie de novo.",
  };
}
