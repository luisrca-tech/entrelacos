import { z } from "zod";

/**
 * Why a withdrawal ended without reaching the couple's bank account. Each code
 * is derived from the provider's answer; the provider's own text is never
 * exposed to the couple.
 *
 * - DESTINATION_ACCOUNT_INVALID: the bank says the branch or account is wrong.
 * - DESTINATION_ACCOUNT_CLOSED: the destination account is closed or blocked.
 * - DESTINATION_HOLDER_MISMATCH: the account is not in the holder's document.
 * - BANK_REJECTED: any other refusal by the bank.
 * - PROVIDER_FAILED: the transfer failed without an answer from the bank.
 * - PROVIDER_CANCELLED: the transfer was canceled before reaching the bank.
 * - PROVIDER_BALANCE_UNAVAILABLE: the provider had not released the amount.
 * - PROVIDER_REJECTED: the provider refused the transfer request.
 * - NOT_SENT: the request was never sent (expired quote, changed destination).
 */
export const withdrawalFailureReasons = [
  "DESTINATION_ACCOUNT_INVALID",
  "DESTINATION_ACCOUNT_CLOSED",
  "DESTINATION_HOLDER_MISMATCH",
  "BANK_REJECTED",
  "PROVIDER_FAILED",
  "PROVIDER_CANCELLED",
  "PROVIDER_BALANCE_UNAVAILABLE",
  "PROVIDER_REJECTED",
  "NOT_SENT",
] as const;
export const withdrawalFailureReasonSchema = z.enum(withdrawalFailureReasons);
export type WithdrawalFailureReason = z.infer<
  typeof withdrawalFailureReasonSchema
>;

export interface WithdrawalFailureOutcome {
  /** Whose side must act: the couple's bank data or the platform/provider. */
  attribution: "COUPLE" | "PLATFORM";
  /** What the couple can do about it, if anything. */
  action: "EDIT_BANK_ACCOUNT" | null;
  /** The same withdrawal can simply be requested again. */
  retryable: boolean;
}

const couple: WithdrawalFailureOutcome = {
  attribution: "COUPLE",
  action: "EDIT_BANK_ACCOUNT",
  retryable: false,
};
const platform: WithdrawalFailureOutcome = {
  attribution: "PLATFORM",
  action: null,
  retryable: false,
};
const outcomes: Record<WithdrawalFailureReason, WithdrawalFailureOutcome> = {
  DESTINATION_ACCOUNT_INVALID: couple,
  DESTINATION_ACCOUNT_CLOSED: couple,
  DESTINATION_HOLDER_MISMATCH: couple,
  BANK_REJECTED: platform,
  PROVIDER_FAILED: platform,
  PROVIDER_CANCELLED: platform,
  PROVIDER_BALANCE_UNAVAILABLE: platform,
  PROVIDER_REJECTED: platform,
  NOT_SENT: { attribution: "PLATFORM", action: null, retryable: true },
};

/** Who must act on a failed withdrawal and how. */
export function withdrawalFailureOutcome(
  reason: WithdrawalFailureReason,
): WithdrawalFailureOutcome {
  return { ...outcomes[reason] };
}
