import type { WithdrawalFailureReason } from "@entrelacos/contracts";
import type { PagarmeWithdrawal } from "./pagarmeRecipientClient";

/**
 * Local reference of a withdrawal that never became a Pagar.me transfer: the
 * guard refused it before the POST, or Pagar.me refused the POST (4xx).
 */
export const rejectedWithdrawalReference = /^rejected_[a-f0-9]{32}$/;

/** Why a local `rejected_` withdrawal was refused, kept with its custody. */
export type PagarmeLocalRejection =
  | { cause: "NOT_SENT" }
  | {
      cause: "REFUSED";
      /** HTTP status Pagar.me answered to POST /transfers. */
      httpStatus: number;
      /** Redacted, bounded provider message; operator-only. */
      message?: string;
    };

/*
 * Pagar.me documents `bank_response` only as "the reason when the transfer
 * fails" and publishes no list of bank messages, so the text is read by
 * keywords, accents and case ignored. A text about the source account is
 * never the couple's; the first matching rule wins and any other non-blank
 * text is a generic bank refusal.
 */
const sourceAccount = /\borigem\b/;
/** `problem` within three words after `subject`, so loose mentions do not count. */
function near(subject: string, problem: string): RegExp {
  return new RegExp(`\\b(?:${subject})\\b(?:\\W+\\w+){0,3}?\\W+(?:${problem})`);
}
const account = "contas?|agencias?|account";
const closedAccount = near(
  account,
  "encerrad|inativ|bloquead|cancelad|closed|blocked|inactive",
);
const notClosed = /\bnao (?:esta|e|foi) (?:encerrad|inativ|bloquead|cancelad)/;
const divergence =
  /\b(?:diverg|diferente|nao confere|nao corresponde|nao pertence)/;
const holder = /\b(?:cpf|cnpj|documento|titular|titularidade)\b/;
const invalidHolder = near(
  "cpf|cnpj|documento|titular|titularidade",
  "incorret|invalid",
);
const payee = /\bfavorecido\b/;
const destination = /\b(?:contas?|agencias?|dados bancarios|account)\b/;
const invalidDestination =
  /\b(?:incorret|invalid|inexistent|nao encontrad|nao localizad|errad|diverg|nao aceita|nao permite|not found)/;

/**
 * Classifies Pagar.me's free-text `bank_response`. The text is provider
 * evidence only: it is never trusted beyond this nor shown to the couple.
 */
export function classifyPagarmeBankResponse(
  bankResponse: string | undefined,
): WithdrawalFailureReason | null {
  if (typeof bankResponse !== "string" || !bankResponse.trim()) return null;
  // Lowercase first: a dotted capital I lowercases to "i" plus a mark.
  const text = bankResponse
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "");
  if (sourceAccount.test(text)) return "BANK_REJECTED";
  if (closedAccount.test(text) && !notClosed.test(text))
    return "DESTINATION_ACCOUNT_CLOSED";
  if (
    ((holder.test(text) || payee.test(text)) && divergence.test(text)) ||
    invalidHolder.test(text)
  )
    return "DESTINATION_HOLDER_MISMATCH";
  if (destination.test(text) && invalidDestination.test(text))
    return "DESTINATION_ACCOUNT_INVALID";
  return "BANK_REJECTED";
}

/**
 * Why an observed withdrawal ended, or null while it is not over. A local
 * rejection recorded before its cause was kept, or a failed transfer read
 * before bank responses were kept, has no reason.
 */
export function pagarmeWithdrawalFailureReason(
  withdrawal: Pick<PagarmeWithdrawal, "id" | "status" | "bankResponse">,
  rejection?: PagarmeLocalRejection,
  /** The observation was read after `bank_response` started being kept. */
  bankResponseRead = false,
): WithdrawalFailureReason | null {
  if (withdrawal.status === "canceled") return "PROVIDER_CANCELLED";
  if (withdrawal.status !== "failed") return null;
  if (rejectedWithdrawalReference.test(withdrawal.id)) {
    if (!rejection) return null;
    if (rejection.cause === "NOT_SENT") return "NOT_SENT";
    // Only the insufficient-balance 403 is a definitive refusal.
    return rejection.httpStatus === 403
      ? "PROVIDER_BALANCE_UNAVAILABLE"
      : "PROVIDER_REJECTED";
  }
  // Without the marker, a missing bank response may just predate this code.
  return (
    classifyPagarmeBankResponse(withdrawal.bankResponse) ??
    (bankResponseRead ? "PROVIDER_FAILED" : null)
  );
}

/** A withdrawal never sent is a normal race; everything else needs a look. */
export function alertsOperator(reason: WithdrawalFailureReason): boolean {
  return reason !== "NOT_SENT";
}
