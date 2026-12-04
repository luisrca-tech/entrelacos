import { bankAccountCopy } from "./bankAccountHints";
import { bankLabel } from "./receivingBankAccountForm";

export type BankAccountReviewData = {
  bank: string;
  branchNumber: string;
  branchCheckDigit?: string | null;
  accountNumber: string;
  accountCheckDigit: string;
  holderName?: string | null;
};

/** The rows of the review, every digit in full. */
export function bankAccountReviewRows(
  account: BankAccountReviewData,
  letterAsZero = false,
): [string, string][] {
  const digit = account.accountCheckDigit.toUpperCase();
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
      letterAsZero && /^[XP]$/.test(digit)
        ? `0 (${digit} no app do banco)`
        : digit,
    ],
    ...(account.holderName
      ? [["Titular", account.holderName] as [string, string]]
      : []),
  ];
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
}: {
  account: BankAccountReviewData;
  /** A letter digit is sent as 0 (the bank account change). */
  letterAsZero?: boolean;
  confirmed: boolean;
  onConfirmedChange(value: boolean): void;
  disabled?: boolean;
}) {
  return (
    <div
      data-bank-review=""
      className="grid min-w-0 gap-3 rounded-xl border border-admin-border px-4 py-3"
    >
      <p className="m-0 text-sm font-bold text-admin-text">
        {bankAccountCopy.reviewTitle}
      </p>
      <dl className="m-0 grid gap-1.5 text-sm">
        {bankAccountReviewRows(account, letterAsZero).map(([label, value]) => (
          <div key={label} className="flex min-w-0 justify-between gap-3">
            <dt className="text-admin-text-secondary">{label}</dt>
            <dd className="m-0 text-right font-semibold tabular-nums text-admin-text [overflow-wrap:anywhere]">
              {value}
            </dd>
          </div>
        ))}
      </dl>
      <label className="flex cursor-pointer items-start gap-2.5 text-sm leading-[1.5] text-admin-text">
        <input
          type="checkbox"
          checked={confirmed}
          disabled={disabled}
          onChange={(event) => onConfirmedChange(event.target.checked)}
          className="mt-0.5 size-[18px] shrink-0 accent-admin-accent"
        />
        {bankAccountCopy.reviewConfirm}
      </label>
    </div>
  );
}
