import { randomUUID } from "node:crypto";
import type { DatabaseConnection } from "@entrelacos/database";
import {
  receivingAccount,
  receivingAnticipationCheck,
} from "@entrelacos/database/schema";
import { sql } from "drizzle-orm";
import { insertFinancialOperatorAlert } from "./financialOperatorAlertRepository";
import {
  type CheckOutcomeEvent,
  createDueGate,
  readFinancialWorkDueAt,
  reportCheckOutcome,
  type ScheduledQueueProcessor,
  SETTLEMENT_CHECK_LEASE_MS,
} from "./financialWorkSchedule";
import { logObservabilityEvent } from "./observability";
import type {
  PagarmeAutomaticAnticipation,
  PagarmeRecipientClient,
} from "./pagarmeRecipientClient";

type Environment = "sandbox" | "live";
type Executor = Pick<DatabaseConnection["db"], "execute">;
type Database = Pick<DatabaseConnection["db"], "execute" | "transaction">;

export type RecipientAnticipationCheckState =
  | "UNVERIFIED"
  | "CONFIRMED"
  | "MISMATCH";

const HOUR_MS = 3_600_000;
/** Retries of our own PATCH (and of failed reads): 1 h, 6 h, then 24 h. */
const RETRY_DELAYS_MS = [HOUR_MS, 6 * HOUR_MS, 24 * HOUR_MS] as const;
/** First check after a recipient is created or reconciled. */
export const RECIPIENT_CHECK_AFTER_CREATE_MS = 5 * 60_000;

/**
 * Expected setting: enabled, type 1025, delay 1 ("D+1 (2 dias)" in the
 * dashboard) and 100% of the volume (or no volume sent).
 */
export function anticipationSettingsMatch(
  settings: PagarmeAutomaticAnticipation | null | undefined,
): boolean {
  return (
    !!settings &&
    settings.enabled === true &&
    settings.type === "1025" &&
    settings.delay === 1 &&
    (settings.volumePercentage === null || settings.volumePercentage === 100)
  );
}

function retryDelayMs(attempts: number): number {
  return RETRY_DELAYS_MS[Math.min(attempts, RETRY_DELAYS_MS.length) - 1] ?? 0;
}

export interface RecipientAnticipationCheckClaim {
  accountId: string;
  siteId: string;
  environment: Environment;
  recipientReference: string;
  state: RecipientAnticipationCheckState;
  reapplyAllowed: boolean;
  attempts: number;
  leaseOwner: string;
}

export interface RecipientAnticipationCheckWrite {
  state: RecipientAnticipationCheckState;
  reapplyAllowed: boolean;
  /** Null keeps the stored observation (a failed read). */
  observed: PagarmeAutomaticAnticipation | null;
  attempts: number;
  nextCheckAt: Date | null;
  lastCheckedAt: Date | null;
  lastErrorCode: string | null;
  alert: { reason: "RECIPIENT_SETTINGS_MISMATCH" } | null;
}

export interface RecipientAnticipationCheckStore {
  claimNext(now: Date): Promise<RecipientAnticipationCheckClaim | null>;
  write(
    claim: RecipientAnticipationCheckClaim,
    write: RecipientAnticipationCheckWrite,
    now: Date,
  ): Promise<boolean>;
  nextDueAt(): Promise<number | null>;
}

/**
 * After a recipient create or reconciliation: (re)starts the check 5 minutes
 * later. `reapplyAllowed` is true only when our own PATCH failed (D6).
 */
export async function scheduleRecipientAnticipationCheckAfterCreate(
  executor: Executor,
  input: {
    siteId: string;
    accountId: string;
    environment: Environment;
    recipientReference: string;
    reapplyAllowed: boolean;
    at: Date;
  },
): Promise<void> {
  const due = new Date(
    input.at.getTime() + RECIPIENT_CHECK_AFTER_CREATE_MS,
  ).toISOString();
  await executor.execute(sql`INSERT INTO ${receivingAnticipationCheck} (account_id, site_id, environment,
      recipient_reference, state, reapply_allowed, attempts, next_check_at)
    VALUES (${input.accountId}, ${input.siteId}, ${input.environment}, ${input.recipientReference}, 'UNVERIFIED',
      ${input.reapplyAllowed}, 0, ${due}::timestamptz)
    ON CONFLICT (account_id) DO UPDATE SET recipient_reference = EXCLUDED.recipient_reference, state = 'UNVERIFIED',
      reapply_allowed = EXCLUDED.reapply_allowed, attempts = 0, next_check_at = EXCLUDED.next_check_at,
      last_error_code = NULL
    WHERE ${receivingAnticipationCheck}.site_id = EXCLUDED.site_id
      AND ${receivingAnticipationCheck}.environment = EXCLUDED.environment`);
}

/**
 * Makes the account's check due now (`recipient.updated`, or a card charge
 * that was not anticipated). Never changes `reapply_allowed`: a settings
 * change seen this way only alerts. Inserts the row of a Pagar.me account
 * that has none yet.
 */
export async function scheduleRecipientAnticipationCheckNow(
  executor: Executor,
  input: {
    siteId: string;
    accountId: string;
    environment: Environment;
    recipientReference?: string;
    at: Date;
  },
): Promise<void> {
  const reference = input.recipientReference ?? null;
  await executor.execute(sql`INSERT INTO ${receivingAnticipationCheck} (account_id, site_id, environment,
      recipient_reference, next_check_at)
    SELECT a.id, a.site_id, a.environment, COALESCE(${reference}::text, a.recipient_reference), ${input.at.toISOString()}::timestamptz
    FROM ${receivingAccount} a
    WHERE a.id = ${input.accountId} AND a.site_id = ${input.siteId} AND a.environment = ${input.environment}
      AND a.provider = 'PAGARME' AND COALESCE(${reference}::text, a.recipient_reference) IS NOT NULL
    ON CONFLICT (account_id) DO UPDATE SET next_check_at = EXCLUDED.next_check_at
    WHERE ${receivingAnticipationCheck}.site_id = EXCLUDED.site_id
      AND ${receivingAnticipationCheck}.environment = EXCLUDED.environment`);
}

export function createRecipientAnticipationCheckStore(
  db: Database,
  options: { environment: Environment; instanceId: string },
): RecipientAnticipationCheckStore {
  const environment = options.environment;
  return {
    async claimNext(now) {
      const at = now.toISOString();
      const owner = `${options.instanceId}:${randomUUID()}`;
      const result = await db.execute(sql`UPDATE ${receivingAnticipationCheck} r
        SET lease_owner = ${owner},
          lease_expires_at = ${at}::timestamptz + make_interval(secs => ${SETTLEMENT_CHECK_LEASE_MS / 1000})
        WHERE r.account_id = (
          SELECT c.account_id FROM ${receivingAnticipationCheck} c
          WHERE c.environment = ${environment} AND c.next_check_at IS NOT NULL AND c.next_check_at <= ${at}::timestamptz
            AND (c.lease_expires_at IS NULL OR c.lease_expires_at <= ${at}::timestamptz)
          ORDER BY c.next_check_at, c.account_id
          LIMIT 1 FOR UPDATE SKIP LOCKED)
        RETURNING r.account_id AS "accountId", r.site_id AS "siteId", r.recipient_reference AS "recipientReference",
          r.state, r.reapply_allowed AS "reapplyAllowed", r.attempts`);
      const row = result.rows[0];
      if (!row) return null;
      return {
        accountId: String(row.accountId),
        siteId: String(row.siteId),
        environment,
        recipientReference: String(row.recipientReference),
        state: String(row.state) as RecipientAnticipationCheckState,
        reapplyAllowed: row.reapplyAllowed === true,
        attempts: Number(row.attempts),
        leaseOwner: owner,
      };
    },
    async write(claim, write) {
      return db.transaction(async (tx) => {
        const updated =
          await tx.execute(sql`UPDATE ${receivingAnticipationCheck}
          SET state = ${write.state}, reapply_allowed = ${write.reapplyAllowed},
            observed = COALESCE(${write.observed === null ? null : JSON.stringify(write.observed)}::jsonb, observed),
            attempts = ${write.attempts},
            next_check_at = ${write.nextCheckAt?.toISOString() ?? null}::timestamptz,
            last_checked_at = COALESCE(${write.lastCheckedAt?.toISOString() ?? null}::timestamptz, last_checked_at),
            last_error_code = ${write.lastErrorCode}, lease_owner = NULL, lease_expires_at = NULL
          WHERE account_id = ${claim.accountId} AND lease_owner = ${claim.leaseOwner} RETURNING account_id`);
        if (updated.rows.length !== 1) return false;
        if (write.alert) {
          const observed = write.observed;
          await insertFinancialOperatorAlert(tx, {
            kind: "ANTICIPATION_DENIED",
            severity: "critical",
            environment: claim.environment,
            siteId: claim.siteId,
            accountId: claim.accountId,
            paymentReference: claim.recipientReference,
            details: {
              reason: write.alert.reason,
              enabled: observed?.enabled ?? null,
              type: observed?.type ?? null,
              delay: observed?.delay ?? null,
              volumePercentage: observed?.volumePercentage ?? null,
            },
          });
        }
        return true;
      });
    },
    nextDueAt() {
      return readFinancialWorkDueAt(
        db,
        sql`GREATEST(r.next_check_at, COALESCE(r.lease_expires_at, r.next_check_at))`,
        sql`FROM ${receivingAnticipationCheck} r WHERE r.next_check_at IS NOT NULL AND r.environment = ${environment}`,
      );
    },
  };
}

export interface RecipientAnticipationCheckProcessorOptions {
  store: RecipientAnticipationCheckStore;
  recipients: Pick<
    PagarmeRecipientClient,
    "getRecipient" | "applyAutomaticAnticipation"
  >;
  /** CARD_SETTLEMENT_ALERTS_ENABLED: off records states but opens no alert. */
  alertsEnabled: boolean;
  now(): Date;
  /** Receives PII-free outcomes; defaults to the structured log. */
  observe?(event: CheckOutcomeEvent): void;
}

/**
 * Reads one due recipient's automatic anticipation settings per call. A
 * divergence re-sends our PATCH only when our own PATCH had failed
 * (`reapply_allowed`), retried at 1 h, 6 h and 24 h; otherwise, or once those
 * retries are spent, it is a MISMATCH for an operator and nothing is sent.
 */
export function createRecipientAnticipationCheckProcessor(
  options: RecipientAnticipationCheckProcessorOptions,
): ScheduledQueueProcessor {
  const { store, recipients } = options;
  const gate = createDueGate(() => store.nextDueAt());

  async function read(reference: string) {
    return (
      (await recipients.getRecipient(reference)).automaticAnticipation ?? null
    );
  }

  async function decide(
    claim: RecipientAnticipationCheckClaim,
    now: () => Date,
  ): Promise<RecipientAnticipationCheckWrite> {
    let observed: PagarmeAutomaticAnticipation | null;
    try {
      observed = await read(claim.recipientReference);
    } catch {
      const attempts = claim.attempts + 1;
      return {
        state: claim.state,
        reapplyAllowed: claim.reapplyAllowed,
        observed: null,
        attempts,
        nextCheckAt: new Date(now().getTime() + retryDelayMs(attempts)),
        lastCheckedAt: null,
        lastErrorCode: "PROVIDER_READ_UNAVAILABLE",
        alert: null,
      };
    }
    const confirmed = (settings: PagarmeAutomaticAnticipation | null) => ({
      state: "CONFIRMED" as const,
      // Our setting is in place: a later change is deliberate (D6).
      reapplyAllowed: false,
      observed: settings,
      attempts: 0,
      nextCheckAt: null,
      lastCheckedAt: now(),
      lastErrorCode: null,
      alert: null,
    });
    const mismatch = (settings: PagarmeAutomaticAnticipation | null) => ({
      state: "MISMATCH" as const,
      reapplyAllowed: false,
      observed: settings,
      attempts: claim.attempts + 1,
      nextCheckAt: null,
      lastCheckedAt: now(),
      lastErrorCode: "ANTICIPATION_SETTINGS_MISMATCH",
      alert: options.alertsEnabled
        ? { reason: "RECIPIENT_SETTINGS_MISMATCH" as const }
        : null,
    });
    if (anticipationSettingsMatch(observed)) return confirmed(observed);
    if (!claim.reapplyAllowed) return mismatch(observed);
    // Our own PATCH failed earlier: send it again, then read again.
    let latest = observed;
    if (
      await recipients.applyAutomaticAnticipation(
        claim.recipientReference,
        claim.accountId,
      )
    ) {
      try {
        latest = await read(claim.recipientReference);
      } catch {
        /* Unconfirmed: retried below. */
      }
      if (anticipationSettingsMatch(latest)) return confirmed(latest);
    }
    const attempts = claim.attempts + 1;
    if (attempts > RETRY_DELAYS_MS.length) return mismatch(latest);
    return {
      state: "UNVERIFIED",
      reapplyAllowed: true,
      observed: latest,
      attempts,
      nextCheckAt: new Date(now().getTime() + retryDelayMs(attempts)),
      lastCheckedAt: now(),
      lastErrorCode: "ANTICIPATION_REAPPLY_PENDING",
      alert: null,
    };
  }

  return {
    async processNext() {
      const at = options.now();
      if (gate.isIdle(at)) return { kind: "IDLE" };
      let claim: RecipientAnticipationCheckClaim | null;
      try {
        claim = await store.claimNext(at);
      } catch {
        return { kind: "CLAIM_FAILED" };
      }
      if (!claim) return { kind: "IDLE" };
      try {
        const write = await decide(claim, options.now);
        if (!(await store.write(claim, write, options.now())))
          return { kind: "UNRESOLVED" };
        reportCheckOutcome(
          options.observe ?? logObservabilityEvent,
          "recipient_anticipation_check",
          claim.siteId,
          write.state,
          write.lastErrorCode,
        );
      } catch {
        return { kind: "UNRESOLVED" };
      }
      return { kind: "OBSERVED" };
    },
    nextDueAt: () => gate.nextDueAt(),
    markDue: () => gate.markDue(),
  };
}
