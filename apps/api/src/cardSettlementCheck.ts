import { GIFT_PLATFORM_TARIFFS } from "@entrelacos/contracts";
import {
  addSaoPauloBusinessDays,
  saoPauloCivilDate,
  saoPauloInstant,
} from "./businessCalendar";

/**
 * Release check of one card charge for the couple recipient (Pagar.me has no
 * payable or anticipation webhook, so the check is scheduled).
 *
 * The decision is by date (D3): the charge counts as anticipated when every
 * couple payable is due on or before `expectedReleaseOn` + 1 business day
 * (the holiday tolerance). `anticipation_fee`
 * is kept only as evidence because its meaning for type 1025 is undocumented.
 */
export const cardSettlementStates = [
  "SCHEDULED",
  "ANTICIPATED",
  "NOT_ANTICIPATED",
  "RELEASED",
] as const;
export type CardSettlementState = (typeof cardSettlementStates)[number];

/** Business days between the capture and the promised release (D4). */
export const CARD_RELEASE_BUSINESS_DAYS = 2;
/** Late reads before a denial, for payables that may still be anticipated. */
export const CARD_SETTLEMENT_LATE_READS = 2;
/** Business days past the expected date still counted as anticipated. */
const HOLIDAY_TOLERANCE_DAYS = 1;
const FIRST_CHECK_HOUR = 10;
const PAID_CHECK_HOUR = 18;
const HOUR_MS = 3_600_000;
/** A check whose target already passed waits this long instead. */
const OVERDUE_RETRY_MS = 6 * HOUR_MS;
export const CARD_SETTLEMENT_UNAVAILABLE_AFTER_MS = 7 * 24 * HOUR_MS;

/** Payable statuses documented by GET /payables. */
const knownStatuses = new Set(["paid", "waiting_funds"]);

export interface CardSettlementPayable {
  readonly recipientId: string | null;
  readonly type: string | null;
  readonly status: string;
  readonly amountCents: number;
  readonly feeCents: number;
  readonly anticipationFeeCents: number;
  readonly installment: number | null;
  /** ISO instant; read on its São Paulo date. */
  readonly paymentDate: string | null;
}

export interface CardSettlementSnapshot {
  readonly state: CardSettlementState;
  readonly recipientReference: string;
  /** `YYYY-MM-DD` São Paulo civil date. */
  readonly expectedReleaseOn: string;
  /** Valid reads already recorded. */
  readonly attempts: number;
  /** Couple net credited for the charge (`recipient_net_cents`). */
  readonly recipientNetCents: number;
  /** Anticipation the couple split carries (`anticipation_cents`). */
  readonly anticipationCents: number;
}

/** Only amounts, dates and statuses: no personal data. */
export interface CardSettlementInstallment {
  readonly installment: number;
  readonly amountCents: number;
  readonly anticipationFeeCents: number;
  readonly paymentOn: string;
  readonly status: string;
}

interface Read {
  readonly installments: readonly CardSettlementInstallment[];
  readonly anticipationFeeCents: number;
  /** Σ `fee` of the couple payables. */
  readonly coupleFeeCents: number;
  /** Σ (`amount` − `fee` − `anticipation_fee`): what the couple nets. */
  readonly coupleNetCents: number;
  readonly latestPaymentOn: string;
}

/** Totals of the platform recipient payables of one charge. */
export interface CardSettlementPlatformFees {
  readonly amountCents: number;
  readonly feeCents: number;
  readonly anticipationFeeCents: number;
}

export type CardSettlementClassification =
  | ({ kind: "RELEASED"; releasedOn: string } & Read)
  | ({ kind: "ANTICIPATED"; nextCheckAt: Date } & Read)
  /** Still SCHEDULED: read again on the next business day. */
  | ({ kind: "DELAYED"; nextCheckAt: Date } & Read)
  | ({ kind: "NOT_ANTICIPATED"; nextCheckAt: Date } & Read)
  /** Empty list, unknown status or amount: the state is left unchanged. */
  | { kind: "UNRECOGNIZED" };

/** The expected release date: capture date in São Paulo + 2 business days. */
export function expectedCardReleaseOn(capturedAt: Date): string {
  return addSaoPauloBusinessDays(capturedAt, CARD_RELEASE_BUSINESS_DAYS);
}

/** First check: 10:00 in São Paulo on the expected release date. */
export function firstCardSettlementCheckAt(expectedReleaseOn: string): Date {
  return saoPauloInstant(expectedReleaseOn, FIRST_CHECK_HOUR);
}

/** Provider error backoff: 1 h, then 6 h, then every 24 h. */
export function cardSettlementErrorDelayMs(
  errorSince: Date,
  now: Date,
): number {
  const elapsed = now.getTime() - errorSince.getTime();
  if (elapsed < HOUR_MS) return HOUR_MS;
  if (elapsed < 7 * HOUR_MS) return 6 * HOUR_MS;
  return 24 * HOUR_MS;
}

function notBefore(target: Date, now: Date): Date {
  return target.getTime() > now.getTime()
    ? target
    : new Date(now.getTime() + OVERDUE_RETRY_MS);
}

function paymentOn(value: string | null): string | null {
  if (value === null) return null;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) ? saoPauloCivilDate(parsed) : null;
}

/**
 * Classifies the payables of one charge. Only the couple's credit payables
 * count (another recipient's or a refund payable is ignored). Pure: the caller
 * persists the result.
 */
export function classifyCardSettlement(
  snapshot: CardSettlementSnapshot,
  payables: readonly CardSettlementPayable[],
  now: Date,
): CardSettlementClassification {
  const relevant = payables.filter(
    (payable) =>
      payable.recipientId === snapshot.recipientReference &&
      (payable.type === null || payable.type === "credit"),
  );
  if (!relevant.length) return { kind: "UNRECOGNIZED" };
  const installments: CardSettlementInstallment[] = [];
  let totalCents = 0;
  let anticipationFeeCents = 0;
  let coupleFeeCents = 0;
  for (const [index, payable] of relevant.entries()) {
    const on = paymentOn(payable.paymentDate);
    if (on === null || !knownStatuses.has(payable.status))
      return { kind: "UNRECOGNIZED" };
    totalCents += payable.amountCents;
    anticipationFeeCents += payable.anticipationFeeCents;
    coupleFeeCents += payable.feeCents;
    installments.push({
      installment: payable.installment ?? index + 1,
      amountCents: payable.amountCents,
      anticipationFeeCents: payable.anticipationFeeCents,
      paymentOn: on,
      status: payable.status,
    });
  }
  // The couple split is net + anticipation; a payable may also show the
  // amount already net of the anticipation.
  if (
    totalCents !== snapshot.recipientNetCents &&
    totalCents !== snapshot.recipientNetCents + snapshot.anticipationCents
  )
    return { kind: "UNRECOGNIZED" };
  installments.sort((left, right) => left.installment - right.installment);
  const latestPaymentOn = installments
    .map((item) => item.paymentOn)
    .reduce((latest, on) => (on > latest ? on : latest));
  const read: Read = {
    installments,
    anticipationFeeCents,
    coupleFeeCents,
    // A gross payable (V + A) still carries the anticipation fee; one
    // already net of it (V) must not lose it twice.
    coupleNetCents: Math.max(
      0,
      totalCents -
        coupleFeeCents -
        (totalCents === snapshot.recipientNetCents + snapshot.anticipationCents
          ? anticipationFeeCents
          : 0),
    ),
    latestPaymentOn,
  };
  if (installments.every((item) => item.status === "paid"))
    return { kind: "RELEASED", releasedOn: latestPaymentOn, ...read };
  const confirmPaidAt = notBefore(
    saoPauloInstant(latestPaymentOn, PAID_CHECK_HOUR),
    now,
  );
  // A non-anticipated charge pays out month by month: read again on the
  // earliest unpaid payout (zero-amount payables carry no money), not the
  // last one, so each paid installment leaves what is still to be released.
  const nextUnpaidOn = installments
    .filter((item) => item.status !== "paid" && item.amountCents > 0)
    .map((item) => item.paymentOn)
    .reduce<string>(
      (earliest, on) => (on < earliest ? on : earliest),
      latestPaymentOn,
    );
  const confirmNextPayoutAt = notBefore(
    saoPauloInstant(nextUnpaidOn, PAID_CHECK_HOUR),
    now,
  );
  // National bank holidays are in the calendar; municipal ones are not, so
  // one business day past the expected date is still the anticipated term
  // (D4) and is never denied.
  if (
    latestPaymentOn <=
    addSaoPauloBusinessDays(snapshot.expectedReleaseOn, HOLIDAY_TOLERANCE_DAYS)
  )
    return { kind: "ANTICIPATED", nextCheckAt: confirmPaidAt, ...read };
  if (
    snapshot.state !== "NOT_ANTICIPATED" &&
    snapshot.attempts < CARD_SETTLEMENT_LATE_READS
  )
    return {
      kind: "DELAYED",
      nextCheckAt: saoPauloInstant(
        addSaoPauloBusinessDays(now, 1),
        FIRST_CHECK_HOUR,
      ),
      ...read,
    };
  return { kind: "NOT_ANTICIPATED", nextCheckAt: confirmNextPayoutAt, ...read };
}

/**
 * Totals of the platform recipient's credit payables of one charge, or null
 * when there is none or one is not recognizable. Pure.
 */
export function summarizePlatformPayables(
  platformRecipientId: string,
  payables: readonly CardSettlementPayable[],
): CardSettlementPlatformFees | null {
  const relevant = payables.filter(
    (payable) =>
      payable.recipientId === platformRecipientId &&
      (payable.type === null || payable.type === "credit"),
  );
  if (
    !relevant.length ||
    relevant.some((payable) => !knownStatuses.has(payable.status))
  )
    return null;
  return relevant.reduce<CardSettlementPlatformFees>(
    (sum, payable) => ({
      amountCents: sum.amountCents + payable.amountCents,
      feeCents: sum.feeCents + payable.feeCents,
      anticipationFeeCents:
        sum.anticipationFeeCents + payable.anticipationFeeCents,
    }),
    { amountCents: 0, feeCents: 0, anticipationFeeCents: 0 },
  );
}

/**
 * What the couple and the platform got below what the quote promised, in
 * cents (0 when nothing is missing). The platform keeps its payables net of
 * fees minus the fixed card fee, which is not on the payables (assumption to
 * confirm), and was promised the commission.
 */
export function cardSettlementShortfalls(input: {
  coupleNetCents: number;
  /** The gift nominal: Σ `recipientSplitCents`. */
  nominalCents: number;
  platform: CardSettlementPlatformFees | null;
  commissionCents: number | null;
}): { coupleShortfallCents: number; platformShortfallCents: number | null } {
  const platformNet =
    input.platform === null
      ? null
      : input.platform.amountCents -
        input.platform.feeCents -
        input.platform.anticipationFeeCents -
        GIFT_PLATFORM_TARIFFS.card.fixedCents;
  return {
    coupleShortfallCents: Math.max(
      0,
      input.nominalCents - input.coupleNetCents,
    ),
    platformShortfallCents:
      platformNet === null || input.commissionCents === null
        ? null
        : Math.max(0, input.commissionCents - platformNet),
  };
}

/**
 * Anticipation days Pagar.me charged per installment, implied by its fee:
 * d = fee · 30 / (amount · m), rounded. Evidence only (the payable does not
 * carry its original due date); 0 when nothing was charged.
 */
export function impliedAnticipationDays(
  installments: readonly CardSettlementInstallment[],
): number[] {
  const monthly = GIFT_PLATFORM_TARIFFS.anticipationMonthlyBasisPoints;
  return installments.map((item) =>
    item.amountCents > 0
      ? Math.round(
          (item.anticipationFeeCents * 30 * 10_000) /
            (item.amountCents * monthly),
        )
      : 0,
  );
}
