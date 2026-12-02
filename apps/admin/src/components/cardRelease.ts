import type {
  FinancialOverview,
  GiftPurchaseHistoryPurchase,
} from "@entrelacos/contracts";
import { formatCents } from "./financialFlow";

// Couple-facing copy for money paid by guests that Pagar.me has not released
// to the balance yet. Each fact is said once, where it is useful. Every
// payment has its own release date (card installments may be months apart),
// so no copy states one date or a generic delay for the whole amount.
export const releaseCopy = {
  toRelease: "A liberar",
  available: "Disponível",
  availableToWithdraw: "Disponível para saque",
  awaitingBy: (date: string) => `Aguardando liberação · prevista até ${date}`,
  availableSince: (date: string) => `Disponível para saque desde ${date}`,
  inInstallments: "Liberação em parcelas",
  paidByGuest: "Pago pelo convidado",
  providerRelease: "Liberação pela Pagar.me",
  expectedBy: (date: string) => `prevista até ${date}`,
  releasedOn: (date: string) => `liberado em ${date}`,
  installment: (amount: string, date: string) => `${amount} em ${date}`,
  installmentReleased: (amount: string, date: string) =>
    `${amount} liberado em ${date}`,
  badgeBy: (date: string) => `A liberar · até ${date}`,
  badgeNext: (date: string) => `A liberar · próxima em ${date}`,
  awaitingRelease: "aguardando a liberação",
  toReleaseAmount: (amount: string) => `A liberar ${amount}`,
  sameDate: (date: string) => `previsto até ${date}`,
  nextRelease: (amount: string, date: string) =>
    `próxima liberação ${amount} em ${date}`,
  seeDates: "ver datas",
  receivedHint: "pagos pelos convidados · vocês recebem 100%",
} as const;

const civilDate = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Formats a São Paulo civil date (`YYYY-MM-DD`) as DD/MM. It is a calendar
 * day, not an instant: parsing it as UTC midnight and formatting it in a
 * local zone would move it to the previous day west of Greenwich.
 */
export function formatCivilDate(value: string): string {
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
  return `${match[3]}/${match[2]}`;
}

export type ReleaseState = "AWAITING_RELEASE" | "RELEASED" | "DELAYED" | "PIX";

/** Release state shown for a purchase; null when it is not known. */
export function purchaseReleaseState(
  purchase: GiftPurchaseHistoryPurchase,
): ReleaseState | null {
  if (purchase.settlement) return purchase.settlement.state;
  return purchase.method === "PIX" ? "PIX" : null;
}

/** The status pill under the gift title. */
export function releasePill(
  purchase: GiftPurchaseHistoryPurchase,
): string | null {
  const settlement = purchase.settlement;
  if (!settlement)
    return purchase.method === "PIX" ? releaseCopy.availableToWithdraw : null;
  if (settlement.state === "RELEASED")
    return releaseCopy.availableSince(
      formatCivilDate(settlement.releasedOn ?? settlement.expectedBy),
    );
  if (settlement.state === "DELAYED") return releaseCopy.inInstallments;
  return releaseCopy.awaitingBy(formatCivilDate(settlement.expectedBy));
}

/** The table badge with the gift's own next release date; null if none. */
export function releaseBadge(
  purchase: GiftPurchaseHistoryPurchase,
): string | null {
  const settlement = purchase.settlement;
  if (!settlement || settlement.state === "RELEASED") return null;
  const next = settlement.installments
    ?.filter((item) => !item.released)
    .reduce<string | null>(
      (earliest, item) =>
        earliest === null || item.availableOn < earliest
          ? item.availableOn
          : earliest,
      null,
    );
  return next
    ? releaseCopy.badgeNext(formatCivilDate(next))
    : releaseCopy.badgeBy(formatCivilDate(settlement.expectedBy));
}

/** Uncredited payments plus credited card payables Pagar.me still holds. */
export function toReleaseCents(overview: FinancialOverview): number {
  return (
    overview.awaitingReleaseCents + (overview.cardAwaitingReleaseCents ?? 0)
  );
}

/** The secondary hint under a to-release figure, without the amount. */
export function toReleaseHint(overview: FinancialOverview): string | null {
  const next = overview.nextRelease;
  if (toReleaseCents(overview) <= 0 || !next) return null;
  const date = formatCivilDate(next.date);
  return overview.allPendingSameDate
    ? releaseCopy.sameDate(date)
    : releaseCopy.nextRelease(formatCents(next.amountCents), date);
}

/**
 * The balance line: "A liberar R$ Y · previsto até DD/MM" when every pending
 * amount shares one date, "A liberar R$ Y · próxima liberação R$ Z em DD/MM"
 * (with a link to each gift's date) when dates differ, the amount alone when
 * no date is known; null when nothing is pending.
 */
export function toReleaseLine(
  overview: FinancialOverview,
): { text: string; showDates: boolean } | null {
  const cents = toReleaseCents(overview);
  if (cents <= 0) return null;
  const amount = releaseCopy.toReleaseAmount(formatCents(cents));
  const hint = toReleaseHint(overview);
  return {
    text: hint ? `${amount} · ${hint}` : amount,
    showDates: hint !== null && !overview.allPendingSameDate,
  };
}
