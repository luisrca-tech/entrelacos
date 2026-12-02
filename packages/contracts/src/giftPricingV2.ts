import { getGiftCommissionCents } from "./giftCommission";
import {
  assertCardInstallmentCount,
  type CouplesSplitMode,
  GIFT_PLATFORM_TARIFFS,
  type GiftTariffTier,
  getGiftCardCetBasisPoints,
  getGiftTariff,
  getGiftTariffTier,
} from "./giftTariffs";
import {
  addCivilDays,
  addSettlementDays,
  civilDaysBetween,
  nextSettlementDay,
} from "./settlementCalendar";

export type GiftV2PaymentMethod = "PIX" | "CREDIT_CARD";

/**
 * Real settlement schedule of a card purchase: the São Paulo civil day the
 * quote was priced on (`YYYY-MM-DD`). Without it, pricing uses the reference
 * schedule of 30·i − 2 days per installment.
 */
export interface GiftV2Schedule {
  readonly pricedOn: string;
}

export interface GiftV2AnticipationSchedule {
  readonly pricedOn: string;
  /** D+2 settlement days: when the couple receives the anticipation. */
  readonly anticipatedOn: string;
  /** Installment i is due on the next settlement day from D + 30·i. */
  readonly dueOn: readonly string[];
  /** Effective days per installment: max(real days, 30·i − 2). */
  readonly anticipationDays: readonly number[];
}

/** Settlement days between the capture and the automatic anticipation. */
export const GIFT_ANTICIPATION_SETTLEMENT_DAYS = 2;

export interface GiftV2Quote {
  method: GiftV2PaymentMethod;
  installmentCount: number;
  tier: GiftTariffTier;
  tariffVersion: string;
  nominalCents: number;
  commissionCents: number;
  /** Payment-method costs funded by the guest (MDR/CET part and fixed fees). */
  processingCents: number;
  /** Couple anticipation funded by the guest: C − V (0 on Pix). */
  anticipationCents: number;
  /** G: what the guest pays. */
  totalCents: number;
  installmentCents: number[];
  /** C: couple amount on the order split, grossed up for anticipation. */
  coupleSplitCents: number;
  /** Couple net per installment after anticipation; sums to the nominal. */
  recipientSplitCents: number[];
  /** Conservative platform net: G − rate·G − fixed − V (≥ commission). */
  platformNetCents: number;
  /** True when the option can be offered to a guest. */
  offered: boolean;
}

const BASIS = 10_000n;

/** Reference days of installment i: due on day 30·i, anticipated on D+2. */
function referenceAnticipationDays(installment: number): number {
  return 30 * installment - 2;
}

/**
 * Per-installment anticipation schedule of a card purchase priced on
 * `pricedOn`. Days are floored at the reference 30·i − 2 so a calendar error
 * can only price higher, never short the couple.
 */
export function getGiftV2AnticipationSchedule(
  pricedOn: string,
  installmentCount: number,
): GiftV2AnticipationSchedule {
  assertCardInstallmentCount(installmentCount);
  const anticipatedOn = addSettlementDays(
    pricedOn,
    GIFT_ANTICIPATION_SETTLEMENT_DAYS,
  );
  const dueOn: string[] = [];
  const anticipationDays: number[] = [];
  for (let installment = 1; installment <= installmentCount; installment++) {
    const due = nextSettlementDay(addCivilDays(pricedOn, 30 * installment));
    dueOn.push(due);
    anticipationDays.push(
      Math.max(
        civilDaysBetween(anticipatedOn, due),
        referenceAnticipationDays(installment),
      ),
    );
  }
  return { pricedOn, anticipatedOn, dueOn, anticipationDays };
}

/** Σdays_i on the schedule and its excess over the reference Σ(30·i − 2). */
function anticipationDayTotals(
  installmentCount: number,
  schedule: GiftV2Schedule | undefined,
) {
  let reference = 0n;
  for (let installment = 1; installment <= installmentCount; installment++)
    reference += BigInt(referenceAnticipationDays(installment));
  if (!schedule) return { days: reference, extraDays: 0n };
  let days = 0n;
  for (const day of getGiftV2AnticipationSchedule(
    schedule.pricedOn,
    installmentCount,
  ).anticipationDays)
    days += BigInt(day);
  return { days, extraDays: days - reference };
}

function assertCents(value: number, label: string) {
  if (!Number.isSafeInteger(value) || value < 0)
    throw new RangeError(`${label} must be nonnegative integer cents`);
}

function assertInstallmentCount(
  method: GiftV2PaymentMethod,
  installmentCount: number,
) {
  if (method === "PIX") {
    if (installmentCount !== 1)
      throw new RangeError("Unsupported installment count");
    return;
  }
  getGiftCardCetBasisPoints(installmentCount);
}

function ceilDiv(numerator: bigint, denominator: bigint): bigint {
  return (numerator + denominator - 1n) / denominator;
}

function toCents(value: bigint): number {
  const result = Number(value);
  if (!Number.isSafeInteger(result) || result > 2_147_483_647)
    throw new RangeError("Gift total exceeds supported cents");
  return result;
}

/** Remainder goes to the last installment. */
function allocateInstallments(totalCents: number, installmentCount: number) {
  const base = Math.floor(totalCents / installmentCount);
  return Array.from({ length: installmentCount }, (_, index) =>
    index === installmentCount - 1
      ? totalCents - base * (installmentCount - 1)
      : base,
  );
}

/**
 * Rate the guest total is grossed up by, as `rate / denominator`: the Pix
 * MDR, or the card CET[n] plus Δ for the anticipation days beyond the
 * reference, Δ = (1 − MDR[n]) · m · (Σdays_i − Σ(30·i − 2)) / (30·n).
 * The card denominator is 10000 · 10000 · 30 · n, so without a schedule
 * (Δ = 0) the rate is exactly CET[n].
 */
function grossUpRate(
  method: GiftV2PaymentMethod,
  installmentCount: number,
  schedule: GiftV2Schedule | undefined,
): { rate: bigint; denominator: bigint } {
  if (method === "PIX")
    return {
      rate: BigInt(GIFT_PLATFORM_TARIFFS.pix.mdrBasisPoints),
      denominator: BASIS,
    };
  const n = BigInt(installmentCount);
  const { extraDays } = anticipationDayTotals(installmentCount, schedule);
  const mdr = BigInt(
    getGiftTariff(getGiftTariffTier(method, installmentCount)).mdrBasisPoints,
  );
  return {
    rate:
      BigInt(getGiftCardCetBasisPoints(installmentCount)) * BASIS * 30n * n +
      (BASIS - mdr) *
        BigInt(GIFT_PLATFORM_TARIFFS.anticipationMonthlyBasisPoints) *
        extraDays,
    denominator: BASIS * BASIS * 30n * n,
  };
}

function fixedCents(method: GiftV2PaymentMethod) {
  return method === "PIX"
    ? GIFT_PLATFORM_TARIFFS.pix.fixedCents
    : GIFT_PLATFORM_TARIFFS.card.fixedCents;
}

/**
 * Guest total G = ceil((V + comm + fixed) / (1 − rate)), where rate is the
 * Pix MDR or the card CET for the installment count plus Δ (see
 * `grossUpRate`) on the real settlement schedule.
 */
export function getGiftV2TotalCents(
  nominalCents: number,
  method: GiftV2PaymentMethod,
  installmentCount: number,
  schedule?: GiftV2Schedule,
): number {
  assertCents(nominalCents, "Gift amount");
  assertInstallmentCount(method, installmentCount);
  const base = BigInt(
    nominalCents + getGiftCommissionCents(nominalCents) + fixedCents(method),
  );
  const { rate, denominator } = grossUpRate(method, installmentCount, schedule);
  return toCents(ceilDiv(base * denominator, denominator - rate));
}

/**
 * Couple split C. Pix is never anticipated, so C = V. On card,
 * C = ceil(V / (1 − ANT[n])) with ANT[n] = m · Σdays_i / (30·n): installment
 * i is anticipated from its due date to D+2. Without a schedule,
 * days_i = 30·i − 2.
 */
export function getGiftV2CoupleSplitCents(
  nominalCents: number,
  method: GiftV2PaymentMethod,
  installmentCount: number,
  schedule?: GiftV2Schedule,
): number {
  assertCents(nominalCents, "Gift amount");
  assertInstallmentCount(method, installmentCount);
  if (method === "PIX") return nominalCents;
  const n = BigInt(installmentCount);
  const { days } = anticipationDayTotals(installmentCount, schedule);
  // ANT = m · days / (10000 · 30 · n)
  const denominator = BASIS * 30n * n;
  const anticipation =
    BigInt(GIFT_PLATFORM_TARIFFS.anticipationMonthlyBasisPoints) * days;
  return toCents(
    ceilDiv(BigInt(nominalCents) * denominator, denominator - anticipation),
  );
}

/**
 * Amount sent on the couple split rule. `charge_total` sends C once;
 * `per_installment` sends ceil(C / n).
 */
export function couplesSplitAmountCents(
  coupleSplitCents: number,
  installmentCount: number,
  mode: CouplesSplitMode = GIFT_PLATFORM_TARIFFS.couplesSplitMode,
): number {
  assertCents(coupleSplitCents, "Couple split");
  assertInstallmentCount("CREDIT_CARD", installmentCount);
  if (mode === "charge_total") return coupleSplitCents;
  if (mode === "per_installment")
    return toCents(ceilDiv(BigInt(coupleSplitCents), BigInt(installmentCount)));
  throw new RangeError("Unsupported couple split mode");
}

/**
 * Prices a gift. Card prices follow the settlement schedule of `pricedOn`
 * when given; without it they use the reference schedule (30·i − 2 days),
 * the minimum card price shown on previews. Pix ignores the schedule.
 */
export function quoteGiftV2(
  nominalCents: number,
  method: GiftV2PaymentMethod,
  installmentCount: number,
  schedule?: GiftV2Schedule,
): GiftV2Quote {
  const cardSchedule = method === "PIX" ? undefined : schedule;
  const totalCents = getGiftV2TotalCents(
    nominalCents,
    method,
    installmentCount,
    cardSchedule,
  );
  const coupleSplitCents = getGiftV2CoupleSplitCents(
    nominalCents,
    method,
    installmentCount,
    cardSchedule,
  );
  const commissionCents = getGiftCommissionCents(nominalCents);
  const anticipationCents = coupleSplitCents - nominalCents;
  const processingCents =
    totalCents - nominalCents - commissionCents - anticipationCents;
  if (processingCents < 0)
    throw new RangeError("Gift V2 quote produced negative processing");
  const { rate, denominator } = grossUpRate(
    method,
    installmentCount,
    cardSchedule,
  );
  const platformNetCents =
    totalCents -
    toCents(ceilDiv(BigInt(totalCents) * rate, denominator)) -
    fixedCents(method) -
    nominalCents;
  const offered =
    nominalCents > 0 &&
    (installmentCount === 1 ||
      Math.floor(totalCents / installmentCount) >=
        GIFT_PLATFORM_TARIFFS.minimumInstallmentCents);
  return {
    method,
    installmentCount,
    tier: getGiftTariffTier(method, installmentCount),
    tariffVersion: GIFT_PLATFORM_TARIFFS.version,
    nominalCents,
    commissionCents,
    processingCents,
    anticipationCents,
    totalCents,
    installmentCents: allocateInstallments(totalCents, installmentCount),
    coupleSplitCents,
    recipientSplitCents: allocateInstallments(nominalCents, installmentCount),
    platformNetCents,
    offered,
  };
}

/** Pix plus every offered card option (1x..6x) for a nominal gift amount. */
export function listGiftV2Options(
  nominalCents: number,
  schedule?: GiftV2Schedule,
): {
  pix: GiftV2Quote;
  card: GiftV2Quote[];
} {
  const pix = quoteGiftV2(nominalCents, "PIX", 1);
  const card = Array.from(
    { length: GIFT_PLATFORM_TARIFFS.maxInstallments },
    (_, index) => quoteGiftV2(nominalCents, "CREDIT_CARD", index + 1, schedule),
  ).filter((quote) => quote.offered);
  return { pix, card };
}
