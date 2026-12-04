import { randomUUID } from "node:crypto";
import { modelCardSettlementNets } from "@entrelacos/contracts";
import type { DatabaseConnection } from "@entrelacos/database";
import {
  giftCardSettlement,
  giftPaymentRecord,
} from "@entrelacos/database/schema";
import { sql } from "drizzle-orm";
import {
  CARD_SETTLEMENT_UNAVAILABLE_AFTER_MS,
  type CardSettlementClassification,
  type CardSettlementInstallment,
  type CardSettlementState,
  cardSettlementErrorDelayMs,
  cardSettlementShortfalls,
  classifyCardSettlement,
  expectedCardReleaseOn,
  firstCardSettlementCheckAt,
  impliedAnticipationDays,
  summarizePlatformPayables,
} from "./cardSettlementCheck";
import {
  CARD_RECEIVABLE_SHORTFALL_ALERT_PREFIX,
  insertFinancialOperatorAlert,
} from "./financialOperatorAlertRepository";
import {
  type CheckOutcomeEvent,
  createDueGate,
  readFinancialWorkDueAt,
  reportCheckOutcome,
  type ScheduledQueueProcessor,
  SETTLEMENT_CHECK_LEASE_MS,
} from "./financialWorkSchedule";
import { logObservabilityEvent } from "./observability";
import { PagarmeRejectedError } from "./pagarmeHttpClient";
import type { PagarmeRecipientClient } from "./pagarmeRecipientClient";
import { scheduleRecipientAnticipationCheckNow } from "./recipientAnticipationCheck";

type Environment = "sandbox" | "live";
type Executor = Pick<DatabaseConnection["db"], "execute">;
type Database = Pick<DatabaseConnection["db"], "execute" | "transaction">;

export interface CardSettlementInsert {
  siteId: string;
  accountId: string;
  environment: Environment;
  paymentId: string;
  chargeReference: string;
  /** The couple recipient on the split (`rp_…`). */
  recipientReference: string;
  /** `gift_payment_record.observed_at` of the credited charge. */
  capturedAt: Date;
  id?: string;
}

/**
 * Schedules the release check of a credited card charge. Runs on the posting
 * transaction; a second credit of the same payment inserts nothing.
 */
export async function insertCardSettlement(
  executor: Executor,
  input: CardSettlementInsert,
): Promise<boolean> {
  const expectedReleaseOn = expectedCardReleaseOn(input.capturedAt);
  const at = input.capturedAt.toISOString();
  const result =
    await executor.execute(sql`INSERT INTO ${giftCardSettlement} (id, site_id, account_id, environment, payment_id,
      charge_reference, recipient_reference, captured_at, expected_release_on, next_check_at, created_at, updated_at)
    VALUES (${input.id ?? randomUUID()}, ${input.siteId}, ${input.accountId}, ${input.environment}, ${input.paymentId},
      ${input.chargeReference}, ${input.recipientReference}, ${at}::timestamptz, ${expectedReleaseOn}::date,
      ${firstCardSettlementCheckAt(expectedReleaseOn).toISOString()}::timestamptz, ${at}::timestamptz, ${at}::timestamptz)
    ON CONFLICT (payment_id) DO NOTHING RETURNING id`);
  return result.rows.length === 1;
}

/**
 * Inserts the release check of every credited card payment of the
 * environment that has none: the same selection as the 0034 backfill. It
 * covers credits posted while the table was missing (API deployed before
 * Database CD) or by an older API after the migration ran. Idempotent;
 * returns the number of rows inserted. Throws while the table is missing.
 */
export async function sweepMissingCardSettlements(
  executor: Executor,
  options: { environment: Environment; now: Date },
): Promise<number> {
  const missing =
    await executor.execute(sql`SELECT p.id, p.site_id AS "siteId", p.account_id AS "accountId",
        p.environment, p.provider_payment_reference AS "chargeReference",
        p.split_provider_reference AS "recipientReference", p.observed_at AS "observedAt"
      FROM gift_payment_record p
      JOIN gift_order o ON o.site_id = p.site_id AND o.account_id = p.account_id
        AND o.environment = p.environment AND o.id = p.order_id
      JOIN gift_quote_record q ON q.site_id = o.site_id AND q.account_id = o.account_id
        AND q.environment = o.environment AND q.id = o.quote_id
      JOIN receiving_account a ON a.site_id = p.site_id AND a.id = p.account_id
        AND a.environment = p.environment
      WHERE p.environment = ${options.environment} AND a.provider = 'PAGARME' AND q.method = 'CREDIT_CARD'
        AND p.verification_status = 'VERIFIED' AND p.provider_status = 'RECEIVED'
        AND p.observed_at IS NOT NULL AND p.anticipation_cents IS NOT NULL
        AND p.recipient_net_cents IS NOT NULL
        AND p.split_provider_reference IS NOT NULL AND length(trim(p.split_provider_reference)) > 0
        AND NOT EXISTS (SELECT 1 FROM ${giftCardSettlement} s WHERE s.payment_id = p.id)
        AND EXISTS (SELECT 1 FROM financial_ledger_entry l
          WHERE l.site_id = p.site_id AND l.account_id = p.account_id AND l.environment = p.environment
            AND l.payment_id = p.id AND l.kind = 'GIFT_RECEIVED' AND l.direction = 'CREDIT')`);
  if (!missing.rows.length) return 0;
  // The release date follows the same bank holiday calendar as a check
  // written with the credit (`expectedCardReleaseOn`), not SQL weekdays.
  const rows = missing.rows.map((row) => {
    const capturedAt = date(row.observedAt) as Date;
    const expectedReleaseOn = expectedCardReleaseOn(capturedAt);
    const firstCheckAt = firstCardSettlementCheckAt(expectedReleaseOn);
    const nextCheckAt =
      firstCheckAt.getTime() > options.now.getTime()
        ? firstCheckAt
        : options.now;
    return sql`(${randomUUID()}, ${String(row.siteId)}, ${String(row.accountId)}, ${String(row.environment)}::financial_environment,
      ${String(row.id)}, ${String(row.chargeReference)}, ${String(row.recipientReference)},
      ${capturedAt.toISOString()}::timestamptz, ${expectedReleaseOn}::date, ${nextCheckAt.toISOString()}::timestamptz)`;
  });
  // ON CONFLICT keeps the sweep idempotent against a concurrent credit.
  const result =
    await executor.execute(sql`INSERT INTO ${giftCardSettlement} (id, site_id, account_id, environment,
      payment_id, charge_reference, recipient_reference, captured_at, expected_release_on, next_check_at)
    VALUES ${sql.join(rows, sql`, `)}
    ON CONFLICT (payment_id) DO NOTHING RETURNING id`);
  return result.rows.length;
}

/**
 * Moves the open check of a non-anticipated charge back to its earliest
 * unpaid installment with money (18:00 in São Paulo, never in the past).
 * Checks scheduled before this rule waited for the last installment, so
 * earlier payouts stayed counted as still to be released for months. Runs
 * with the worker's catch-up sweep: migration-free and idempotent, it only
 * ever brings a check earlier and skips leased rows and rows in error backoff
 * (their next check follows the backoff). Returns the ids moved.
 */
export async function realignCardSettlementChecks(
  executor: Executor,
  options: { environment: Environment; now: Date },
): Promise<string[]> {
  const at = options.now.toISOString();
  const result = await executor.execute(sql`WITH target AS (
      SELECT s.id, GREATEST(${at}::timestamptz,
          (MIN((i->>'paymentOn')::date) + time '18:00') AT TIME ZONE 'America/Sao_Paulo') AS check_at
      FROM ${giftCardSettlement} s, jsonb_array_elements(s.installments) i
      WHERE s.environment = ${options.environment} AND s.next_check_at IS NOT NULL
        AND s.state = 'NOT_ANTICIPATED' AND s.error_since IS NULL
        AND (s.lease_expires_at IS NULL OR s.lease_expires_at <= ${at}::timestamptz)
        AND i->>'status' <> 'paid' AND COALESCE((i->>'amountCents')::numeric, 0) > 0 AND (i->>'paymentOn') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      GROUP BY s.id)
    UPDATE ${giftCardSettlement} s SET next_check_at = t.check_at, updated_at = ${at}::timestamptz
    FROM target t WHERE s.id = t.id AND t.check_at < s.next_check_at
    RETURNING s.id`);
  return result.rows.map((row) => String(row.id));
}

/**
 * Runs the catch-up sweep on the first worker cycle, then again on a later
 * cycle: not before `rescanAfterMs` after a success (a credit the release
 * check missed later, e.g. an older API posting during a deploy overlap or a
 * one-off savepoint failure) and not before `retryAfterMs` after a failure
 * (e.g. the table is not migrated yet). The actual cadence is bounded by the
 * worker loop wake-up, which is up to its idle delay when nothing is due.
 * It never throws into the loop.
 */
export function createCardSettlementCatchUp(options: {
  /** Rows inserted by the sweep and checks moved earlier by the realign. */
  run(): Promise<{ inserted: number; realigned: number }>;
  now(): Date;
  retryAfterMs: number;
  rescanAfterMs: number;
  observe?(
    event:
      | {
          level: "info";
          event: "card_settlement_sweep";
          operation: "sweepMissingCardSettlements";
          result: "inserted";
          count: number;
        }
      | {
          level: "info";
          event: "card_settlement_sweep";
          operation: "realignCardSettlementChecks";
          result: "realigned";
          count: number;
        }
      | {
          level: "warn";
          event: "card_settlement_sweep";
          operation: "cardSettlementCatchUp";
          result: "failed";
          errorCode: "CARD_SETTLEMENT_UNAVAILABLE";
        },
  ): void;
  /** A row was inserted or a check moved earlier: the queue may be due. */
  onInserted?(): void;
}) {
  let nextAt = Number.NEGATIVE_INFINITY;
  let running: Promise<void> | undefined;
  const observe = options.observe ?? logObservabilityEvent;
  function log(event: Parameters<NonNullable<typeof options.observe>>[0]) {
    try {
      observe(event);
    } catch {
      /* Logging never changes the sweep. */
    }
  }
  return {
    async maybeRun(): Promise<void> {
      if (options.now().getTime() < nextAt) return;
      running ??= (async () => {
        try {
          const { inserted, realigned } = await options.run();
          nextAt = options.now().getTime() + options.rescanAfterMs;
          if (inserted > 0)
            log({
              level: "info",
              event: "card_settlement_sweep",
              operation: "sweepMissingCardSettlements",
              result: "inserted",
              count: inserted,
            });
          if (realigned > 0)
            log({
              level: "info",
              event: "card_settlement_sweep",
              operation: "realignCardSettlementChecks",
              result: "realigned",
              count: realigned,
            });
          if (inserted + realigned > 0) options.onInserted?.();
        } catch {
          nextAt = options.now().getTime() + options.retryAfterMs;
          log({
            level: "warn",
            event: "card_settlement_sweep",
            operation: "cardSettlementCatchUp",
            result: "failed",
            errorCode: "CARD_SETTLEMENT_UNAVAILABLE",
          });
        } finally {
          running = undefined;
        }
      })();
      await running;
    },
  };
}

export interface CardSettlementClaim {
  id: string;
  siteId: string;
  accountId: string;
  environment: Environment;
  paymentId: string;
  chargeReference: string;
  recipientReference: string;
  state: CardSettlementState;
  expectedReleaseOn: string;
  attempts: number;
  recipientNetCents: number;
  anticipationCents: number;
  /** `gift_payment_record.commission_cents`; null when not recorded. */
  commissionCents: number | null;
  /** `gift_payment_record.gross_cents` (G); null when not recorded. */
  grossCents: number | null;
  /** `days_i` frozen with the quote; null for a legacy quote. */
  predictedAnticipationDays: number[] | null;
  /** The fees were already recorded: they are measured only once. */
  feesObserved: boolean;
  /** Failed measurement-only retries so far (`fee_read_attempts`). */
  feeReadAttempts: number;
  /** False when claimed only for a measurement-only fee retry. */
  checkDue: boolean;
  errorSince: Date | null;
  leaseOwner: string;
}

/** Real fees of a charge, recorded once (no personal data). */
export interface CardSettlementFees {
  coupleFeeCents: number;
  coupleNetCents: number;
  platformAmountCents: number;
  platformFeeCents: number;
  platformAnticipationFeeCents: number;
  predictedAnticipationDays: number[] | null;
}

/** Fee measurement events; only an opaque id, codes, cents and days. */
export type CardSettlementFeeEvent =
  | {
      level: "warn";
      event:
        | "card_settlement_couple_shortfall"
        | "card_settlement_platform_shortfall";
      operation: "processNext";
      siteId: string;
      paymentId: string;
      shortfallCents: number;
      /** Days implied by the anticipation fee Pagar.me charged. */
      anticipationDays: number[];
      /** Days priced with the quote (30·i − 2 for a legacy quote). */
      predictedAnticipationDays: number[];
    }
  | {
      level: "warn";
      event: "card_settlement_fee_read_failed";
      operation: "processNext";
      siteId: string;
      paymentId: string;
      errorCode: CardSettlementFeeReadFailure | "PLATFORM_RECIPIENT_UNSET";
      /** `retry_scheduled`, `exhausted`, or `disabled` (no platform id). */
      result: "retry_scheduled" | "exhausted" | "disabled";
      /** Retry reads already spent (normal checks spend none). */
      count?: number;
    }
  | {
      level: "warn";
      event: "card_settlement_platform_anticipation_above_model";
      operation: "processNext";
      siteId: string;
      paymentId: string;
      modelledCents: number;
      measuredCents: number;
      predictedAnticipationDays: number[];
    };

export type CardSettlementFeeReadFailure =
  | "PROVIDER_READ_REJECTED"
  | "PROVIDER_READ_UNAVAILABLE"
  | "PAYABLES_UNRECOGNIZED"
  | "PAYABLES_INCOMPLETE";

/** A failed fee read and the measurement-only retry it schedules. */
export interface CardSettlementFeeRead {
  attempts: number;
  /** Null once the retries are exhausted. */
  retryAt: Date | null;
}

/** What a measurement-only read writes: never the release state. */
export interface CardSettlementFeeWrite {
  fees: CardSettlementFees | null;
  feeRead: CardSettlementFeeRead | null;
}

/** Measurement-only retries after a failed fee read, 3 h apart. */
export const CARD_SETTLEMENT_FEE_READ_RETRIES = 3;
const FEE_RETRY_DELAY_MS = 3 * 3_600_000;

export type CardSettlementAlertReason =
  | "PAYABLE_NOT_ANTICIPATED"
  | "CHECK_UNAVAILABLE";

/**
 * A final read (ANTICIPATED or RELEASED) that nets the couple below the
 * promised gift. Amounts and days only: no personal data.
 */
export interface CardSettlementShortfallAlert {
  /** The gift nominal promised to the couple (`recipient_net_cents`). */
  promisedCents: number;
  /** What the couple payables net after fees and anticipation. */
  netCents: number;
  shortfallCents: number;
  /** Σ `anticipation_fee` of the couple payables. */
  anticipationFeeCents: number;
  /** Days implied by the anticipation fee Pagar.me charged. */
  impliedAnticipationDays: number[];
  /** Days priced with the quote; null for a legacy quote. */
  predictedAnticipationDays: number[] | null;
}

export interface CardSettlementWrite {
  state: CardSettlementState;
  attempts: number;
  /** Null keeps the stored installments (a failed read). */
  installments: readonly CardSettlementInstallment[] | null;
  anticipationFeeCents: number | null;
  releasedOn: string | null;
  nextCheckAt: Date | null;
  /** Set only by a valid read. */
  lastCheckedAt: Date | null;
  lastErrorCode: string | null;
  errorSince: Date | null;
  alert: {
    reason: CardSettlementAlertReason;
    expectedReleaseOn: string;
    latestPaymentOn?: string;
  } | null;
  /** Opened in the same transaction as the state write. */
  shortfallAlert: CardSettlementShortfallAlert | null;
  scheduleRecipientCheck: boolean;
  /** Written only while no fees are stored yet. */
  fees: CardSettlementFees | null;
  /** Set when the fee read failed: attempts and the next fee-only read. */
  feeRead: CardSettlementFeeRead | null;
}

export interface CardSettlementStore {
  claimNext(now: Date): Promise<CardSettlementClaim | null>;
  /** False when the lease was lost: nothing was written. */
  write(
    claim: CardSettlementClaim,
    write: CardSettlementWrite,
    now: Date,
  ): Promise<boolean>;
  /** Measurement-only write; false when the lease was lost. */
  writeFees(
    claim: CardSettlementClaim,
    write: CardSettlementFeeWrite,
    now: Date,
  ): Promise<boolean>;
  nextDueAt(): Promise<number | null>;
}

function date(value: unknown): Date | null {
  if (value === null || value === undefined) return null;
  const parsed = value instanceof Date ? value : new Date(String(value));
  if (!Number.isFinite(parsed.getTime()))
    throw new Error("Card settlement row is invalid");
  return parsed;
}

/** A stored `anticipationDays` list, or null when absent or malformed. */
function anticipationDays(value: unknown): number[] | null {
  return Array.isArray(value) &&
    value.length > 0 &&
    value.length <= 12 &&
    value.every((day) => Number.isSafeInteger(day) && day >= 0)
    ? (value as number[])
    : null;
}

function civilDate(value: unknown): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    throw new Error("Card settlement row is invalid");
  return value;
}

/** Records measured fees once, or a failed read and its fee-only retry. */
async function applyFeeWrite(
  tx: Executor,
  id: string,
  write: CardSettlementFeeWrite,
  at: string,
) {
  const { fees, feeRead } = write;
  if (fees)
    await tx.execute(sql`UPDATE ${giftCardSettlement}
      SET couple_fee_cents = ${fees.coupleFeeCents}, couple_net_cents = ${fees.coupleNetCents},
        platform_amount_cents = ${fees.platformAmountCents}, platform_fee_cents = ${fees.platformFeeCents},
        platform_anticipation_fee_cents = ${fees.platformAnticipationFeeCents},
        predicted_anticipation_days = ${fees.predictedAnticipationDays === null ? null : `{${fees.predictedAnticipationDays.join(",")}}`}::integer[],
        fees_observed_at = ${at}::timestamptz, fee_retry_at = NULL
      WHERE id = ${id} AND fees_observed_at IS NULL`);
  else if (feeRead)
    await tx.execute(sql`UPDATE ${giftCardSettlement}
      SET fee_read_attempts = ${feeRead.attempts},
        fee_retry_at = ${feeRead.retryAt?.toISOString() ?? null}::timestamptz
      WHERE id = ${id} AND fees_observed_at IS NULL`);
}

export function createCardSettlementStore(
  db: Database,
  options: { environment: Environment; instanceId: string },
): CardSettlementStore {
  const environment = options.environment;
  return {
    async claimNext(now) {
      const at = now.toISOString();
      const owner = `${options.instanceId}:${randomUUID()}`;
      const result = await db.execute(sql`UPDATE ${giftCardSettlement} s
        SET lease_owner = ${owner},
          lease_expires_at = ${at}::timestamptz + make_interval(secs => ${SETTLEMENT_CHECK_LEASE_MS / 1000}),
          updated_at = ${at}::timestamptz
        FROM ${giftPaymentRecord} p
        WHERE s.id = (
          SELECT c.id FROM ${giftCardSettlement} c
          WHERE c.environment = ${environment}
            AND (c.next_check_at <= ${at}::timestamptz
              OR (c.fee_retry_at <= ${at}::timestamptz AND c.fees_observed_at IS NULL))
            AND (c.lease_expires_at IS NULL OR c.lease_expires_at <= ${at}::timestamptz)
          ORDER BY LEAST(c.next_check_at, c.fee_retry_at), c.id
          LIMIT 1 FOR UPDATE SKIP LOCKED)
          AND p.id = s.payment_id AND p.site_id = s.site_id AND p.account_id = s.account_id
          AND p.environment = s.environment
        RETURNING s.id, s.site_id AS "siteId", s.account_id AS "accountId", s.environment,
          s.payment_id AS "paymentId", s.charge_reference AS "chargeReference",
          s.recipient_reference AS "recipientReference", s.state,
          s.expected_release_on::text AS "expectedReleaseOn", s.attempts, s.error_since AS "errorSince",
          p.recipient_net_cents AS "recipientNetCents", COALESCE(p.anticipation_cents, 0) AS "anticipationCents",
          p.commission_cents AS "commissionCents", p.gross_cents AS "grossCents",
          s.fees_observed_at IS NOT NULL AS "feesObserved", COALESCE(s.fee_read_attempts, 0) AS "feeReadAttempts",
          COALESCE(s.next_check_at <= ${at}::timestamptz, false) AS "checkDue",
          (SELECT q.snapshot->'settlement'->'anticipationDays' FROM gift_order o
            JOIN gift_quote_record q ON q.site_id = o.site_id AND q.account_id = o.account_id
              AND q.environment = o.environment AND q.id = o.quote_id
            WHERE o.site_id = p.site_id AND o.account_id = p.account_id AND o.environment = p.environment
              AND o.id = p.order_id) AS "predictedAnticipationDays"`);
      const row = result.rows[0];
      if (!row) return null;
      return {
        id: String(row.id),
        siteId: String(row.siteId),
        accountId: String(row.accountId),
        environment,
        paymentId: String(row.paymentId),
        chargeReference: String(row.chargeReference),
        recipientReference: String(row.recipientReference),
        state: String(row.state) as CardSettlementState,
        expectedReleaseOn: civilDate(row.expectedReleaseOn),
        attempts: Number(row.attempts),
        recipientNetCents: Number(row.recipientNetCents),
        anticipationCents: Number(row.anticipationCents),
        commissionCents:
          row.commissionCents === null ? null : Number(row.commissionCents),
        grossCents: row.grossCents === null ? null : Number(row.grossCents),
        feeReadAttempts: Number(row.feeReadAttempts),
        checkDue: row.checkDue === true,
        predictedAnticipationDays: anticipationDays(
          row.predictedAnticipationDays,
        ),
        feesObserved: row.feesObserved === true,
        errorSince: date(row.errorSince),
        leaseOwner: owner,
      };
    },
    async write(claim, write, now) {
      const at = now.toISOString();
      return db.transaction(async (tx) => {
        const updated = await tx.execute(sql`UPDATE ${giftCardSettlement}
          SET state = ${write.state}, attempts = ${write.attempts},
            installments = COALESCE(${write.installments === null ? null : JSON.stringify(write.installments)}::jsonb, installments),
            anticipation_fee_cents = COALESCE(${write.anticipationFeeCents}::integer, anticipation_fee_cents),
            released_on = ${write.releasedOn}::date,
            next_check_at = ${write.nextCheckAt?.toISOString() ?? null}::timestamptz,
            last_checked_at = COALESCE(${write.lastCheckedAt?.toISOString() ?? null}::timestamptz, last_checked_at),
            last_error_code = ${write.lastErrorCode},
            error_since = ${write.errorSince?.toISOString() ?? null}::timestamptz,
            lease_owner = NULL, lease_expires_at = NULL, updated_at = ${at}::timestamptz
          WHERE id = ${claim.id} AND lease_owner = ${claim.leaseOwner} RETURNING id`);
        if (updated.rows.length !== 1) return false;
        await applyFeeWrite(tx, claim.id, write, at);
        if (write.alert)
          await insertFinancialOperatorAlert(tx, {
            kind: "ANTICIPATION_DENIED",
            severity: "warning",
            environment: claim.environment,
            siteId: claim.siteId,
            accountId: claim.accountId,
            paymentReference: claim.chargeReference,
            details: {
              reason: write.alert.reason,
              expectedReleaseOn: write.alert.expectedReleaseOn,
              ...(write.alert.latestPaymentOn
                ? { latestPaymentOn: write.alert.latestPaymentOn }
                : {}),
            },
          });
        if (write.shortfallAlert)
          await insertFinancialOperatorAlert(tx, {
            kind: "ANTICIPATION_DENIED",
            severity: "critical",
            environment: claim.environment,
            siteId: claim.siteId,
            accountId: claim.accountId,
            paymentReference: `${CARD_RECEIVABLE_SHORTFALL_ALERT_PREFIX}${claim.chargeReference}`,
            details: {
              promisedCents: write.shortfallAlert.promisedCents,
              netCents: write.shortfallAlert.netCents,
              shortfallCents: write.shortfallAlert.shortfallCents,
              anticipationFeeCents: write.shortfallAlert.anticipationFeeCents,
              impliedAnticipationDays:
                write.shortfallAlert.impliedAnticipationDays.join(","),
              predictedAnticipationDays:
                write.shortfallAlert.predictedAnticipationDays?.join(",") ??
                null,
            },
          });
        if (write.scheduleRecipientCheck)
          await scheduleRecipientAnticipationCheckNow(tx, {
            siteId: claim.siteId,
            accountId: claim.accountId,
            environment: claim.environment,
            recipientReference: claim.recipientReference,
            at: now,
          });
        return true;
      });
    },
    async writeFees(claim, write, now) {
      const at = now.toISOString();
      return db.transaction(async (tx) => {
        const released = await tx.execute(sql`UPDATE ${giftCardSettlement}
          SET lease_owner = NULL, lease_expires_at = NULL, updated_at = ${at}::timestamptz
          WHERE id = ${claim.id} AND lease_owner = ${claim.leaseOwner} RETURNING id`);
        if (released.rows.length !== 1) return false;
        await applyFeeWrite(tx, claim.id, write, at);
        return true;
      });
    },
    nextDueAt() {
      // A row is due on its next check or fee-only retry; a leased row when
      // its lease ends. LEAST ignores a null side.
      const dueAt = sql`LEAST(s.next_check_at, CASE WHEN s.fees_observed_at IS NULL THEN s.fee_retry_at END)`;
      return readFinancialWorkDueAt(
        db,
        sql`GREATEST(${dueAt}, COALESCE(s.lease_expires_at, ${dueAt}))`,
        sql`FROM ${giftCardSettlement} s WHERE s.environment = ${environment}
          AND (s.next_check_at IS NOT NULL OR (s.fee_retry_at IS NOT NULL AND s.fees_observed_at IS NULL))`,
      );
    },
  };
}

function providerErrorCode(error: unknown): string {
  if (error instanceof TypeError) return "PAYABLES_UNRECOGNIZED";
  if (error instanceof PagarmeRejectedError) return "PROVIDER_READ_REJECTED";
  return "PROVIDER_READ_UNAVAILABLE";
}

export interface CardSettlementProcessorOptions {
  store: CardSettlementStore;
  payables: Pick<PagarmeRecipientClient, "listPayables">;
  /**
   * The platform recipient (`PAGARME_PLATFORM_RECIPIENT_ID`): its payables of
   * the charge are read once to record the real fees. Unset: no measurement.
   */
  platformRecipientId?: string;
  /** Receives fee shortfalls; defaults to the structured log. */
  observeFees?(event: CardSettlementFeeEvent): void;
  /** CARD_SETTLEMENT_ALERTS_ENABLED: off records states but opens no alert. */
  alertsEnabled: boolean;
  now(): Date;
  /** Called after a denial scheduled the recipient settings check. */
  onRecipientCheckScheduled?(): void;
  /** Receives PII-free outcomes; defaults to the structured log. */
  observe?(event: CheckOutcomeEvent): void;
}

/**
 * Checks one due card charge per call: lists its payables, classifies them
 * and records the outcome (§1.3). Provider errors back off 1 h, 6 h, 24 h; 7
 * days without a valid read open CHECK_UNAVAILABLE and keep retrying daily.
 */
export function createCardSettlementProcessor(
  options: CardSettlementProcessorOptions,
): ScheduledQueueProcessor {
  const { store } = options;
  const gate = createDueGate(() => store.nextDueAt());

  function failure(
    claim: CardSettlementClaim,
    code: string,
    now: Date,
  ): CardSettlementWrite {
    const errorSince = claim.errorSince ?? now;
    const unavailable =
      now.getTime() - errorSince.getTime() >=
      CARD_SETTLEMENT_UNAVAILABLE_AFTER_MS;
    return {
      state: claim.state,
      attempts: claim.attempts,
      installments: null,
      anticipationFeeCents: null,
      releasedOn: null,
      nextCheckAt: new Date(
        now.getTime() + cardSettlementErrorDelayMs(errorSince, now),
      ),
      lastCheckedAt: null,
      lastErrorCode: code,
      errorSince,
      alert:
        unavailable && options.alertsEnabled
          ? {
              reason: "CHECK_UNAVAILABLE",
              expectedReleaseOn: claim.expectedReleaseOn,
            }
          : null,
      shortfallAlert: null,
      scheduleRecipientCheck: false,
      fees: null,
      feeRead: null,
    };
  }

  /**
   * The couple receivable below the promised gift, once its amounts are
   * final: on the first ANTICIPATED or RELEASED read (an anticipated charge
   * later released is not alerted twice). Independent of the platform fee
   * measurement and of CARD_SETTLEMENT_ALERTS_ENABLED, which guards the
   * anticipation classifier: these amounts are final, not a classification.
   */
  function shortfallAlert(
    claim: CardSettlementClaim,
    result: CardSettlementClassification,
  ): CardSettlementShortfallAlert | null {
    if (
      (result.kind !== "ANTICIPATED" && result.kind !== "RELEASED") ||
      claim.state === "ANTICIPATED" ||
      claim.state === "RELEASED" ||
      result.coupleNetCents >= claim.recipientNetCents
    )
      return null;
    return {
      promisedCents: claim.recipientNetCents,
      netCents: result.coupleNetCents,
      shortfallCents: claim.recipientNetCents - result.coupleNetCents,
      anticipationFeeCents: result.anticipationFeeCents,
      impliedAnticipationDays: impliedAnticipationDays(result.installments),
      predictedAnticipationDays: claim.predictedAnticipationDays,
    };
  }

  function outcome(
    claim: CardSettlementClaim,
    result: CardSettlementClassification,
    now: Date,
  ): CardSettlementWrite {
    if (result.kind === "UNRECOGNIZED")
      return failure(claim, "PAYABLES_UNRECOGNIZED", now);
    const denied =
      result.kind === "NOT_ANTICIPATED" && claim.state !== "NOT_ANTICIPATED";
    return {
      state: result.kind === "DELAYED" ? "SCHEDULED" : result.kind,
      attempts: claim.attempts + 1,
      installments: result.installments,
      anticipationFeeCents: result.anticipationFeeCents,
      releasedOn: result.kind === "RELEASED" ? result.releasedOn : null,
      nextCheckAt: result.kind === "RELEASED" ? null : result.nextCheckAt,
      lastCheckedAt: now,
      lastErrorCode: null,
      errorSince: null,
      alert:
        denied && options.alertsEnabled
          ? {
              reason: "PAYABLE_NOT_ANTICIPATED",
              expectedReleaseOn: claim.expectedReleaseOn,
              latestPaymentOn: result.latestPaymentOn,
            }
          : null,
      shortfallAlert: shortfallAlert(claim, result),
      scheduleRecipientCheck: denied,
      fees: null,
      feeRead: null,
    };
  }

  let unsetReported = false;
  type Measurement =
    | { kind: "skipped"; events: CardSettlementFeeEvent[] }
    | {
        kind: "measured";
        fees: CardSettlementFees;
        events: CardSettlementFeeEvent[];
      }
    | { kind: "failed"; reason: CardSettlementFeeReadFailure };

  /**
   * Reads the platform payables of the charge once the amounts are final:
   * the first ANTICIPATED or RELEASED read of a charge that was not denied
   * anticipation. Never changes the release state.
   */
  async function measureFees(
    claim: CardSettlementClaim,
    result: CardSettlementClassification,
  ): Promise<Measurement> {
    const skipped: Measurement = { kind: "skipped", events: [] };
    if (
      claim.feesObserved ||
      claim.state === "NOT_ANTICIPATED" ||
      (result.kind !== "ANTICIPATED" && result.kind !== "RELEASED")
    )
      return skipped;
    if (!options.platformRecipientId) {
      if (unsetReported) return skipped;
      unsetReported = true;
      return {
        kind: "skipped",
        events: [
          {
            level: "warn",
            event: "card_settlement_fee_read_failed",
            operation: "processNext",
            siteId: claim.siteId,
            paymentId: claim.paymentId,
            errorCode: "PLATFORM_RECIPIENT_UNSET",
            result: "disabled",
          },
        ],
      };
    }
    let platform: ReturnType<typeof summarizePlatformPayables>;
    try {
      platform = summarizePlatformPayables(
        options.platformRecipientId,
        await options.payables.listPayables(options.platformRecipientId, {
          chargeId: claim.chargeReference,
        }),
      );
    } catch (error) {
      const code = providerErrorCode(error);
      return {
        kind: "failed",
        reason:
          code === "PAYABLES_UNRECOGNIZED" || code === "PROVIDER_READ_REJECTED"
            ? code
            : "PROVIDER_READ_UNAVAILABLE",
      };
    }
    if (!platform) return { kind: "failed", reason: "PAYABLES_UNRECOGNIZED" };
    const coupleSplitCents = claim.recipientNetCents + claim.anticipationCents;
    // Partial payables would read as a false shortfall: the platform
    // payables must add up to its whole split, G − C.
    if (
      claim.grossCents !== null &&
      platform.amountCents !== claim.grossCents - coupleSplitCents
    )
      return { kind: "failed", reason: "PAYABLES_INCOMPLETE" };
    const shortfalls = cardSettlementShortfalls({
      coupleNetCents: result.coupleNetCents,
      nominalCents: claim.recipientNetCents,
      platform,
      commissionCents: claim.commissionCents,
    });
    const predictedAnticipationDays =
      claim.predictedAnticipationDays ??
      result.installments.map((_, index) => 30 * (index + 1) - 2);
    const days = {
      anticipationDays: impliedAnticipationDays(result.installments),
      predictedAnticipationDays,
    };
    const base = {
      level: "warn",
      operation: "processNext",
      siteId: claim.siteId,
      paymentId: claim.paymentId,
    } as const;
    const events: CardSettlementFeeEvent[] = [];
    for (const [event, shortfallCents] of [
      ["card_settlement_couple_shortfall", shortfalls.coupleShortfallCents],
      ["card_settlement_platform_shortfall", shortfalls.platformShortfallCents],
    ] as const)
      if (shortfallCents)
        events.push({ ...base, event, shortfallCents, ...days });
    // Legacy orders carry no predicted days, and their 30·i − 2 reference is
    // below the real days: the model would alert on almost every one.
    if (claim.grossCents !== null && claim.predictedAnticipationDays !== null) {
      const modelledCents = modelCardSettlementNets(
        claim.grossCents,
        coupleSplitCents,
        claim.predictedAnticipationDays,
      ).platformAnticipationCents;
      if (platform.anticipationFeeCents > modelledCents)
        events.push({
          ...base,
          event: "card_settlement_platform_anticipation_above_model",
          modelledCents,
          measuredCents: platform.anticipationFeeCents,
          predictedAnticipationDays,
        });
    }
    return {
      kind: "measured",
      fees: {
        coupleFeeCents: result.coupleFeeCents,
        coupleNetCents: result.coupleNetCents,
        platformAmountCents: platform.amountCents,
        platformFeeCents: platform.feeCents,
        platformAnticipationFeeCents: platform.anticipationFeeCents,
        predictedAnticipationDays: claim.predictedAnticipationDays,
      },
      events,
    };
  }

  /**
   * measureFees never throws into the state check: an unexpected error is a
   * failed fee read (reported and retried), and the state read stands.
   */
  async function safeMeasureFees(
    claim: CardSettlementClaim,
    result: CardSettlementClassification,
  ): Promise<Measurement> {
    try {
      return await measureFees(claim, result);
    } catch {
      return { kind: "failed", reason: "PAYABLES_UNRECOGNIZED" };
    }
  }

  /**
   * The fee write of a measurement and its events. Only measurement-only
   * retries (`fromRetry`) spend the retry budget; a normal check that fails
   * schedules a retry while budget remains and stays quiet once it is spent.
   */
  function feeOutcome(
    claim: CardSettlementClaim,
    measurement: Measurement,
    now: Date,
    fromRetry: boolean,
  ): CardSettlementFeeWrite & { events: CardSettlementFeeEvent[] } {
    if (measurement.kind === "measured")
      return {
        fees: measurement.fees,
        feeRead: null,
        events: measurement.events,
      };
    if (measurement.kind === "skipped")
      return { fees: null, feeRead: null, events: measurement.events };
    if (!fromRetry && claim.feeReadAttempts >= CARD_SETTLEMENT_FEE_READ_RETRIES)
      return { fees: null, feeRead: null, events: [] };
    const attempts = claim.feeReadAttempts + (fromRetry ? 1 : 0);
    const retry = attempts < CARD_SETTLEMENT_FEE_READ_RETRIES;
    return {
      fees: null,
      feeRead: {
        attempts,
        retryAt: retry ? new Date(now.getTime() + FEE_RETRY_DELAY_MS) : null,
      },
      events: [
        {
          level: "warn",
          event: "card_settlement_fee_read_failed",
          operation: "processNext",
          siteId: claim.siteId,
          paymentId: claim.paymentId,
          errorCode: measurement.reason,
          result: retry ? "retry_scheduled" : "exhausted",
          count: attempts,
        },
      ],
    };
  }

  function report(events: CardSettlementFeeEvent[]) {
    for (const event of events)
      try {
        (options.observeFees ?? logObservabilityEvent)(event);
      } catch {
        /* Logging never changes the check. */
      }
  }

  /** A measurement-only read: the release state is never written. */
  async function retryFees(
    claim: CardSettlementClaim,
  ): Promise<{ kind: "OBSERVED" | "UNRESOLVED" }> {
    let measurement: Measurement;
    try {
      const payables = await options.payables.listPayables(
        claim.recipientReference,
        { chargeId: claim.chargeReference },
      );
      const result = classifyCardSettlement(claim, payables, options.now());
      // Not final yet (late or unrecognized): try again. A denial or a
      // charge measured meanwhile is skipped by measureFees.
      measurement =
        result.kind === "UNRECOGNIZED" || result.kind === "DELAYED"
          ? { kind: "failed", reason: "PAYABLES_UNRECOGNIZED" }
          : await safeMeasureFees(claim, result);
    } catch (error) {
      const code = providerErrorCode(error);
      measurement = {
        kind: "failed",
        reason:
          code === "PAYABLES_UNRECOGNIZED" || code === "PROVIDER_READ_REJECTED"
            ? code
            : "PROVIDER_READ_UNAVAILABLE",
      };
    }
    const { events, ...outcome } = feeOutcome(
      claim,
      measurement,
      options.now(),
      true,
    );
    // A skipped retry has nothing left to measure: clear it, or the row
    // stays due and is claimed again on every cycle.
    const write: CardSettlementFeeWrite =
      measurement.kind === "skipped"
        ? {
            fees: null,
            feeRead: { attempts: claim.feeReadAttempts, retryAt: null },
          }
        : outcome;
    try {
      if (!(await store.writeFees(claim, write, options.now())))
        return { kind: "UNRESOLVED" };
    } catch {
      return { kind: "UNRESOLVED" };
    }
    report(events);
    return { kind: "OBSERVED" };
  }

  return {
    async processNext() {
      const now = options.now();
      if (gate.isIdle(now)) return { kind: "IDLE" };
      let claim: CardSettlementClaim | null;
      try {
        claim = await store.claimNext(now);
      } catch {
        return { kind: "CLAIM_FAILED" };
      }
      if (!claim) return { kind: "IDLE" };
      if (!claim.checkDue) return retryFees(claim);
      let write: CardSettlementWrite;
      let feeEvents: CardSettlementFeeEvent[] = [];
      try {
        const payables = await options.payables.listPayables(
          claim.recipientReference,
          { chargeId: claim.chargeReference },
        );
        const result = classifyCardSettlement(claim, payables, options.now());
        write = outcome(claim, result, options.now());
        if (write.lastErrorCode === null) {
          const { events, ...fees } = feeOutcome(
            claim,
            await safeMeasureFees(claim, result),
            options.now(),
            false,
          );
          write = { ...write, ...fees };
          feeEvents = events;
        }
      } catch (error) {
        write = failure(claim, providerErrorCode(error), options.now());
      }
      try {
        if (!(await store.write(claim, write, options.now())))
          return { kind: "UNRESOLVED" };
      } catch {
        return { kind: "UNRESOLVED" };
      }
      reportCheckOutcome(
        options.observe ?? logObservabilityEvent,
        "card_settlement_check",
        claim.siteId,
        write.state,
        write.lastErrorCode,
      );
      report(feeEvents);
      if (write.scheduleRecipientCheck) options.onRecipientCheckScheduled?.();
      return { kind: "OBSERVED" };
    },
    nextDueAt: () => gate.nextDueAt(),
    markDue: () => gate.markDue(),
  };
}
