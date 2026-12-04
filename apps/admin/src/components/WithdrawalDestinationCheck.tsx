import type { WithdrawalDestination } from "@entrelacos/contracts";
import { type Ref, useEffect, useId, useState } from "react";
import { bankAccountCopy } from "./bankAccountHints";
import {
  type BankAccountReviewStorage,
  forgetReviewedAccount,
  reviewedAccountMatches,
} from "./bankAccountReviewRecord";
import { accountTypeLabel, bankLabel } from "./receivingBankAccountForm";
import {
  loadWithdrawalDestination,
  type WithdrawalTransport,
} from "./withdrawalClient";

/** Whether the request may go, and the account version the holder checked. */
export type WithdrawalDestinationGate = {
  ready: boolean;
  confirmedDestinationVersion?: number;
  /** The full account is on screen and its checkbox is not ticked yet. */
  awaitingCheck?: boolean;
};

const money = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});

export const withdrawalDestinationCopy = {
  loading: "Carregando a conta de destino…",
  title: "Confira a conta antes do primeiro saque",
  feeWarning: (feeCents: number) =>
    `Se algum dado estiver errado, o valor volta para o saldo disponível, mas a tarifa de ${money.format(feeCents / 100)} do saque não é devolvida.`,
  // Ticking it is the account check and the confirmation in one.
  confirm:
    "Conferi banco, agência, conta, dígito e titular no app do banco e confirmo este saque.",
  changed:
    "A conta de destino mudou depois desta prévia. Use “Mudar o valor” para consultar uma nova prévia.",
  unavailable:
    "Não foi possível mostrar a conta de destino completa. Confira a conta em Recebimento e consulte a situação novamente.",
};

function digitCount(accountNumber: string) {
  return `${accountNumber.length} ${accountNumber.length === 1 ? "número" : "números"} e o dígito`;
}

/**
 * Before the first payout to an account version (and after every account
 * change) the holder checks the full account: Pagar.me sends the TED without
 * validating it, and a bank refusal keeps the fee.
 */
export function WithdrawalDestinationCheck({
  siteId,
  destinationVersion,
  feeCents,
  request,
  disabled,
  onChange,
  reviewStorage,
  userId,
  error,
  errorKey,
  checkboxRef,
}: {
  siteId: string;
  destinationVersion: number;
  feeCents: number;
  request?: WithdrawalTransport;
  disabled?: boolean;
  onChange(gate: WithdrawalDestinationGate): void;
  /** Where a review made at registration or change is kept. */
  reviewStorage?: BankAccountReviewStorage | null;
  userId?: string | null;
  /** Said next to the checkbox when the confirmation was asked unticked. */
  error?: string | null;
  /** Changes on every unticked attempt, so the alert is announced again. */
  errorKey?: number;
  checkboxRef?: Ref<HTMLInputElement>;
}) {
  const errorId = useId();
  const [destination, setDestination] = useState<
    WithdrawalDestination | "loading" | "unavailable"
  >("loading");
  const [checked, setChecked] = useState(false);
  // The same account was just reviewed at registration or change: one line
  // instead of the same review twice in a row.
  const [reviewedBefore, setReviewedBefore] = useState(false);
  useEffect(() => {
    let active = true;
    setDestination("loading");
    setChecked(false);
    setReviewedBefore(false);
    loadWithdrawalDestination(siteId, request)
      .then(async (value) => {
        const reused =
          !!value.confirmationRequired &&
          !!value.account &&
          !!reviewStorage &&
          !!userId &&
          (await reviewedAccountMatches(
            reviewStorage,
            { siteId, userId },
            {
              bank: value.account.bankCode,
              branchNumber: value.account.branchNumber,
              branchCheckDigit: value.account.branchCheckDigit,
              accountNumber: value.account.accountNumber,
              accountCheckDigit: value.account.accountCheckDigit,
              type: value.account.type,
            },
            Date.now(),
          ));
        if (!active) return;
        // Used once: a retry, e.g. after the bank returned this first
        // payout, shows the full review again.
        if (reused && reviewStorage && userId)
          forgetReviewedAccount(reviewStorage, { siteId, userId });
        setReviewedBefore(reused);
        setDestination(value);
      })
      .catch(() => active && setDestination("unavailable"));
    return () => {
      active = false;
    };
  }, [siteId, request, reviewStorage, userId]);
  const changed =
    typeof destination === "object" &&
    destination.destinationVersion !== destinationVersion;
  const account =
    typeof destination === "object" && !changed ? destination.account : null;
  const required =
    typeof destination !== "object" || changed
      ? null
      : destination.confirmationRequired;
  useEffect(() => {
    onChange(
      required === false
        ? { ready: true }
        : required && account && (checked || reviewedBefore)
          ? { ready: true, confirmedDestinationVersion: destinationVersion }
          : { ready: false, awaitingCheck: !!required && !!account },
    );
  }, [
    required,
    account,
    checked,
    reviewedBefore,
    destinationVersion,
    onChange,
  ]);
  if (required === false) return null;
  const notice = (text: string) => (
    <p
      role="status"
      className="m-0 max-w-[420px] rounded-xl bg-admin-canvas px-4 py-3 text-sm leading-[1.5] text-admin-text"
    >
      {text}
    </p>
  );
  if (destination === "loading")
    return (
      <p className="m-0 text-sm text-admin-text-secondary">
        {withdrawalDestinationCopy.loading}
      </p>
    );
  if (changed) return notice(withdrawalDestinationCopy.changed);
  if (!account) return notice(withdrawalDestinationCopy.unavailable);
  if (reviewedBefore)
    return notice(
      `${bankAccountCopy.reviewedBefore(
        `${bankLabel(account.bankCode)}, agência ${
          account.branchCheckDigit
            ? `${account.branchNumber}-${account.branchCheckDigit}`
            : account.branchNumber
        }, conta ${account.accountNumber}-${account.accountCheckDigit}`,
      )} ${withdrawalDestinationCopy.feeWarning(feeCents)}`,
    );
  const branch = account.branchCheckDigit
    ? `${account.branchNumber}-${account.branchCheckDigit}`
    : account.branchNumber;
  const type = accountTypeLabel(account.type);
  const rows: [string, string, string?][] = [
    ["Banco", bankLabel(account.bankCode)],
    ["Agência", branch],
    [
      "Conta",
      `${account.accountNumber}-${account.accountCheckDigit}`,
      digitCount(account.accountNumber),
    ],
    ...(type ? [["Tipo", type] as [string, string]] : []),
    ...(account.holderName
      ? [["Titular", account.holderName] as [string, string]]
      : []),
  ];
  return (
    <section
      aria-labelledby="withdrawal-destination-check"
      className="grid w-full min-w-0 max-w-[420px] gap-3 rounded-xl border border-admin-border-strong bg-admin-surface px-4 py-3.5"
    >
      <h3
        id="withdrawal-destination-check"
        className="m-0 text-[15px] font-bold text-admin-text"
      >
        {withdrawalDestinationCopy.title}
      </h3>
      <dl className="m-0 grid gap-1.5 text-sm">
        {rows.map(([label, value, hint]) => (
          <div key={label} className="flex min-w-0 justify-between gap-3">
            <dt className="text-admin-text-secondary">{label}</dt>
            <dd className="m-0 grid text-right text-admin-text [overflow-wrap:anywhere]">
              <span className="font-semibold tabular-nums">{value}</span>
              {hint && (
                <span className="text-xs text-admin-text-secondary">
                  {hint}
                </span>
              )}
            </dd>
          </div>
        ))}
      </dl>
      <p className="m-0 text-[13px] font-semibold leading-[1.5] text-admin-danger-text">
        {withdrawalDestinationCopy.feeWarning(feeCents)}
      </p>
      <label className="flex cursor-pointer items-start gap-2.5 text-sm leading-[1.5] text-admin-text">
        <input
          ref={checkboxRef}
          type="checkbox"
          checked={checked}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          onChange={(event) => setChecked(event.target.checked)}
          className="mt-0.5 size-[18px] shrink-0 accent-admin-accent"
        />
        {withdrawalDestinationCopy.confirm}
      </label>
      {error && (
        <p
          key={errorKey}
          id={errorId}
          role="alert"
          className="m-0 text-[13px] font-semibold text-admin-danger-text"
        >
          {error}
        </p>
      )}
    </section>
  );
}
