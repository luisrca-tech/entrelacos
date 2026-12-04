import { type Ref, useId } from "react";
import { bankAccountCopy } from "./bankAccountHints";
import { accountTypeLabel, bankLabel } from "./receivingBankAccountForm";

export type BankAccountReviewData = {
  bank: string;
  branchNumber: string;
  branchCheckDigit?: string | null;
  accountNumber: string;
  accountCheckDigit: string;
  type?: "checking" | "savings" | null;
  holderName?: string | null;
};

/** The rows of the review, every digit in full. */
export function bankAccountReviewRows(
  account: BankAccountReviewData,
  letterAsZero = false,
): [string, string][] {
  const digit = account.accountCheckDigit.toUpperCase();
  const type = accountTypeLabel(account.type ?? null);
  return [
    ["Banco", bankLabel(account.bank)],
    [
      "Agência",
      account.branchCheckDigit
        ? `${account.branchNumber}-${account.branchCheckDigit}`
        : account.branchNumber,
    ],
    ["Conta", account.accountNumber],
    [
      "Dígito",
      // The change sends a letter digit as 0: the review says so.
      letterAsZero && digit.includes("X")
        ? `${digit.replace(/X/g, "0")} (${digit} no app do banco)`
        : digit,
    ],
    // A wrong type also makes the bank return the transfer.
    ...(type ? [["Tipo", type] as [string, string]] : []),
    ...(account.holderName
      ? [["Titular", account.holderName] as [string, string]]
      : []),
  ];
}

/** The review's own digits in one sentence, for the password dialog. */
export function bankAccountSummary(account: BankAccountReviewData): string {
  const [bank, branch, number, digit] = bankAccountReviewRows(account, true);
  return `${bank?.[1]}, agência ${branch?.[1]}, conta ${number?.[1]}, dígito ${digit?.[1]}`;
}

/**
 * The bank data in full before it is saved, with the holder's required check.
 * Shared by the registration and the account change.
 */
export function BankAccountReview({
  account,
  confirmed,
  onConfirmedChange,
  disabled,
  letterAsZero,
  title = bankAccountCopy.reviewTitle,
  error,
  checkboxRef,
}: {
  account: BankAccountReviewData;
  /** The change names it the new account, apart from the one in use. */
  title?: string;
  /** A letter digit is sent as 0 (the bank account change). */
  letterAsZero?: boolean;
  confirmed: boolean;
  onConfirmedChange(value: boolean): void;
  disabled?: boolean;
  /** Said next to the checkbox when the action was asked unticked. */
  error?: string | null;
  checkboxRef?: Ref<HTMLInputElement>;
}) {
  const errorId = useId();
  return (
    <div
      data-bank-review=""
      className="grid min-w-0 gap-3 rounded-xl border-2 border-admin-accent bg-admin-surface px-4 py-3.5"
    >
      <p className="m-0 text-[0.95rem] font-bold text-admin-text">{title}</p>
      <dl className="m-0 grid max-w-md gap-1.5 text-sm">
        {bankAccountReviewRows(account, letterAsZero).map(([label, value]) => (
          <div key={label} className="flex min-w-0 justify-between gap-3">
            <dt className="text-admin-text-secondary">{label}</dt>
            <dd className="m-0 text-right font-semibold tabular-nums text-admin-text [overflow-wrap:anywhere]">
              {value}
            </dd>
          </div>
        ))}
      </dl>
      {/* The fields, and the notice above them, are hidden while reviewing. */}
      <p className="m-0 border-t border-admin-subtle pt-3 text-[13px] leading-[1.5] text-admin-pending-text">
        {bankAccountCopy.feeNotice()}
      </p>
      <label className="flex cursor-pointer items-start gap-2.5 text-sm font-semibold leading-[1.5] text-admin-text">
        <input
          ref={checkboxRef}
          type="checkbox"
          checked={confirmed}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          onChange={(event) => onConfirmedChange(event.target.checked)}
          className="mt-0.5 size-5 shrink-0 accent-admin-accent"
        />
        {bankAccountCopy.reviewConfirm}
      </label>
      {error && (
        <p
          id={errorId}
          role="alert"
          className="m-0 text-[13px] font-semibold text-admin-danger-text"
        >
          {error}
        </p>
      )}
    </div>
  );
}
