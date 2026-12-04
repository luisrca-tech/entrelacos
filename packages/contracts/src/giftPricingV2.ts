import { getGiftCommissionCents } from "./giftCommission";
import {
  assertCardInstallmentCount,
  type CouplesSplitMode,
  GIFT_PLATFORM_TARIFFS,
  type GiftTariffTier,
  getGiftCardCetBasisPoints,
  getGiftTariff,
  getGiftTariffTier,
  isScheduledTariffVersion,
  LEGACY_TARIFF_VERSIONS,
  SETTLEMENT_DAYS_TARIFF_VERSIONS,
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
  /**
   * Start of the priced window: the earliest plausible anticipation (D+1
   * settlement day; D+2 on a settlement-days version).
   */
  readonly anticipatedOn: string;
  /**
   * End of the priced window per installment: one settlement day after the
   * next settlement day from D + 30·i (that day itself on a settlement-days
   * version).
   */
  readonly dueOn: readonly string[];
  /**
   * Effective days per installment: the window, floored at the
   * settlement-days prediction (itself floored at 30·i − 2).
   */
  readonly anticipationDays: readonly number[];
}

/**
 * Settlement days between the capture and the automatic anticipation, as
 * predicted by the settlement-days versions.
 */
export const GIFT_ANTICIPATION_SETTLEMENT_DAYS = 2;

/**
 * Worst-case window buffer of the current version, frozen with it. Pagar.me
 * anticipated a real charge on D+2 although the recipient is set to D+1, and
 * charged one day more than predicted on a 2x installment (a municipal
 * holiday or a cutoff the calendar does not know). The window therefore
 * starts on the configured D+1 and ends one settlement day after the
 * predicted due date: at least 2 days above the prediction per installment.
 */
export const GIFT_WORST_CASE_ANTICIPATION_SETTLEMENT_DAYS = 1;
export const GIFT_WORST_CASE_DUE_EXTRA_SETTLEMENT_DAYS = 1;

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
  /**
   * Platform net. Card: the modeled worst-case net with fees rounded per
   * installment (≥ commission). Pix: G − ceil(rate·G) − fixed − V.
   */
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
 * Predicted schedule of the settlement-days versions: anticipated on D+2
 * settlement days, installment i due on the next settlement day from
 * D + 30·i, days floored at the reference 30·i − 2 so a calendar error can
 * only price higher, never short the couple.
 */
function settlementDaysSchedule(
  pricedOn: string,
  installmentCount: number,
): GiftV2AnticipationSchedule {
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

/**
 * Per-installment anticipation schedule of a card purchase priced on
 * `pricedOn` under `tariffVersion`. The current version prices the
 * worst-case window (`GIFT_WORST_CASE_*`), floored at the settlement-days
 * prediction; a settlement-days version keeps its predicted schedule. A
 * legacy version has no schedule.
 */
export function getGiftV2AnticipationSchedule(
  pricedOn: string,
  installmentCount: number,
  tariffVersion: string = GIFT_PLATFORM_TARIFFS.version,
): GiftV2AnticipationSchedule {
  assertCardInstallmentCount(installmentCount);
  if (isLegacyTariff(tariffVersion))
    throw new RangeError("Legacy gift tariff has no settlement schedule");
  const predicted = settlementDaysSchedule(pricedOn, installmentCount);
  if (SETTLEMENT_DAYS_TARIFF_VERSIONS.includes(tariffVersion)) return predicted;
  const anticipatedOn = addSettlementDays(
    pricedOn,
    GIFT_WORST_CASE_ANTICIPATION_SETTLEMENT_DAYS,
  );
  const dueOn = predicted.dueOn.map((due) =>
    addSettlementDays(due, GIFT_WORST_CASE_DUE_EXTRA_SETTLEMENT_DAYS),
  );
  const anticipationDays = dueOn.map((due, index) =>
    Math.max(
      civilDaysBetween(anticipatedOn, due),
      predicted.anticipationDays[index],
    ),
  );
  return { pricedOn, anticipatedOn, dueOn, anticipationDays };
}

/** Effective `days_i`: the schedule's, or the reference 30·i − 2. */
function anticipationDaysOf(
  installmentCount: number,
  schedule: GiftV2Schedule | undefined,
  tariffVersion: string,
): readonly number[] {
  return schedule
    ? getGiftV2AnticipationSchedule(
        schedule.pricedOn,
        installmentCount,
        tariffVersion,
      ).anticipationDays
    : Array.from({ length: installmentCount }, (_, index) =>
        referenceAnticipationDays(index + 1),
      );
}

/** Σdays_i on the schedule and its excess over the reference Σ(30·i − 2). */
function anticipationDayTotals(
  installmentCount: number,
  schedule: GiftV2Schedule | undefined,
  tariffVersion: string,
) {
  let reference = 0n;
  let days = 0n;
  for (const [index, day] of anticipationDaysOf(
    installmentCount,
    schedule,
    tariffVersion,
  ).entries()) {
    reference += BigInt(referenceAnticipationDays(index + 1));
    days += BigInt(day);
  }
  return { days, extraDays: days - reference };
}

/** n integer installments with the remainder on the first or the last. */
function splitInstallments(
  totalCents: number,
  installmentCount: number,
  remainderOnFirst: boolean,
): bigint[] {
  const base = Math.floor(totalCents / installmentCount);
  const remainder = totalCents - base * installmentCount;
  const remainderIndex = remainderOnFirst ? 0 : installmentCount - 1;
  return Array.from({ length: installmentCount }, (_, index) =>
    BigInt(index === remainderIndex ? base + remainder : base),
  );
}

function halfUpDiv(numerator: bigint, denominator: bigint): bigint {
  return (2n * numerator + denominator) / (2n * denominator);
}

/**
 * Worst-case nets of a card charge as Pagar.me settles it per installment,
 * over both remainder conventions (first or last installment), since the
 * one Pagar.me uses is unknown:
 * - couple: C − Σ ceil(c_i · m · days_i / 30) (anticipation fee rounded up,
 *   which also covers half-up rounding);
 * - platform: Σ p_i − Σ mdr_i − Σ round((p_i − mdr_i) · m · days_i / 30)
 *   − fixed, with p_i = g_i − c_i and mdr_i = round(g_i · MDR[n]), half-up
 *   as the real 1x charge of 2026-12-01 settled (154 − 31 − 4 − 99 = 20).
 *   The platform anticipation is taken net of the MDR, as the CET table
 *   prices it (CET[n] ≈ MDR + anticipation · (1 − MDR)); to confirm with
 *   the measured payables.
 * `g_i` and `c_i` split G and C the same way.
 */
export function modelCardSettlementNets(
  totalCents: number,
  coupleSplitCents: number,
  anticipationDays: readonly number[],
): {
  coupleNetCents: number;
  platformNetCents: number;
  /** Highest modelled platform anticipation fee over both conventions. */
  platformAnticipationCents: number;
} {
  const count = anticipationDays.length;
  assertCardInstallmentCount(count);
  const m = BigInt(GIFT_PLATFORM_TARIFFS.anticipationMonthlyBasisPoints);
  const mdr = BigInt(
    getGiftTariff(getGiftTariffTier("CREDIT_CARD", count)).mdrBasisPoints,
  );
  let coupleNet: bigint | undefined;
  let platformNet: bigint | undefined;
  let platformAnticipation = 0n;
  for (const remainderOnFirst of [true, false]) {
    const couple = splitInstallments(coupleSplitCents, count, remainderOnFirst);
    const total = splitInstallments(totalCents, count, remainderOnFirst);
    let coupleCents = BigInt(coupleSplitCents);
    let platformCents = BigInt(
      totalCents - coupleSplitCents - GIFT_PLATFORM_TARIFFS.card.fixedCents,
    );
    let anticipationCents = 0n;
    for (let index = 0; index < count; index++) {
      const days = BigInt(anticipationDays[index]);
      coupleCents -= ceilDiv(couple[index] * m * days, 300_000n);
      const mdrCents = halfUpDiv(total[index] * mdr, BASIS);
      const anticipated = total[index] - couple[index] - mdrCents;
      platformCents -= mdrCents;
      if (anticipated > 0n)
        anticipationCents += halfUpDiv(anticipated * m * days, 300_000n);
    }
    platformCents -= anticipationCents;
    if (anticipationCents > platformAnticipation)
      platformAnticipation = anticipationCents;
    if (coupleNet === undefined || coupleCents < coupleNet)
      coupleNet = coupleCents;
    if (platformNet === undefined || platformCents < platformNet)
      platformNet = platformCents;
  }
  return {
    coupleNetCents: Number(coupleNet),
    platformNetCents: Number(platformNet),
    platformAnticipationCents: Number(platformAnticipation),
  };
}

/**
 * True for a legacy tariff version: priced on the reference schedule with
 * the closed form only (no rounding guard), as its snapshots were frozen.
 */
function isLegacyTariff(tariffVersion: string): boolean {
  if (LEGACY_TARIFF_VERSIONS.includes(tariffVersion)) return true;
  if (!isScheduledTariffVersion(tariffVersion))
    throw new RangeError("Unknown gift tariff version");
  return false;
}

/**
 * Cents the total guard may add on top of the closed form: a few cents of
 * per-installment rounding plus 1 bp of the total for the rounded CET table.
 */
function totalGuardLimit(installmentCount: number, closedForm: number) {
  return installmentCount + 5 + Math.ceil(closedForm / 10_000);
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
  tariffVersion: string,
): { rate: bigint; denominator: bigint } {
  if (method === "PIX")
    return {
      rate: BigInt(GIFT_PLATFORM_TARIFFS.pix.mdrBasisPoints),
      denominator: BASIS,
    };
  const n = BigInt(installmentCount);
  const { extraDays } = anticipationDayTotals(
    installmentCount,
    schedule,
    tariffVersion,
  );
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
 * Guest total G. Closed form: G = ceil((V + comm + fixed) / (1 − rate)),
 * where rate is the Pix MDR or the card CET for the installment count plus Δ
 * (see `grossUpRate`) on the real settlement schedule. Card rounding guard:
 * G then rises cent by cent until the modeled worst-case platform net, with
 * the guarded C and fees rounded per installment, keeps the commission
 * (`modelCardSettlementNets`). G follows C.
 */
export function getGiftV2TotalCents(
  nominalCents: number,
  method: GiftV2PaymentMethod,
  installmentCount: number,
  schedule?: GiftV2Schedule,
  tariffVersion: string = GIFT_PLATFORM_TARIFFS.version,
): number {
  assertCents(nominalCents, "Gift amount");
  assertInstallmentCount(method, installmentCount);
  const legacy = isLegacyTariff(tariffVersion);
  if (legacy) schedule = undefined;
  const commissionCents = getGiftCommissionCents(nominalCents);
  const base = BigInt(nominalCents + commissionCents + fixedCents(method));
  const { rate, denominator } = grossUpRate(
    method,
    installmentCount,
    schedule,
    tariffVersion,
  );
  const closedForm = toCents(ceilDiv(base * denominator, denominator - rate));
  if (method === "PIX" || legacy) return closedForm;
  const coupleSplitCents = getGiftV2CoupleSplitCents(
    nominalCents,
    method,
    installmentCount,
    schedule,
    tariffVersion,
  );
  const days = anticipationDaysOf(installmentCount, schedule, tariffVersion);
  for (
    let total = Math.max(closedForm, coupleSplitCents);
    total <= closedForm + totalGuardLimit(installmentCount, closedForm);
    total++
  )
    if (
      modelCardSettlementNets(total, coupleSplitCents, days).platformNetCents >=
      commissionCents
    )
      return toCents(BigInt(total));
  throw new RangeError("Gift V2 total exceeds the rounding guard");
}

/**
 * Couple split C. Pix is never anticipated, so C = V. On card, closed form
 * C = ceil(V / (1 − ANT[n])) with ANT[n] = m · Σdays_i / (30·n), days_i
 * from the version's schedule (`getGiftV2AnticipationSchedule`; without a
 * schedule, days_i = 30·i − 2). Rounding guard: C then rises cent by cent until the
 * couple nets V with each installment's anticipation fee rounded up, under
 * either remainder convention (`modelCardSettlementNets`).
 */
export function getGiftV2CoupleSplitCents(
  nominalCents: number,
  method: GiftV2PaymentMethod,
  installmentCount: number,
  schedule?: GiftV2Schedule,
  tariffVersion: string = GIFT_PLATFORM_TARIFFS.version,
): number {
  assertCents(nominalCents, "Gift amount");
  assertInstallmentCount(method, installmentCount);
  const legacy = isLegacyTariff(tariffVersion);
  if (legacy) schedule = undefined;
  if (method === "PIX") return nominalCents;
  const n = BigInt(installmentCount);
  const { days } = anticipationDayTotals(
    installmentCount,
    schedule,
    tariffVersion,
  );
  // ANT = m · days / (10000 · 30 · n)
  const denominator = BASIS * 30n * n;
  const anticipation =
    BigInt(GIFT_PLATFORM_TARIFFS.anticipationMonthlyBasisPoints) * days;
  const closedForm = toCents(
    ceilDiv(BigInt(nominalCents) * denominator, denominator - anticipation),
  );
  if (legacy) return closedForm;
  const perInstallmentDays = anticipationDaysOf(
    installmentCount,
    schedule,
    tariffVersion,
  );
  for (
    let couple = closedForm;
    couple <= closedForm + installmentCount + 5;
    couple++
  )
    if (
      modelCardSettlementNets(couple, couple, perInstallmentDays)
        .coupleNetCents >= nominalCents
    )
      return toCents(BigInt(couple));
  throw new RangeError("Gift V2 couple split exceeds the rounding guard");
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
 * under `tariffVersion` when given; without it they use the reference schedule (30·i − 2 days),
 * the minimum card price shown on previews. Pix ignores the schedule.
 * `tariffVersion` re-prices a frozen quote: legacy versions use the closed
 * form on the reference schedule, without the rounding guard.
 */
export function quoteGiftV2(
  nominalCents: number,
  method: GiftV2PaymentMethod,
  installmentCount: number,
  schedule?: GiftV2Schedule,
  tariffVersion: string = GIFT_PLATFORM_TARIFFS.version,
): GiftV2Quote {
  const legacy = isLegacyTariff(tariffVersion);
  const cardSchedule = method === "PIX" || legacy ? undefined : schedule;
  const totalCents = getGiftV2TotalCents(
    nominalCents,
    method,
    installmentCount,
    cardSchedule,
    tariffVersion,
  );
  const coupleSplitCents = getGiftV2CoupleSplitCents(
    nominalCents,
    method,
    installmentCount,
    cardSchedule,
    tariffVersion,
  );
  const commissionCents = getGiftCommissionCents(nominalCents);
  const anticipationCents = coupleSplitCents - nominalCents;
  const processingCents =
    totalCents - nominalCents - commissionCents - anticipationCents;
  if (processingCents < 0)
    throw new RangeError("Gift V2 quote produced negative processing");
  let platformNetCents: number;
  if (method === "PIX" || legacy) {
    const { rate, denominator } = grossUpRate(
      method,
      installmentCount,
      undefined,
      tariffVersion,
    );
    platformNetCents =
      totalCents -
      toCents(ceilDiv(BigInt(totalCents) * rate, denominator)) -
      fixedCents(method) -
      nominalCents;
  } else
    platformNetCents = modelCardSettlementNets(
      totalCents,
      coupleSplitCents,
      anticipationDaysOf(installmentCount, cardSchedule, tariffVersion),
    ).platformNetCents;
  const offered =
    nominalCents > 0 &&
    (installmentCount === 1 ||
      Math.floor(totalCents / installmentCount) >=
        GIFT_PLATFORM_TARIFFS.minimumInstallmentCents);
  return {
    method,
    installmentCount,
    tier: getGiftTariffTier(method, installmentCount),
    tariffVersion,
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
  tariffVersion: string = GIFT_PLATFORM_TARIFFS.version,
): {
  pix: GiftV2Quote;
  card: GiftV2Quote[];
} {
  const pix = quoteGiftV2(nominalCents, "PIX", 1, undefined, tariffVersion);
  const card = Array.from(
    { length: GIFT_PLATFORM_TARIFFS.maxInstallments },
    (_, index) =>
      quoteGiftV2(
        nominalCents,
        "CREDIT_CARD",
        index + 1,
        schedule,
        tariffVersion,
      ),
  ).filter((quote) => quote.offered);
  return { pix, card };
}
