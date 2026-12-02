import {
  type GiftCardRelease,
  giftCardReleaseSchema,
} from "@entrelacos/contracts";
import { expectedCardReleaseOn } from "./cardSettlementCheck";

/** The stored release check of one card charge, as read with the payment. */
export interface StoredCardRelease {
  state: unknown;
  expectedReleaseOn: unknown;
  releasedOn: unknown;
  installments: unknown;
}

const couplesState: Record<string, GiftCardRelease["state"]> = {
  SCHEDULED: "AWAITING_RELEASE",
  ANTICIPATED: "AWAITING_RELEASE",
  RELEASED: "RELEASED",
  NOT_ANTICIPATED: "DELAYED",
};

function invalid(): never {
  throw new Error("Card release status is invalid");
}

function civilDate(value: unknown): string {
  return typeof value === "string" ? value.slice(0, 10) : invalid();
}

// Malformed evidence only loses the per-installment detail: the state alone
// still tells the couple when the money is expected.
function installments(value: unknown): GiftCardRelease["installments"] {
  if (!Array.isArray(value) || value.length === 0) return undefined;
  const result: NonNullable<GiftCardRelease["installments"]> = [];
  for (const item of value) {
    if (!item || typeof item !== "object") return undefined;
    const row = item as Record<string, unknown>;
    if (
      !Number.isSafeInteger(row.installment) ||
      !Number.isSafeInteger(row.amountCents) ||
      !Number.isSafeInteger(row.anticipationFeeCents ?? 0) ||
      typeof row.paymentOn !== "string"
    )
      return undefined;
    result.push({
      installment: row.installment as number,
      // What lands in the couple's balance on that date.
      recipientNetCents:
        (row.amountCents as number) -
        ((row.anticipationFeeCents as number | undefined) ?? 0),
      availableOn: row.paymentOn,
      ...(row.status === "paid" ? { released: true as const } : {}),
    });
  }
  return result.sort((left, right) => left.installment - right.installment);
}

/**
 * The couple-facing release status of a credited V2 card charge. A charge
 * without a check row yet (credited before the check existed, or while its
 * insert failed) is awaiting release with the same date rule as the check.
 */
export function cardReleaseStatus(
  stored: StoredCardRelease | null,
  capturedAt: Date,
): GiftCardRelease {
  if (!stored)
    return giftCardReleaseSchema.parse({
      state: "AWAITING_RELEASE",
      expectedBy: expectedCardReleaseOn(capturedAt),
    });
  const state = couplesState[String(stored.state)] ?? invalid();
  const expectedBy = civilDate(stored.expectedReleaseOn);
  if (state === "RELEASED")
    return giftCardReleaseSchema.parse({
      state,
      expectedBy,
      releasedOn: civilDate(stored.releasedOn),
    });
  if (state === "DELAYED") {
    const parts = giftCardReleaseSchema.shape.installments.safeParse(
      installments(stored.installments),
    );
    return giftCardReleaseSchema.parse({
      state,
      expectedBy,
      ...(parts.success && parts.data ? { installments: parts.data } : {}),
    });
  }
  return giftCardReleaseSchema.parse({ state, expectedBy });
}

/** One amount still to be released and its date (null when unknown). */
export interface PendingRelease {
  date: string | null;
  cents: number;
}

/**
 * What one credited V2 card charge still has to release, per date: the whole
 * net on the expected date while awaiting, or each unpaid installment on its
 * own date when not anticipated. Nothing once released.
 */
export function pendingCardReleases(
  stored: StoredCardRelease | null,
  capturedAt: Date,
  recipientNetCents: number,
): PendingRelease[] {
  const release = cardReleaseStatus(stored, capturedAt);
  if (release.state === "RELEASED") return [];
  const unpaid = (release.installments ?? []).filter((item) => !item.released);
  if (release.state === "DELAYED" && unpaid.length > 0)
    return unpaid.map((item) => ({
      date: item.availableOn,
      cents: item.recipientNetCents,
    }));
  return [{ date: release.expectedBy, cents: recipientNetCents }];
}

/**
 * The earliest pending release (its date and the sum due on it), and whether
 * every pending amount has a known date and shares that one date.
 */
export function nextReleaseSummary(pending: readonly PendingRelease[]): {
  nextRelease: { date: string; amountCents: number } | null;
  allPendingSameDate: boolean;
} {
  const dated = pending.filter(
    (item): item is { date: string; cents: number } => item.date !== null,
  );
  if (dated.length === 0)
    return { nextRelease: null, allPendingSameDate: false };
  const date = dated.reduce(
    (earliest, item) => (item.date < earliest ? item.date : earliest),
    dated[0].date,
  );
  return {
    nextRelease: {
      date,
      amountCents: dated
        .filter((item) => item.date === date)
        .reduce((sum, item) => sum + item.cents, 0),
    },
    allPendingSameDate:
      dated.length === pending.length &&
      dated.every((item) => item.date === date),
  };
}
