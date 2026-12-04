import { randomUUID } from "node:crypto";
import type { DatabaseConnection } from "@entrelacos/database";
import {
  receivingBankAccountChange,
  receivingDestination,
} from "@entrelacos/database/schema";
import { sql } from "drizzle-orm";
import { LEDGER_BALANCE_GAP_ALERT_PREFIX } from "./financialOperatorAlertRepository";
import {
  type ProviderDefaultBankAccount,
  ReceivingBankAccountChangeError,
  type ReceivingBankAccountChangeRepository,
  type ReceivingBankAccountState,
} from "./receivingBankAccountChange";

type Database = DatabaseConnection["db"];
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Executor = Database | Transaction;

const bankStates = ["UNVERIFIED", "PENDING", "VERIFIED", "REJECTED"] as const;

function unavailable(): never {
  throw new ReceivingBankAccountChangeError(
    503,
    "BANK_ACCOUNT_CHANGE_UNAVAILABLE",
  );
}
function text(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) return unavailable();
  return value;
}

/**
 * Pagar.me does not document what a bank account change does to a transfer
 * in flight, so any withdrawal that is not settled blocks it: an intent still
 * holding balance or not final, a withdrawal operation not final, a reviewed
 * withdrawal request still open, or an open "withdrawal unresolved" alert
 * (not a ledger gap, which is about balances, not a transfer).
 */
function inFlightWithdrawal(siteId: string, mode: "sandbox" | "live") {
  return sql`(EXISTS(SELECT 1 FROM withdrawal_intent w WHERE w.site_id=${siteId} AND w.environment=${mode} AND (w.reservation_state='HELD' OR w.state IN ('REQUESTED','AWAITING_AUTHORIZATION','PROCESSING','UNKNOWN')))
    OR EXISTS(SELECT 1 FROM financial_operation o WHERE o.site_id=${siteId} AND o.environment=${mode} AND o.kind='WITHDRAWAL' AND o.state NOT IN ('SUCCEEDED','FAILED','CANCELLED'))
    OR EXISTS(SELECT 1 FROM withdrawal_request r WHERE r.site_id=${siteId} AND r.environment=${mode} AND r.state='OPEN' AND r.expires_at > clock_timestamp())
    OR EXISTS(SELECT 1 FROM financial_operator_alert al WHERE al.site_id=${siteId} AND al.environment=${mode} AND al.kind='WITHDRAWAL_UNRESOLVED' AND al.resolved_at IS NULL AND (al.payment_reference IS NULL OR al.payment_reference NOT LIKE ${`${LEDGER_BALANCE_GAP_ALERT_PREFIX}%`})))`;
}

/**
 * Whether a withdrawal to this destination version completed: its account has
 * received a payout, so a new one needs no confirmation of the account.
 */
function paidOut(scope: {
  siteId: unknown;
  accountId: unknown;
  environment: unknown;
  destinationVersion: unknown;
}) {
  return sql`EXISTS(SELECT 1 FROM withdrawal_intent w WHERE w.site_id=${scope.siteId} AND w.account_id=${scope.accountId} AND w.environment=${scope.environment} AND w.destination_version=${scope.destinationVersion} AND w.state='COMPLETED')`;
}

/** The withdrawal service's `destinationPaidOut` port. */
export async function readDestinationPaidOut(
  db: Database,
  scope: {
    siteId: string;
    accountId: string;
    environment: "sandbox" | "live";
    destinationVersion: number;
  },
): Promise<boolean> {
  const result = await db.execute(sql`SELECT ${paidOut(scope)} AS "paidOut"`);
  const value = result.rows[0]?.paidOut;
  if (typeof value !== "boolean") return unavailable();
  return value;
}

export function createReceivingBankAccountChangeRepository(
  db: Database,
  options: { mode: "sandbox" | "live" },
): ReceivingBankAccountChangeRepository {
  const mode = options.mode;
  if (mode !== "sandbox" && mode !== "live") return unavailable();

  async function load(
    executor: Executor,
    siteId: string,
  ): Promise<ReceivingBankAccountState | null> {
    const accounts = await executor.execute(
      sql`SELECT a.id AS "accountId",a.recipient_reference AS "recipientReference",a.operator_user_id AS "operatorUserId",h.holder_user_id AS "holderUserId",u.name AS "holderName",${inFlightWithdrawal(siteId, mode)} AS "blocked" FROM receiving_account a LEFT JOIN receiving_setup_holder h ON h.site_id=a.site_id AND h.environment=${mode} LEFT JOIN "user" u ON u.id=h.holder_user_id WHERE a.site_id=${siteId} AND a.environment=${mode} AND a.provider='PAGARME' AND a.is_current=true AND a.recipient_reference IS NOT NULL LIMIT 2`,
    );
    if (accounts.rows.length === 0) return null;
    if (accounts.rows.length !== 1) return unavailable();
    const account = accounts.rows[0];
    const accountId = text(account.accountId);
    const destinations = await executor.execute(
      sql`SELECT d.id,d.version,d.bank_reference AS "bankReference",d.masked_descriptor AS "maskedDescriptor",d.bank_state AS "bankState",${paidOut({ siteId: sql`d.site_id`, accountId: sql`d.account_id`, environment: sql`d.environment`, destinationVersion: sql`d.version` })} AS "paidOut" FROM ${receivingDestination} d WHERE d.site_id=${siteId} AND d.account_id=${accountId} AND d.environment=${mode} AND d.is_current=true LIMIT 2`,
    );
    if (destinations.rows.length > 1) return unavailable();
    const row = destinations.rows[0];
    if (
      row &&
      (!Number.isSafeInteger(row.version) ||
        (row.version as number) < 1 ||
        !(bankStates as readonly unknown[]).includes(row.bankState) ||
        (row.maskedDescriptor !== null &&
          typeof row.maskedDescriptor !== "string") ||
        typeof row.paidOut !== "boolean")
    )
      return unavailable();
    if (typeof account.blocked !== "boolean") return unavailable();
    return Object.freeze({
      siteId,
      accountId,
      environment: mode,
      recipientReference: text(account.recipientReference),
      operatorUserId: text(account.operatorUserId),
      holderUserId:
        account.holderUserId === null ? null : text(account.holderUserId),
      holderName:
        typeof account.holderName === "string" && account.holderName.trim()
          ? account.holderName.trim().slice(0, 256)
          : null,
      destination: row
        ? Object.freeze({
            id: text(row.id),
            version: row.version as number,
            bankReference: text(row.bankReference),
            maskedDescriptor: row.maskedDescriptor as string | null,
            bankState: row.bankState as (typeof bankStates)[number],
            paidOut: row.paidOut as boolean,
          })
        : null,
      changeBlock: account.blocked ? "WITHDRAWAL_IN_FLIGHT" : null,
    });
  }

  /** The same row lock the withdrawal dispatch guard holds through its POST. */
  async function lockSite(tx: Transaction, siteId: string) {
    const locked = await tx.execute(
      sql`SELECT id FROM site WHERE id=${siteId} FOR UPDATE`,
    );
    if (locked.rows.length !== 1) return unavailable();
  }

  /**
   * Demotes the current version (never otherwise changed), inserts the next
   * one as current and writes the audit row. Bank state starts PENDING, as a
   * destination selected at recipient creation does; the verification that
   * follows maps the recipient status onto it with the creation rules.
   */
  async function record(
    tx: Transaction,
    state: ReceivingBankAccountState,
    provider: ProviderDefaultBankAccount,
    actorUserId: string | null,
  ): Promise<ReceivingBankAccountState> {
    const previous = state.destination;
    const version = (previous?.version ?? 0) + 1;
    const destinationId = randomUUID();
    if (previous) {
      const demoted = await tx.execute(
        sql`UPDATE ${receivingDestination} SET is_current=false WHERE id=${previous.id} AND site_id=${state.siteId} AND account_id=${state.accountId} AND environment=${mode} AND version=${previous.version} AND is_current=true RETURNING id`,
      );
      if (demoted.rows.length !== 1) return unavailable();
    }
    await tx.insert(receivingDestination).values({
      id: destinationId,
      siteId: state.siteId,
      accountId: state.accountId,
      environment: mode,
      version,
      bankReference: provider.id,
      maskedDescriptor: provider.maskedAccount,
      bankState: "PENDING",
      isCurrent: true,
    });
    await tx.insert(receivingBankAccountChange).values({
      id: randomUUID(),
      siteId: state.siteId,
      accountId: state.accountId,
      environment: mode,
      source: actorUserId ? "HOLDER_REQUEST" : "PROVIDER_RECONCILE",
      outcome: actorUserId ? "CHANGED" : "RECONCILED",
      actorUserId,
      bankCode: provider.bankCode,
      accountLastDigits: provider.accountLastDigits,
      previousVersion: previous?.version ?? null,
      destinationVersion: version,
      previousMaskedDescriptor: previous?.maskedDescriptor ?? null,
      maskedDescriptor: provider.maskedAccount,
    });
    return Object.freeze({
      ...state,
      destination: Object.freeze({
        id: destinationId,
        version,
        bankReference: provider.id,
        maskedDescriptor: provider.maskedAccount,
        bankState: "PENDING" as const,
        // A new version has received nothing yet.
        paidOut: false,
      }),
    });
  }

  return Object.freeze<ReceivingBankAccountChangeRepository>({
    read: (siteId) => load(db, siteId),
    changeInLock(siteId, actorUserId, dispatch) {
      return db.transaction(async (tx) => {
        await lockSite(tx, siteId);
        const state = await load(tx, siteId);
        if (!state)
          throw new ReceivingBankAccountChangeError(
            409,
            "RECEIVING_ACCOUNT_REQUIRED",
          );
        if (
          state.operatorUserId !== actorUserId ||
          state.holderUserId !== actorUserId
        )
          throw new ReceivingBankAccountChangeError(403, "RECIPIENT_REQUIRED");
        if (state.changeBlock)
          throw new ReceivingBankAccountChangeError(
            409,
            "BANK_ACCOUNT_CHANGE_BLOCKED",
          );
        const provider = await dispatch(state);
        if (provider.id === state.destination?.bankReference) return state;
        return record(tx, state, provider, actorUserId);
      });
    },
    async recordAttempt(attempt) {
      try {
        const state = await load(db, attempt.siteId);
        if (!state) return;
        await db.insert(receivingBankAccountChange).values({
          id: randomUUID(),
          siteId: state.siteId,
          accountId: state.accountId,
          environment: mode,
          source: "HOLDER_REQUEST",
          outcome: attempt.outcome,
          actorUserId: attempt.actorUserId,
          bankCode: attempt.bankCode,
          accountLastDigits: attempt.accountLastDigits,
          previousVersion: state.destination?.version ?? null,
          previousMaskedDescriptor: state.destination?.maskedDescriptor ?? null,
          providerStatus: attempt.providerStatus ?? null,
          errorCode: attempt.errorCode ?? null,
        });
      } catch {
        /* The audit of a refusal never changes its answer. */
      }
    },
    converge(siteId, provider, attribution) {
      return db.transaction(async (tx) => {
        await lockSite(tx, siteId);
        const state = await load(tx, siteId);
        if (!state) return unavailable();
        if (provider.id === state.destination?.bankReference)
          return { changed: false, state };
        const actorUserId =
          attribution &&
          attribution.actorUserId === state.operatorUserId &&
          attribution.actorUserId === state.holderUserId
            ? attribution.actorUserId
            : null;
        return {
          changed: true,
          state: await record(tx, state, provider, actorUserId),
        };
      });
    },
  });
}
