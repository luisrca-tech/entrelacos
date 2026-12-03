import {
  type ReceivingBankAccountChangeAccount,
  receivingBankAccountChangeAccountSchema,
} from "@entrelacos/contracts";
import { ApiError } from "../lib/apiClient";
import { brazilianBanks } from "./brazilianBanks";
import {
  readProviderRejection,
  rejectionFieldErrors,
} from "./receivingProviderRejection";
import {
  accountConfirmation,
  accountFieldErrors,
  normalizeSetupAccount,
  type ReceivingFormField,
} from "./receivingSetupForm";

export type BankAccountFieldErrors = Partial<
  Record<ReceivingFormField, string>
>;

/**
 * Reads the bank inputs of the registration form (same masks, same
 * normalizer) into the change contract. Holder fields are never sent: the
 * API copies them from the recipient.
 */
export function readBankAccountChange(
  values: Partial<Record<string, unknown>>,
):
  | { account: ReceivingBankAccountChangeAccount }
  | { errors: BankAccountFieldErrors } {
  const { holderName: _holderName, ...bankAccount } =
    normalizeSetupAccount(values).bankAccount;
  const parsed = receivingBankAccountChangeAccountSchema.safeParse(bankAccount);
  if (parsed.success) return { account: parsed.data };
  return {
    errors: accountFieldErrors(
      parsed.error.issues.map((issue) => ({
        ...issue,
        path: ["bankAccount", ...issue.path],
      })),
    ),
  };
}

/** What the holder confirms before the change is sent. */
export function describeBankAccountChange(
  account: ReceivingBankAccountChangeAccount,
) {
  return {
    bank:
      brazilianBanks.find((bank) => bank.code === account.bank)?.label ??
      `Banco ${account.bank}`,
    branch: account.branchCheckDigit
      ? `${account.branchNumber}, dígito ${account.branchCheckDigit}`
      : account.branchNumber,
    account: accountConfirmation(account),
    type: account.type === "savings" ? "Conta poupança" : "Conta corrente",
  };
}

export type BankAccountChangeProblem = {
  kind: "rejected" | "blocked" | "platform" | "auth" | "holder" | "unavailable";
  text: string;
  /** Only with "rejected": Pagar.me's reason under each input it names. */
  fieldErrors?: BankAccountFieldErrors;
};

/** Why a change did not happen, in pt-BR, from the API problem. */
export function bankAccountChangeProblem(
  cause: unknown,
): BankAccountChangeProblem {
  const code = cause instanceof ApiError ? cause.code : null;
  if (code === "BANK_ACCOUNT_CHANGE_REJECTED") {
    const rejection =
      cause instanceof ApiError ? readProviderRejection(cause.problem) : null;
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
    return {
      kind: "blocked",
      text: "Há um saque em andamento. Você poderá alterar a conta quando ele for concluído.",
    };
  if (code === "BANK_ACCOUNT_CHANGE_PLATFORM_ERROR")
    return {
      kind: "platform",
      text: "A Pagar.me não aceitou o pedido por uma configuração da conta do Entrelaços, não por um dado seu. Nada foi alterado. Fale com o suporte do Entrelaços pelo WhatsApp.",
    };
  if (code === "RECENT_AUTH_REQUIRED")
    return {
      kind: "auth",
      text: "Sua confirmação de senha expirou. Confirme a senha de novo para alterar a conta.",
    };
  if (code === "RECIPIENT_REQUIRED" || code === "MEMBERSHIP_DENIED")
    return {
      kind: "holder",
      text: "Só o titular do recebimento pode alterar a conta bancária.",
    };
  return {
    kind: "unavailable",
    text: "Não foi possível alterar a conta agora. Nada foi alterado; tente de novo em alguns minutos.",
  };
}
