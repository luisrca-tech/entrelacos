import type {
  FinancialOverview,
  GiftPurchaseHistoryPurchase,
} from "@entrelacos/contracts";
import { formatCents } from "./financialFlow";

// Couple-facing copy for money paid by guests that Pagar.me has not released
// to the balance yet. Each fact is said once, where it is useful.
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
  awaitingRelease: "aguardando a liberação",
  toReleaseLine: (amount: string, date: string | null) =>
    date ? `A liberar ${amount} · previsto até ${date}` : `A liberar ${amount}`,
  toReleaseHint: (date: string) => `previsto até ${date}`,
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

/** Whether the purchase still waits for Pagar.me to release it. */
export function awaitsRelease(purchase: GiftPurchaseHistoryPurchase): boolean {
  return (
    purchase.settlement !== undefined &&
    purchase.settlement.state !== "RELEASED"
  );
}

/** Uncredited payments plus credited card payables Pagar.me still holds. */
export function toReleaseCents(overview: FinancialOverview): number {
  return (
    overview.awaitingReleaseCents + (overview.cardAwaitingReleaseCents ?? 0)
  );
}

/** "A liberar R$ Y · previsto até DD/MM", or null when nothing is pending. */
export function toReleaseLine(overview: FinancialOverview): string | null {
  const cents = toReleaseCents(overview);
  if (cents <= 0) return null;
  return releaseCopy.toReleaseLine(
    formatCents(cents),
    overview.awaitingReleaseExpectedBy
      ? formatCivilDate(overview.awaitingReleaseExpectedBy)
      : null,
  );
}
