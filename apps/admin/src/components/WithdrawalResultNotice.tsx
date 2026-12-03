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
  PROVIDER_CANCELLED: "A transferência foi cancelada antes de chegar ao banco.",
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
const checking =
  "Estamos confirmando com a Pagar.me. O valor fica reservado até lá, e o problema não está nos seus dados.";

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
    outcome.attribution === "COUPLE"
      ? "Precisa de ajuste nos seus dados bancários."
      : outcome.retryable
        ? "Não houve problema nos seus dados; você pode solicitar de novo."
        : "Problema do nosso lado ou do provedor — já fomos avisados.";
  return {
    summary: summaries[reason],
    detail: `${side} ${neverDebited.has(reason) ? nothingDebited : balanceBack}`,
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
