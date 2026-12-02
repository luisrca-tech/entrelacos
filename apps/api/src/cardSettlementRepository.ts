import { randomUUID } from "node:crypto";
import type { DatabaseConnection } from "@entrelacos/database";
import {
  giftCardSettlement,
  giftPaymentRecord,
} from "@entrelacos/database/schema";
import { sql } from "drizzle-orm";
import {
  CARD_SETTLEMENT_UNAVAILABLE_AFTER_MS,
  type CardSettlementInstallment,
  type CardSettlementState,
  cardSettlementErrorDelayMs,
  classifyCardSettlement,
  expectedCardReleaseOn,
  firstCardSettlementCheckAt,
} from "./cardSettlementCheck";
import { insertFinancialOperatorAlert } from "./financialOperatorAlertRepository";
import {
  createDueGate,
  readFinancialWorkDueAt,
  type ScheduledQueueProcessor,
  SETTLEMENT_CHECK_LEASE_MS,
} from "./financialWorkSchedule";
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
  errorSince: Date | null;
  leaseOwner: string;
}

export type CardSettlementAlertReason =
  | "PAYABLE_NOT_ANTICIPATED"
  | "CHECK_UNAVAILABLE";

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
  scheduleRecipientCheck: boolean;
}

export interface CardSettlementStore {
  claimNext(now: Date): Promise<CardSettlementClaim | null>;
  /** False when the lease was lost: nothing was written. */
  write(
    claim: CardSettlementClaim,
    write: CardSettlementWrite,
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

function civilDate(value: unknown): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    throw new Error("Card settlement row is invalid");
  return value;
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
          WHERE c.environment = ${environment} AND c.next_check_at IS NOT NULL AND c.next_check_at <= ${at}::timestamptz
            AND (c.lease_expires_at IS NULL OR c.lease_expires_at <= ${at}::timestamptz)
          ORDER BY c.next_check_at, c.id
          LIMIT 1 FOR UPDATE SKIP LOCKED)
          AND p.id = s.payment_id AND p.site_id = s.site_id AND p.account_id = s.account_id
          AND p.environment = s.environment
        RETURNING s.id, s.site_id AS "siteId", s.account_id AS "accountId", s.environment,
          s.payment_id AS "paymentId", s.charge_reference AS "chargeReference",
          s.recipient_reference AS "recipientReference", s.state,
          s.expected_release_on::text AS "expectedReleaseOn", s.attempts, s.error_since AS "errorSince",
          p.recipient_net_cents AS "recipientNetCents", COALESCE(p.anticipation_cents, 0) AS "anticipationCents"`);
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
    nextDueAt() {
      // One MIN over the partial index; a leased row is due when its lease ends.
      return readFinancialWorkDueAt(
        db,
        sql`GREATEST(s.next_check_at, COALESCE(s.lease_expires_at, s.next_check_at))`,
        sql`FROM ${giftCardSettlement} s WHERE s.next_check_at IS NOT NULL AND s.environment = ${environment}`,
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
  /** CARD_SETTLEMENT_ALERTS_ENABLED: off records states but opens no alert. */
  alertsEnabled: boolean;
  now(): Date;
  /** Called after a denial scheduled the recipient settings check. */
  onRecipientCheckScheduled?(): void;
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
      scheduleRecipientCheck: false,
    };
  }

  function outcome(
    claim: CardSettlementClaim,
    payables: Awaited<
      ReturnType<CardSettlementProcessorOptions["payables"]["listPayables"]>
    >,
    now: Date,
  ): CardSettlementWrite {
    const result = classifyCardSettlement(claim, payables, now);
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
      scheduleRecipientCheck: denied,
    };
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
      let write: CardSettlementWrite;
      try {
        const payables = await options.payables.listPayables(
          claim.recipientReference,
          { chargeId: claim.chargeReference },
        );
        write = outcome(claim, payables, options.now());
      } catch (error) {
        write = failure(claim, providerErrorCode(error), options.now());
      }
      try {
        if (!(await store.write(claim, write, options.now())))
          return { kind: "UNRESOLVED" };
      } catch {
        return { kind: "UNRESOLVED" };
      }
      if (write.scheduleRecipientCheck) options.onRecipientCheckScheduled?.();
      return { kind: "OBSERVED" };
    },
    nextDueAt: () => gate.nextDueAt(),
    markDue: () => gate.markDue(),
  };
}
