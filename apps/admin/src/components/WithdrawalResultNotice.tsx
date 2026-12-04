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
  PROVIDER_FAILED: "A transferência não foi concluída.",
  PROVIDER_CANCELLED: "A transferência foi cancelada.",
  PROVIDER_BALANCE_UNAVAILABLE: "Esse valor ainda não foi liberado para saque.",
  PROVIDER_REJECTED: "O pedido de transferência foi recusado.",
  NOT_SENT: "O saque não foi enviado.",
};

/** Reasons where the request never left: nothing was debited. */
const neverDebited = new Set<WithdrawalFailureReason>([
  "NOT_SENT",
  "PROVIDER_REJECTED",
  "PROVIDER_BALANCE_UNAVAILABLE",
]);

const money = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});
/**
 * Refusals by the receiving bank: the TED left, so Pagar.me reverses the
 * transferred net ("Estorno por falha na transferência") and keeps the fee.
 */
const bankRefused = new Set<WithdrawalFailureReason>([
  "DESTINATION_ACCOUNT_INVALID",
  "DESTINATION_ACCOUNT_CLOSED",
  "DESTINATION_HOLDER_MISMATCH",
  "BANK_REJECTED",
]);
/**
 * The reversed net and, once the API read it from Pagar.me, the fee it kept.
 * The net is exact while Pagar.me transfers the gross minus its fixed fee
 * (pagarmeWithdrawalTransferCents); the quoted fee is never stated as
 * charged, since Pagar.me may have kept another amount or none.
 */
function reversed(
  withdrawal: Pick<WithdrawalIntent, "netCents" | "keptFeeCents">,
) {
  const back = `Voltaram ${money.format(withdrawal.netCents / 100)} para o saldo disponível.`;
  return withdrawal.keptFeeCents
    ? `${back} A tarifa de ${money.format(withdrawal.keptFeeCents / 100)} foi cobrada pela Pagar.me e não é devolvida.`
    : back;
}
// Without a bank refusal or a fee read from Pagar.me we do not know what
// came back: the available balance, read from the provider, shows it.
const balanceUnknown = "Confira no saldo disponível o valor que voltou.";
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
    "Não conseguimos identificar o motivo informado pelo banco; vamos verificar.",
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
  withdrawal: Pick<
    WithdrawalIntent,
    "state" | "failureReason" | "feeCents" | "netCents" | "keptFeeCents"
  >,
): WithdrawalResultCopy | null {
  if (withdrawal.state === "UNKNOWN")
    return { summary: null, detail: checking, editBankAccount: false };
  if (withdrawal.state !== "FAILED" && withdrawal.state !== "CANCELLED")
    return null;
  const reason = withdrawal.failureReason;
  // The fee Pagar.me kept is read from the transfer: the amounts are known.
  const known = withdrawal.keptFeeCents !== undefined;
  if (!reason)
    return {
      summary: null,
      detail: known ? reversed(withdrawal) : balanceUnknown,
      editBankAccount: false,
    };
  const outcome = withdrawalFailureOutcome(reason);
  const side =
    sides[reason] ??
    (outcome.attribution === "COUPLE"
      ? "Precisa de ajuste nos seus dados bancários."
      : "Problema do nosso lado, não nos seus dados — vamos verificar.");
  const balance = neverDebited.has(reason)
    ? nothingDebited
    : known || bankRefused.has(reason)
      ? reversed(withdrawal)
      : balanceUnknown;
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
