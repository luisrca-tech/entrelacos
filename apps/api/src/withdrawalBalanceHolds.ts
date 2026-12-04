import { type SQL, sql } from "drizzle-orm";
import { databaseTimestampEpochMicroseconds } from "./databaseTimestamp";

/**
 * The one rule for what an observed Pagar.me balance still has to cover.
 *
 * Pagar.me debits the recipient balance when a transfer is CREATED, so the
 * balance it reports already excludes every withdrawal whose transfer exists.
 * Taking such a hold off that balance again counts the same money twice
 * (a R$ 16,30 balance with a R$ 10,00 transfer in flight refused R$ 8,00).
 *
 * A held withdrawal is left out of the subtraction only when the balance is
 * known to reflect it:
 * - it is PROCESSING with a provider transfer reference (the transfer was
 *   created at Pagar.me), and
 * - that reference was written (`updated_at`) no later than the balance
 *   observation: a transfer recorded after it may not be in that balance yet.
 *
 * Every other hold is still subtracted:
 * - REQUESTED and AWAITING_AUTHORIZATION never reached Pagar.me;
 * - PROCESSING without a reference is armed for dispatch, and the transfer
 *   may or may not exist yet;
 * - UNKNOWN, even with a reference, is conservative on purpose: whether the
 *   transfer exists (or was reversed) is exactly what is unknown. UNKNOWN
 *   operations also block new withdrawals through the unresolved-events gate.
 *
 * The observation is stamped when the balance request started, so a
 * reference recorded while it was in flight stays outstanding. `updated_at`
 * comes from the database clock and the observation from the application
 * clock: skew moves that boundary by the skew. Money cannot leave twice
 * either way: dispatch holds the account lock through the provider call and
 * re-checks the budget against a balance read after that lock, and Pagar.me
 * refuses a transfer above its balance.
 *
 * `withdrawalHoldOutsideBalanceSql` is the SQL twin (alias `w`); a database
 * test keeps both deciding every row the same way.
 */
export interface WithdrawalBalanceHold {
  readonly state?: unknown;
  readonly reservationState?: unknown;
  readonly providerReference?: unknown;
  /** Stored `updated_at`: when the current state and reference were written. */
  readonly updatedAt?: unknown;
}

const heldStates = [
  "REQUESTED",
  "AWAITING_AUTHORIZATION",
  "PROCESSING",
  "UNKNOWN",
] as const;

/** True while `hold` still has to be taken off a balance observed then. */
export function withdrawalHoldOutsideBalance(
  hold: WithdrawalBalanceHold,
  balanceObservedAt: Date,
): boolean {
  if (
    hold.reservationState !== "HELD" ||
    !(heldStates as readonly unknown[]).includes(hold.state)
  )
    return false;
  return !(
    hold.state === "PROCESSING" &&
    hold.providerReference !== null &&
    hold.providerReference !== undefined &&
    databaseTimestampEpochMicroseconds(hold.updatedAt) <=
      databaseTimestampEpochMicroseconds(balanceObservedAt)
  );
}

/** SQL twin of `withdrawalHoldOutsideBalance` for a `withdrawal_intent w`. */
export function withdrawalHoldOutsideBalanceSql(balanceObservedAt: Date): SQL {
  const observed = balanceObservedAt.toISOString();
  return sql`(w.reservation_state='HELD' AND w.state IN ('REQUESTED','AWAITING_AUTHORIZATION','PROCESSING','UNKNOWN') AND NOT (w.state='PROCESSING' AND w.provider_reference IS NOT NULL AND w.updated_at<=${observed}::timestamptz))`;
}

export interface WithdrawalBalanceHoldScope {
  readonly siteId: string;
  readonly accountId: string;
  readonly environment: string;
  readonly balanceObservedAt: Date;
  /** The withdrawal being dispatched, which is never its own other hold. */
  readonly excludeWithdrawalId?: string;
}

/**
 * Scalar subquery: the decimal text SUM of the account's holds that a balance
 * observed at `balanceObservedAt` does not reflect yet.
 */
export function outstandingWithdrawalHoldCentsSql(
  scope: WithdrawalBalanceHoldScope,
): SQL {
  return sql`(SELECT COALESCE(SUM(w.reserved_cents),0)::text FROM withdrawal_intent w WHERE w.site_id=${scope.siteId} AND w.account_id=${scope.accountId} AND w.environment=${scope.environment}${scope.excludeWithdrawalId === undefined ? sql`` : sql` AND w.id<>${scope.excludeWithdrawalId}`} AND ${withdrawalHoldOutsideBalanceSql(scope.balanceObservedAt)})`;
}
