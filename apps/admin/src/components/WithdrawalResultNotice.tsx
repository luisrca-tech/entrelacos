import {
  type WithdrawalFailureReason,
  type WithdrawalIntent,
  withdrawalFailureOutcome,
} from "@entrelacos/contracts";
import { receivingPageHref } from "./receivingNavigation";

/** What happened, in the couple's words; the provider's text never shows. */
const summaries: Record<WithdrawalFailureReason, string> = {
  DESTINATION_ACCOUNT_INVALID:
    "O banco recusou a transferência: a agência ou a conta de destino está incorreta.",
  DESTINATION_ACCOUNT_CLOSED:
    "O banco recusou a transferência: a conta de destino está encerrada ou bloqueada.",
  DESTINATION_HOLDER_MISMATCH:
    "O banco recusou a transferência: a conta de destino não está no CPF ou CNPJ de quem recebe.",
  BANK_REJECTED: "O banco recusou a transferência.",
  PROVIDER_FAILED: "A Pagar.me não concluiu a transferência.",
  PROVIDER_CANCELLED: "A transferência foi cancelada.",
  PROVIDER_BALANCE_UNAVAILABLE:
    "A Pagar.me ainda não liberou esse valor para saque.",
  PROVIDER_REJECTED: "A Pagar.me recusou o pedido de transferência.",
  NOT_SENT: "O saque não foi enviado.",
};

/** Reasons where the request never left: nothing was debited. */
const neverDebited = new Set<WithdrawalFailureReason>([
  "NOT_SENT",
  "PROVIDER_REJECTED",
  "PROVIDER_BALANCE_UNAVAILABLE",
]);

// A FAILED or CANCELLED withdrawal is only read with its reservation
// released, so the amount is always back in the available balance.
const balanceBack = "O valor voltou para o saldo disponível.";
const nothingDebited = "Nada foi debitado do seu saldo.";
// Neutral on purpose: the result may still be any outcome, and older rows
// came from a previous provider.
const checking =
  "Estamos confirmando o resultado da transferência. O valor fica reservado até lá.";
/**
 * Whose side it is, where the general rule would say too much: a generic bank
 * refusal may still be about the couple's data, a balance not yet released
 * is no fault at all, and a request never sent can simply be made again.
 */
const sides: Partial<Record<WithdrawalFailureReason, string>> = {
  BANK_REJECTED:
    "Não conseguimos identificar o motivo informado pelo banco; vamos verificar com a Pagar.me.",
  PROVIDER_BALANCE_UNAVAILABLE: "Não houve problema nos seus dados.",
  NOT_SENT: "Não houve problema nos seus dados; você pode solicitar de novo.",
};

/** What the couple can do next, when there is something to do. */
const nextSteps: Partial<Record<WithdrawalFailureReason, string>> = {
  DESTINATION_ACCOUNT_INVALID: "Depois de corrigir, solicite de novo.",
  DESTINATION_ACCOUNT_CLOSED: "Depois de corrigir, solicite de novo.",
  DESTINATION_HOLDER_MISMATCH: "Depois de corrigir, solicite de novo.",
  PROVIDER_BALANCE_UNAVAILABLE: "Tente de novo mais tarde.",
};

export interface WithdrawalResultCopy {
  /** What happened; null when the state label already says it. */
  summary: string | null;
  /** Whose side it is and where the money is. */
  detail: string;
  /** The couple can fix it in their bank account settings. */
  editBankAccount: boolean;
}

/** Copy for a withdrawal that ended without completing or is unconfirmed. */
export function withdrawalResultCopy(
  withdrawal: Pick<WithdrawalIntent, "state" | "failureReason">,
): WithdrawalResultCopy | null {
  if (withdrawal.state === "UNKNOWN")
    return { summary: null, detail: checking, editBankAccount: false };
  if (withdrawal.state !== "FAILED" && withdrawal.state !== "CANCELLED")
    return null;
  const reason = withdrawal.failureReason;
  if (!reason)
    return { summary: null, detail: balanceBack, editBankAccount: false };
  const outcome = withdrawalFailureOutcome(reason);
  const side =
    sides[reason] ??
    (outcome.attribution === "COUPLE"
      ? "Precisa de ajuste nos seus dados bancários."
      : "Problema do nosso lado ou da Pagar.me, não nos seus dados — vamos verificar.");
  const balance = neverDebited.has(reason) ? nothingDebited : balanceBack;
  const next = nextSteps[reason];
  return {
    summary: summaries[reason],
    detail: next ? `${side} ${balance} ${next}` : `${side} ${balance}`,
    editBankAccount: outcome.action === "EDIT_BANK_ACCOUNT",
  };
}

/** The bank account editor on the receiving settings page. */
export function bankAccountHref(siteId: string): string {
  return `${receivingPageHref(siteId, "settings")}#bank-account`;
}

const linkClass =
  "w-fit font-semibold text-admin-accent-hover underline underline-offset-4";

/** Whose side it is, where the money is and, when it is theirs, the fix. */
export function WithdrawalResultDetail({
  copy,
  siteId,
  className,
}: {
  copy: WithdrawalResultCopy;
  siteId: string;
  className?: string;
}) {
  return (
    <>
      <p className={className}>{copy.detail}</p>
      {copy.editBankAccount && (
        <a className={linkClass} href={bankAccountHref(siteId)}>
          Corrigir conta bancária
        </a>
      )}
    </>
  );
}
