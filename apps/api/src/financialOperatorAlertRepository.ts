import { randomUUID } from "node:crypto";
import type { DatabaseConnection } from "@entrelacos/database";
import {
  financialOperatorAlert,
  type financialOperatorAlertKinds,
} from "@entrelacos/database/schema";
import { sql } from "drizzle-orm";
import type {
  FinancialAccountBinding,
  FinancialBalanceGap,
} from "./financialOverview";

export type FinancialOperatorAlertKind =
  (typeof financialOperatorAlertKinds)[number];

/**
 * Reference prefix of the alert for a failed or canceled withdrawal. It is
 * stored as WITHDRAWAL_UNRESOLVED (the kind check has no failure kind, and a
 * migration deployed after the code would make every insert fail) and is
 * listed to operators as WITHDRAWAL_FAILED.
 */
export const WITHDRAWAL_FAILED_ALERT_PREFIX = "withdrawal-failed:";
/**
 * A checked card receivable that nets the couple below the promised gift.
 * Stored as ANTICIPATION_DENIED (same reason as above), keyed by the charge.
 */
export const CARD_RECEIVABLE_SHORTFALL_ALERT_PREFIX = "card-shortfall:";
/**
 * The couple ledger says more is available than the Pagar.me balance holds,
 * after the scheduled card releases. Stored as WITHDRAWAL_UNRESOLVED, keyed
 * by site and account.
 */
export const LEDGER_BALANCE_GAP_ALERT_PREFIX = "ledger-gap:";
/**
 * The couple says a withdrawal still processing past its late threshold has
 * not reached their bank. Stored as WITHDRAWAL_UNRESOLVED, keyed by the
 * withdrawal, and resolved when the provider settles it.
 */
export const WITHDRAWAL_NOT_RECEIVED_ALERT_PREFIX = "withdrawal-not-received:";
/**
 * A reconciliation re-read found a Pagar.me charge with the checkout code
 * outside the known order, or more than one paid charge for the checkout.
 * Stored as ORDER_MISMATCH (same reason as above), keyed by the checkout,
 * and opened at most once per checkout.
 */
export const EXTRA_PROVIDER_CHARGE_ALERT_PREFIX = "extra-charge:";

const listedByPrefix: readonly [
  FinancialOperatorAlertKind,
  string,
  (
    | "WITHDRAWAL_FAILED"
    | "CARD_RECEIVABLE_SHORTFALL"
    | "LEDGER_BALANCE_GAP"
    | "WITHDRAWAL_NOT_RECEIVED"
    | "EXTRA_PROVIDER_CHARGE"
  ),
][] = [
  [
    "WITHDRAWAL_UNRESOLVED",
    WITHDRAWAL_FAILED_ALERT_PREFIX,
    "WITHDRAWAL_FAILED",
  ],
  [
    "ANTICIPATION_DENIED",
    CARD_RECEIVABLE_SHORTFALL_ALERT_PREFIX,
    "CARD_RECEIVABLE_SHORTFALL",
  ],
  [
    "WITHDRAWAL_UNRESOLVED",
    LEDGER_BALANCE_GAP_ALERT_PREFIX,
    "LEDGER_BALANCE_GAP",
  ],
  [
    "WITHDRAWAL_UNRESOLVED",
    WITHDRAWAL_NOT_RECEIVED_ALERT_PREFIX,
    "WITHDRAWAL_NOT_RECEIVED",
  ],
  [
    "ORDER_MISMATCH",
    EXTRA_PROVIDER_CHARGE_ALERT_PREFIX,
    "EXTRA_PROVIDER_CHARGE",
  ],
];

/** The kind operators see: a prefixed reference names its own kind. */
export function listedOperatorAlertKind(
  kind: string,
  reference: string | null,
): string {
  for (const [stored, prefix, listed] of listedByPrefix)
    if (kind === stored && reference?.startsWith(prefix)) return listed;
  return kind;
}

export interface FinancialOperatorAlertInput {
  kind: FinancialOperatorAlertKind;
  severity: "warning" | "critical";
  environment: "sandbox" | "live";
  /** Always set: the open-alert dedupe key is (environment, kind, reference). */
  paymentReference: string;
  siteId?: string | null;
  accountId?: string | null;
  checkoutAttemptId?: string | null;
  details?: Record<string, string | number | boolean | null>;
  /**
   * OPEN (default): one open alert per key; a resolved one may reopen.
   * EVER: never again once any alert with the key exists, open or resolved.
   */
  dedupe?: "OPEN" | "EVER";
}

type AlertExecutor = Pick<DatabaseConnection["db"], "execute">;

function reference(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length >= 1 &&
    value.length <= 256 &&
    /^[\x21-\x7e]+$/.test(value)
  );
}

function optional(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  if (!reference(value)) throw new Error("Invalid alert reference");
  return value;
}

/**
 * Opens an operator alert unless the same (environment, kind, payment) alert is
 * already open (or, with `dedupe: "EVER"`, was ever written). Runs on the caller's executor so it commits with the effect
 * that observed it. Returns true only when a new alert row was written.
 */
export async function insertFinancialOperatorAlert(
  executor: AlertExecutor,
  input: FinancialOperatorAlertInput,
  id: string = randomUUID(),
): Promise<boolean> {
  if (
    !reference(input.paymentReference) ||
    !reference(id) ||
    (input.environment !== "sandbox" && input.environment !== "live") ||
    (input.severity !== "warning" && input.severity !== "critical") ||
    (input.dedupe !== undefined &&
      input.dedupe !== "OPEN" &&
      input.dedupe !== "EVER")
  )
    throw new Error("Invalid operator alert");
  const details = JSON.stringify(input.details ?? {});
  // The open-alert unique index still guards concurrent writers.
  const unlessEverWritten =
    input.dedupe === "EVER"
      ? sql`WHERE NOT EXISTS (SELECT 1 FROM ${financialOperatorAlert} e
          WHERE e.environment = ${input.environment} AND e.kind = ${input.kind}
            AND e.payment_reference = ${input.paymentReference})`
      : sql``;
  const result =
    await executor.execute(sql`INSERT INTO ${financialOperatorAlert} (id, kind, severity, environment, site_id, account_id,
    payment_reference, checkout_attempt_id, details)
    SELECT ${id}, ${input.kind}, ${input.severity}, ${input.environment}, ${optional(input.siteId)}, ${optional(input.accountId)},
      ${input.paymentReference}, ${optional(input.checkoutAttemptId)}, ${details}::jsonb
    ${unlessEverWritten}
    ON CONFLICT (environment, kind, payment_reference) WHERE resolved_at IS NULL DO NOTHING RETURNING id`);
  return result.rows.length === 1;
}

/** Closes the open alert, if any. Returns true when one was resolved. */
export async function resolveFinancialOperatorAlert(
  executor: AlertExecutor,
  input: {
    environment: "sandbox" | "live";
    kind: FinancialOperatorAlertKind;
    paymentReference: string;
    note: string;
  },
): Promise<boolean> {
  if (!reference(input.paymentReference) || !input.note.trim())
    throw new Error("Invalid operator alert resolution");
  const result =
    await executor.execute(sql`UPDATE ${financialOperatorAlert} SET resolved_at = GREATEST(clock_timestamp(), created_at),
    resolved_note = ${input.note.trim()}
    WHERE environment = ${input.environment} AND kind = ${input.kind}
      AND payment_reference = ${input.paymentReference} AND resolved_at IS NULL RETURNING id`);
  return result.rows.length === 1;
}

/** The open alert of a ledger above Pagar.me, one per site account. */
export function ledgerBalanceGapAlert(
  binding: FinancialAccountBinding,
  gap: FinancialBalanceGap = {
    shortfallCents: 0,
    ledgerAvailableCents: 0,
    providerAvailableCents: 0,
    scheduledCardCents: 0,
  },
): FinancialOperatorAlertInput {
  return {
    kind: "WITHDRAWAL_UNRESOLVED",
    severity: "warning",
    environment: binding.environment,
    siteId: binding.siteId,
    accountId: binding.accountBindingId,
    paymentReference: `${LEDGER_BALANCE_GAP_ALERT_PREFIX}${binding.siteId}:${binding.accountBindingId}`,
    details: {
      reason: "LEDGER_BALANCE_GAP",
      // Listed as the alert amount to operators.
      amountCents: gap.shortfallCents,
      shortfallCents: gap.shortfallCents,
      ledgerAvailableCents: gap.ledgerAvailableCents,
      providerAvailableCents: gap.providerAvailableCents,
      scheduledCardCents: gap.scheduledCardCents,
    },
  };
}
