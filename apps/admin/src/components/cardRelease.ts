import type {
  FinancialOverview,
  GiftCardRelease,
  GiftPurchaseHistoryPurchase,
} from "@entrelacos/contracts";
import { financialFlow, formatCents } from "./financialFlow";
import { releaseCopy } from "./releaseCopy";

export { releaseCopy };

const civilDate = /^(\d{4})-(\d{2})-(\d{2})$/;
const saoPauloDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Sao_Paulo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Today's civil date (`YYYY-MM-DD`) in São Paulo for an injected instant. */
export function saoPauloToday(now: Date): string {
  return saoPauloDate.format(now);
}

/**
 * Formats a São Paulo civil date (`YYYY-MM-DD`) as DD/MM, or DD/MM/YYYY when
 * it is not in `today`'s year. It is a calendar day, not an instant: parsing
 * it as UTC midnight and formatting it in a local zone would move it to the
 * previous day west of Greenwich.
 */
export function formatCivilDate(value: string, today: string): string {
  const match = civilDate.exec(value);
  const epoch = match
    ? Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
    : Number.NaN;
  if (
    !match ||
    !Number.isFinite(epoch) ||
    new Date(epoch).toISOString().slice(0, 10) !== value
  )
    throw new RangeError("Expected a YYYY-MM-DD civil date");
  return value.slice(0, 4) === today.slice(0, 4)
    ? `${match[3]}/${match[2]}`
    : `${match[3]}/${match[2]}/${match[1]}`;
}

export type ReleaseState = "AWAITING_RELEASE" | "RELEASED" | "DELAYED" | "PIX";

/** Release state shown for a purchase; null when it is not known. */
export function purchaseReleaseState(
  purchase: GiftPurchaseHistoryPurchase,
): ReleaseState | null {
  if (purchase.settlement) return purchase.settlement.state;
  return purchase.method === "PIX" ? "PIX" : null;
}

/** The receivables that carry money (zero-amount payables are noise). */
function paidOut(settlement: GiftCardRelease) {
  return (settlement.installments ?? []).filter(
    (item) => item.recipientNetCents > 0,
  );
}

/**
 * Released over several receivables (a card Pagar.me did not anticipate, or a
 * late read): never stated as one date for the whole gift.
 */
function inInstallments(settlement: GiftCardRelease): boolean {
  return paidOut(settlement).length > 1;
}

/**
 * Nothing left to release: released, or every receivable with money paid (a
 * zero-amount payable never holds anything).
 */
export function isReleased(settlement: GiftCardRelease): boolean {
  const read = paidOut(settlement);
  return (
    settlement.state === "RELEASED" ||
    (read.length > 0 && read.every((item) => item.released))
  );
}

/**
 * Pagar.me did not anticipate this card in time: contract DELAYED is only
 * ever a stored NOT_ANTICIPATED check (the late-read phase is stored as
 * SCHEDULED and arrives as AWAITING_RELEASE). Nothing to resolve once every
 * receivable with money is paid.
 */
export function anticipationPending(
  purchase: GiftPurchaseHistoryPurchase,
): boolean {
  const settlement = purchase.settlement;
  return settlement?.state === "DELAYED" && !isReleased(settlement);
}

/** Receivables with money of a card not anticipated; 1 when unknown (1x). */
export function anticipationPendingInstallments(
  settlement: GiftCardRelease,
): number {
  return Math.max(1, paidOut(settlement).length);
}

/**
 * The date to name for a card not anticipated: its receivable (1x) or the
 * next unpaid installment, from today on. Undefined when the receivables are
 * unknown (the expected date is not a receivable date) or all past.
 */
export function anticipationReleaseOn(
  settlement: GiftCardRelease,
  today: string,
): string | undefined {
  return paidOut(settlement).length
    ? upcomingDates(settlement, today)[0]
    : undefined;
}

/**
 * The dates a pending card still waits for: each unpaid receivable when the
 * release check read them, otherwise the expected date. A date before today
 * is no forecast, so it is left out (the copy then says no date).
 */
export function upcomingDates(
  settlement: GiftCardRelease,
  today: string,
): string[] {
  const read = paidOut(settlement);
  const dates = read.length
    ? read.filter((item) => !item.released).map((item) => item.availableOn)
    : [settlement.expectedBy];
  return dates.filter((date) => date >= today).sort();
}

/**
 * The status pill under the gift title, in the table badge's words: the date
 * is said there once, not again in the steps.
 */
export function releasePill(
  purchase: GiftPurchaseHistoryPurchase,
  today: string,
): string | null {
  const settlement = purchase.settlement;
  if (!settlement)
    return purchase.method === "PIX" ? releaseCopy.availableToWithdraw : null;
  if (isReleased(settlement)) return releaseCopy.availableToWithdraw;
  const [next] = upcomingDates(settlement, today);
  const date = next ? formatCivilDate(next, today) : null;
  if (inInstallments(settlement))
    return date
      ? releaseCopy.inInstallmentsNext(date)
      : releaseCopy.inInstallments;
  return date ? releaseCopy.badgeBy(date) : releaseCopy.toRelease;
}

/** The table badge with the gift's own next release date; null if none. */
export function releaseBadge(
  purchase: GiftPurchaseHistoryPurchase,
  today: string,
): string | null {
  const settlement = purchase.settlement;
  if (!settlement || isReleased(settlement)) return null;
  const [next] = upcomingDates(settlement, today);
  if (!next) return releaseCopy.toRelease;
  const date = formatCivilDate(next, today);
  return inInstallments(settlement)
    ? releaseCopy.badgeNext(date)
    : releaseCopy.badgeBy(date);
}

/**
 * "A liberar": uncredited payments plus credited card payables Pagar.me still
 * holds. The flow bar's computation, so every figure on a screen agrees.
 */
export function toReleaseCents(overview: FinancialOverview): number {
  return financialFlow(overview).toReleaseCents;
}

/** The secondary hint under a to-release figure, without the amount. */
export function toReleaseHint(
  overview: FinancialOverview,
  today: string,
): string | null {
  const cents = toReleaseCents(overview);
  const next = overview.nextRelease;
  if (cents <= 0 || !next || next.date < today) return null;
  const date = formatCivilDate(next.date, today);
  return overview.allPendingSameDate
    ? releaseCopy.sameDate(date)
    : releaseCopy.nextRelease(
        formatCents(Math.min(next.amountCents, cents)),
        date,
      );
}

/**
 * The balance line: "A liberar R$ Y · previsto até DD/MM" when every pending
 * amount shares one date, "A liberar R$ Y · próxima liberação R$ Z em DD/MM"
 * (with a link to each gift's date) when dates differ, the amount alone when
 * no date is known; null when nothing is pending.
 */
export function toReleaseLine(
  overview: FinancialOverview,
  today: string,
): { text: string; showDates: boolean } | null {
  const cents = toReleaseCents(overview);
  if (cents <= 0) return null;
  const amount = releaseCopy.toReleaseAmount(formatCents(cents));
  const hint = toReleaseHint(overview, today);
  return {
    text: hint ? `${amount} · ${hint}` : amount,
    showDates: hint !== null && !overview.allPendingSameDate,
  };
}
