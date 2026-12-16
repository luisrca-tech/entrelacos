import {
  EXTRA_PROVIDER_CHARGE_ALERT_PREFIX,
  type FinancialOperatorAlertInput,
} from "./financialOperatorAlertRepository";
import type { GiftCheckoutOrderBinding } from "./giftCheckoutLifecycle";
import type {
  PagarmeChargeObservation,
  PagarmeOrderObservation,
} from "./pagarmeOrderClient";

/**
 * Charges Pagar.me holds under a checkout code beyond the one the order
 * reconciliation credits. Two `POST /orders` with the same Idempotency-Key
 * created two paid charges in the sandbox (2026-11-25), and the order lookup
 * may show only one of them.
 */
export interface GiftExtraChargeFinding {
  /** MULTIPLE_PAID_CHARGES wins when both apply. */
  cause: "FOREIGN_CHARGE" | "MULTIPLE_PAID_CHARGES";
  /** The order the reconciliation read; null when none was read or found. */
  providerOrderId: string | null;
  chargeCount: number;
  /** Charges outside the known order (0 when the order could not be read). */
  foreignChargeCount: number;
  paidChargeCount: number;
  /** Paid beyond the single charge the checkout expects. */
  extraPaidCents: number;
  foreignChargeIds: string[];
}

function paidCents(charge: PagarmeChargeObservation): number {
  // A refunded or charged-back charge keeps its paid amount.
  if ((charge.paidAmountCents ?? 0) > 0) return charge.paidAmountCents ?? 0;
  return charge.status === "paid" ? charge.amountCents : 0;
}

/**
 * Compares the charges listed by checkout code with the order the
 * reconciliation read: `undefined` when that read failed (only the paid count
 * can be judged), `null` when Pagar.me holds no order with the code (every
 * charge is foreign).
 */
export function findGiftExtraCharges(
  order: PagarmeOrderObservation | null | undefined,
  charges: readonly PagarmeChargeObservation[],
): GiftExtraChargeFinding | null {
  const known =
    order === undefined
      ? null
      : new Set((order?.charges ?? []).map((charge) => charge.id));
  const foreign = known
    ? charges.filter((charge) => !known.has(charge.id))
    : [];
  const paid = charges.filter((charge) => paidCents(charge) > 0);
  if (foreign.length === 0 && paid.length <= 1) return null;
  const expected = known
    ? charges.filter((charge) => known.has(charge.id))
    : charges;
  const totalPaid = paid.reduce((sum, charge) => sum + paidCents(charge), 0);
  return {
    cause: paid.length > 1 ? "MULTIPLE_PAID_CHARGES" : "FOREIGN_CHARGE",
    providerOrderId: order?.id ?? null,
    chargeCount: charges.length,
    foreignChargeCount: foreign.length,
    paidChargeCount: paid.length,
    extraPaidCents: totalPaid - Math.max(0, ...expected.map(paidCents)),
    foreignChargeIds: foreign.map((charge) => charge.id),
  };
}

/** Bounds the ids kept in the alert details. */
const listedChargeIds = 8;

/**
 * One critical alert per checkout, written once and never reopened by later
 * re-reads. The kind check has no extra-charge kind and a migration applied
 * after the code would make every insert fail, so it is stored as
 * ORDER_MISMATCH and listed by its reference prefix.
 */
export function giftExtraChargeAlert(
  binding: Pick<
    GiftCheckoutOrderBinding,
    "siteId" | "accountId" | "environment" | "attemptId"
  >,
  finding: GiftExtraChargeFinding,
): FinancialOperatorAlertInput {
  return {
    kind: "ORDER_MISMATCH",
    severity: "critical",
    environment: binding.environment,
    siteId: binding.siteId,
    accountId: binding.accountId,
    checkoutAttemptId: binding.attemptId,
    paymentReference: `${EXTRA_PROVIDER_CHARGE_ALERT_PREFIX}${binding.attemptId}`,
    dedupe: "EVER",
    details: {
      reason: "EXTRA_PROVIDER_CHARGE",
      cause: finding.cause,
      providerOrderId: finding.providerOrderId,
      chargeCount: finding.chargeCount,
      foreignChargeCount: finding.foreignChargeCount,
      paidChargeCount: finding.paidChargeCount,
      // Listed as the alert amount to operators.
      amountCents: finding.extraPaidCents,
      foreignChargeIds: finding.foreignChargeIds
        .slice(0, listedChargeIds)
        .join(","),
    },
  };
}
