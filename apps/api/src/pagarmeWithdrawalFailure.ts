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
 * keywords, accents and case ignored. The first matching rule wins; any
 * other non-blank text is a generic bank refusal.
 */
const closedAccount = {
  subject: /\bconta\b/,
  problem: /\b(?:encerrad|bloquead|inativ|cancelad|baixad)/,
};
const holderMismatch = {
  subject: /\b(?:cpf|cnpj|documento|titular|titularidade|favorecido)\b/,
  problem:
    /\b(?:divergen|diferente|nao confere|nao corresponde|nao pertence|incorret|invalid)/,
};
const invalidAccount = {
  subject: /\b(?:agencia|conta)\b/,
  problem:
    /\b(?:incorret|invalid|inexistent|nao encontrad|nao localizad|errad|divergen)/,
};

/**
 * Classifies Pagar.me's free-text `bank_response`. The text is provider
 * evidence only: it is never trusted beyond this nor shown to the couple.
 */
export function classifyPagarmeBankResponse(
  bankResponse: string | undefined,
): WithdrawalFailureReason | null {
  if (typeof bankResponse !== "string" || !bankResponse.trim()) return null;
  const text = bankResponse
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();
  const matches = (rule: { subject: RegExp; problem: RegExp }) =>
    rule.subject.test(text) && rule.problem.test(text);
  if (matches(closedAccount)) return "DESTINATION_ACCOUNT_CLOSED";
  if (matches(holderMismatch)) return "DESTINATION_HOLDER_MISMATCH";
  if (matches(invalidAccount)) return "DESTINATION_ACCOUNT_INVALID";
  return "BANK_REJECTED";
}

/**
 * Why an observed withdrawal ended, or null while it is not over. A local
 * rejection recorded before its cause was kept has no reason.
 */
export function pagarmeWithdrawalFailureReason(
  withdrawal: Pick<PagarmeWithdrawal, "id" | "status" | "bankResponse">,
  rejection?: PagarmeLocalRejection,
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
  return (
    classifyPagarmeBankResponse(withdrawal.bankResponse) ?? "PROVIDER_FAILED"
  );
}

/** A withdrawal never sent is a normal race; everything else needs a look. */
export function alertsOperator(reason: WithdrawalFailureReason): boolean {
  return reason !== "NOT_SENT";
}
