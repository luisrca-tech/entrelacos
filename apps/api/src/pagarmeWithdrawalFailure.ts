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
 * keywords, accents and case ignored. A problem only counts next to its
 * subject in the same sentence and not right after a negation. A text about the source or platform
 * account is never the couple's. The first matching rule wins; any other
 * non-blank text is a generic bank refusal.
 */
const gap = "[^\\w.;:!?]+";
const negated = "(?<!\\bnao (?:esta |e |foi |se encontra |encontra-se ))";
/**
 * `problem` near `subject` in one sentence: up to five words after it, or,
 * unless `before` is "never", up to two words before it; with "leading" the
 * problem must then open the sentence ("Encerrada a conta").
 */
function near(
  subject: string,
  problem: string,
  before: "anywhere" | "leading" | "never",
): RegExp {
  const s = `\\b(?:${subject})\\b`;
  const p = `${negated}\\b(?:${problem})`;
  const after = `${s}(?:${gap}\\w+){0,5}?${gap}${p}`;
  if (before === "never") return new RegExp(after);
  const lead = before === "leading" ? "(?:^|[.;:!?]\\s*)" : "";
  return new RegExp(`${after}|${lead}${p}\\w*(?:${gap}\\w+){0,2}?${gap}${s}`);
}
const sourceAccount =
  /\b(?:contas?|agencias?)\s+(?:(?:de|do|da)\s+)?(?:origem|recebedor|remetente|pagador|pagar\s?me)\b|\bsource account\b/;
const account = "contas?|agencias?|account";
const closedAccount = near(
  account,
  "encerrad|inativ|bloquead|cancelad|nao (?:esta )?ativ|closed|blocked|inactive",
  "leading",
);
const mismatch =
  "diverg|diferente|nao confere|nao corresponde|nao pertence|incorret|invalid|nao e valid";
const holderMismatch = near(
  "cpf|cnpj|documento|titular|titularidade",
  mismatch,
  "anywhere",
);
const invalidAccount = near(
  `${account}|dados bancarios`,
  "incorret|invalid|inexistent|nao encontrad|nao localizad|errad|diverg|nao e valid|not found",
  "leading",
);
const refusedAccountType = near(account, "nao aceita", "never");
const payeeMismatch = near("favorecido", mismatch, "leading");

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
  if (closedAccount.test(text)) return "DESTINATION_ACCOUNT_CLOSED";
  if (holderMismatch.test(text)) return "DESTINATION_HOLDER_MISMATCH";
  if (invalidAccount.test(text) || refusedAccountType.test(text))
    return "DESTINATION_ACCOUNT_INVALID";
  if (payeeMismatch.test(text)) return "DESTINATION_HOLDER_MISMATCH";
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
