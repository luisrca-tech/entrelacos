import {
  isWithdrawalLate,
  type WithdrawalNotReceivedReport,
  type WithdrawalNotReceivedResponse,
  withdrawalNotReceivedReportSchema,
  withdrawalNotReceivedResponseSchema,
} from "@entrelacos/contracts";
import type { DatabaseConnection } from "@entrelacos/database";
import { financialOperatorAlert } from "@entrelacos/database/schema";
import { sql } from "drizzle-orm";
import {
  insertFinancialOperatorAlert,
  resolveFinancialOperatorAlert,
  WITHDRAWAL_NOT_RECEIVED_ALERT_PREFIX,
} from "./financialOperatorAlertRepository";
import { liveDemoSiteIdsSql } from "./liveSitePolicy";

type Environment = "sandbox" | "live";
type Executor = Pick<DatabaseConnection["db"], "execute">;

export class WithdrawalNotReceivedError extends Error {
  readonly title = "Withdrawal report unavailable";
  constructor(
    readonly status: 404 | 409,
    readonly code:
      | "WITHDRAWAL_NOT_FOUND"
      | "WITHDRAWAL_NOT_PROCESSING"
      | "WITHDRAWAL_NOT_LATE",
  ) {
    super("Withdrawal report unavailable");
    this.name = "WithdrawalNotReceivedError";
  }
}

const alertKind = "WITHDRAWAL_UNRESOLVED";
const reference = (withdrawalId: string) =>
  `${WITHDRAWAL_NOT_RECEIVED_ALERT_PREFIX}${withdrawalId}`;

/** A transfer id the report can carry; anything else is left out. */
function transferReference(value: unknown): string | null {
  return typeof value === "string" &&
    withdrawalNotReceivedReportSchema.shape.transferReference.safeParse(value)
      .success
    ? value
    : null;
}

/**
 * The open report of one withdrawal, from its operator alert; null if none.
 * The transfer id is the withdrawal's current one, so a report made before
 * Pagar.me returned it still shows it later.
 */
export async function readWithdrawalNotReceivedReport(
  executor: Executor,
  input: { environment: Environment; withdrawalId: string },
): Promise<WithdrawalNotReceivedReport | null> {
  const { rows } = await executor.execute(
    sql`SELECT a.created_at AS "reportedAt",
        COALESCE(w.provider_reference, a.details->>'transferReference') AS "transferReference"
      FROM ${financialOperatorAlert} a
      LEFT JOIN withdrawal_intent w ON w.id = ${input.withdrawalId} AND w.environment = a.environment
      WHERE a.environment = ${input.environment} AND a.kind = ${alertKind}
        AND a.payment_reference = ${reference(input.withdrawalId)} AND a.resolved_at IS NULL
      LIMIT 1`,
  );
  const row = rows[0] as
    | { reportedAt: unknown; transferReference: unknown }
    | undefined;
  if (!row) return null;
  return withdrawalNotReceivedReportSchema.parse({
    reportedAt: new Date(row.reportedAt as string | Date).toISOString(),
    transferReference: transferReference(row.transferReference),
  });
}

/**
 * The couple says a withdrawal still processing past its late threshold has
 * not reached their bank: opens one operator alert for it, or returns the open
 * one. It locks the site, then the withdrawal row, in the settlement's own
 * order (the alert's site key needs the site lock anyway): a settlement
 * committing at the same time either comes first (and the report is refused)
 * or waits and then resolves the alert opened here. Only Pagar.me
 * withdrawals: their settlement is what resolves the alert.
 */
export async function reportWithdrawalNotReceived(
  db: Pick<DatabaseConnection["db"], "transaction">,
  input: {
    mode: Environment;
    /** Showcase sites this runtime may serve live (see liveSitePolicy). */
    liveDemoSiteIds: readonly string[];
    siteId: string;
    withdrawalId: string;
    now: Date;
  },
): Promise<WithdrawalNotReceivedResponse> {
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT st.id FROM site st WHERE st.id = ${input.siteId} FOR KEY SHARE OF st`,
    );
    const { rows } = await tx.execute(
      sql`SELECT w.id, w.account_id AS "accountId", w.state, w.net_cents AS "netCents",
          w.created_at AS "createdAt", w.provider_reference AS "providerReference"
        FROM withdrawal_intent w JOIN site st ON st.id = w.site_id
        JOIN receiving_account ra ON ra.id = w.account_id AND ra.site_id = w.site_id
          AND ra.environment::text = w.environment::text AND ra.provider = 'PAGARME'
        WHERE w.id = ${input.withdrawalId} AND w.site_id = ${input.siteId}
          AND w.environment = ${input.mode}
          AND (${input.mode} <> 'live' OR st.is_demo = false
            OR st.id = ANY(${liveDemoSiteIdsSql(input.liveDemoSiteIds)}))
        FOR SHARE OF w`,
    );
    const row = rows[0] as
      | {
          id: string;
          accountId: string;
          state: string;
          netCents: number;
          createdAt: string | Date;
          providerReference: string | null;
        }
      | undefined;
    if (!row) throw new WithdrawalNotReceivedError(404, "WITHDRAWAL_NOT_FOUND");
    if (row.state !== "PROCESSING")
      throw new WithdrawalNotReceivedError(409, "WITHDRAWAL_NOT_PROCESSING");
    const requestedAt = new Date(row.createdAt);
    if (!isWithdrawalLate(requestedAt, input.now))
      throw new WithdrawalNotReceivedError(409, "WITHDRAWAL_NOT_LATE");
    await insertFinancialOperatorAlert(tx, {
      kind: alertKind,
      severity: "warning",
      environment: input.mode,
      siteId: input.siteId,
      accountId: row.accountId,
      paymentReference: reference(row.id),
      details: {
        reason: "WITHDRAWAL_NOT_RECEIVED",
        withdrawalId: row.id,
        // Listed as the alert amount to operators: what the couple expects.
        amountCents: row.netCents,
        requestedAt: requestedAt.toISOString(),
        transferReference: transferReference(row.providerReference),
      },
    });
    const report = await readWithdrawalNotReceivedReport(tx, {
      environment: input.mode,
      withdrawalId: row.id,
    });
    return withdrawalNotReceivedResponseSchema.parse({
      withdrawalId: row.id,
      report,
    });
  });
}

/** Closes the open report once the provider settles the withdrawal. */
export function resolveWithdrawalNotReceivedAlert(
  executor: Executor,
  input: { environment: Environment; withdrawalId: string },
): Promise<boolean> {
  return resolveFinancialOperatorAlert(executor, {
    environment: input.environment,
    kind: alertKind,
    paymentReference: reference(input.withdrawalId),
    note: "Provider settled the withdrawal",
  });
}
