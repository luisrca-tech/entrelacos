import type {
  FinancialOverview,
  GiftPurchaseHistoryPurchase,
} from "@entrelacos/contracts";
import { releaseCopy } from "./releaseCopy";

export type FinancialFlowSegmentId =
  | "awaiting"
  | "fees"
  | "withdrawn"
  | "keptFee"
  | "pending"
  | "refunded"
  | "available"
  | "providerPending"
  | "unconfirmed";

export type FinancialFlowSegment = {
  id: FinancialFlowSegmentId;
  label: string;
  cents: number;
};

// Splits the money the overview tracks into the parts shown in the flow bar.
// The segments add up to what guests paid for released gifts, plus what still
// awaits release and any funded platform adjustment. The couple's remaining
// recorded net (after withdrawals, holds and refunds) always closes the bar:
// - without a current provider balance it is shown as not yet confirmed
//   instead of being dropped or shown as an available zero;
// - with a current balance, the part Pagar.me reports as available is shown
//   as withdrawable and the rest as under review: card payables Pagar.me
//   still holds are already in "A liberar" (the API reconciles them with the
//   balance), so what is left is a gap of the ledger over Pagar.me, reported
//   to operators, never money to be released.
// A provider balance above the recorded remainder is capped in the bar so it
// never exceeds what guests paid; the uncapped figure stays in `availableCents`,
// which the balance card shows. The API already took off it the withdrawals
// Pagar.me has not debited yet, the same figure a withdrawal request checks.
// Credited card payables Pagar.me still holds (`cardAwaitingReleaseCents`)
// are part of the recorded remainder; they move from it into the to-release
// segment, so the bar total is unchanged and nothing is counted twice. The
// API already took off what Pagar.me reports as released (with a current
// balance, and keeping a withdrawal it has not received yet inside that
// balance), so the figure is used as sent, only capped at the remainder.
// This is the one "A liberar" computation: the bar, the balance line and the
// payment totals all read `toReleaseCents`.
export function financialFlow(overview: FinancialOverview) {
  const availableCents =
    overview.availability === "CURRENT" ? overview.availableCents : null;
  const recordedCents = Math.max(
    0,
    overview.netReceivedCents -
      overview.withdrawnCents -
      overview.pendingCommitmentsCents -
      overview.refundedCents,
  );
  const cardHeldCents = Math.min(
    overview.cardAwaitingReleaseCents ?? 0,
    recordedCents,
  );
  const remainderCents = recordedCents - cardHeldCents;
  const toReleaseCents = overview.awaitingReleaseCents + cardHeldCents;
  const keptFeeCents = Math.min(
    overview.keptWithdrawalFeeCents ?? 0,
    overview.withdrawnCents,
  );
  const candidates: (FinancialFlowSegment & { always: boolean })[] = [
    {
      id: "awaiting",
      label: releaseCopy.toRelease,
      cents: toReleaseCents,
      always: false,
    },
    {
      id: "fees",
      label: releaseCopy.flow.fees,
      cents: overview.commissionCents + overview.processingCents,
      always: true,
    },
    {
      id: "withdrawn",
      label: releaseCopy.flow.withdrawn,
      // Only transfers: a fee kept on a failed one never reached the couple.
      cents: overview.withdrawnCents - keptFeeCents,
      always: true,
    },
    {
      // Couple money Pagar.me charged, apart from "Taxas", which are the
      // guest-paid fees of the gifts.
      id: "keptFee",
      label: releaseCopy.flow.keptFee,
      cents: keptFeeCents,
      always: false,
    },
    {
      id: "pending",
      label: releaseCopy.flow.pending,
      cents: overview.pendingCommitmentsCents,
      always: false,
    },
    {
      id: "refunded",
      label: releaseCopy.flow.refunded,
      cents: overview.refundedCents,
      always: false,
    },
  ];
  if (availableCents === null)
    candidates.push({
      id: "unconfirmed",
      label: releaseCopy.flow.unconfirmed,
      cents: remainderCents,
      always: true,
    });
  else {
    const withdrawableCents = Math.min(availableCents, remainderCents);
    candidates.push(
      {
        id: "available",
        label: releaseCopy.availableToWithdraw,
        cents: withdrawableCents,
        always: true,
      },
      {
        id: "providerPending",
        label: releaseCopy.flow.providerPending,
        cents: remainderCents - withdrawableCents,
        always: false,
      },
    );
  }
  const segments: FinancialFlowSegment[] = candidates
    .filter(({ cents, always }) => always || cents > 0)
    .map(({ always: _always, ...segment }) => segment);
  return {
    segments,
    availableCents,
    totalCents: segments.reduce((sum, { cents }) => sum + cents, 0),
    // Still to be released by Pagar.me: uncredited plus held card payables.
    toReleaseCents,
    // What guests paid for the gifts credited to the couple, fees included,
    // whether or not Pagar.me has released them to the balance yet.
    releasedGrossCents:
      overview.netReceivedCents -
      (overview.platformAdjustmentFundedCents ?? 0) +
      overview.commissionCents +
      overview.processingCents,
    // Released and still awaiting, both after fees.
    netForCoupleCents:
      overview.netReceivedCents +
      overview.awaitingReleaseCents +
      (overview.platformAdjustmentOwedCents ?? 0),
  };
}

export function purchaseNetCents(
  quoted: GiftPurchaseHistoryPurchase["quoted"],
): number {
  return quoted.totalCents - quoted.commissionCents - quoted.processingCents;
}

const currency = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});
export function formatCents(cents: number): string {
  return currency.format(cents / 100);
}
