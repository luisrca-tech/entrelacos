import type { DatabaseConnection } from "@entrelacos/database";
import { sql } from "drizzle-orm";
import { liveDemoSiteIdsSql } from "./liveSitePolicy";
import type { PagarmeRecipientClient } from "./pagarmeRecipientClient";
import { withdrawalFailedFeeEffectKey } from "./withdrawalExecution";

export interface FailedWithdrawalFeeRepairOptions {
  db: Pick<DatabaseConnection["db"], "execute" | "transaction">;
  mode: "sandbox" | "live";
  /** Read-only: only GET /transfers/{id} is called. */
  client: Pick<PagarmeRecipientClient, "getWithdrawal">;
  /** Live demo sites the worker also serves; other demo sites are skipped. */
  liveDemoSiteIds?: readonly string[];
  /** Stops between candidates once the composition closes. */
  isClosed?(): boolean;
}

interface Candidate {
  id: string;
  siteId: string;
  accountId: string;
  environment: "sandbox" | "live";
  feeCents: number;
  netCents: number;
  providerReference: string;
  operationId: string;
  accountReference: string;
}

/** Failures are rare; one startup repairs at most this many. */
const REPAIR_BATCH = 50;

/**
 * Posts the fee Pagar.me kept on a failed transfer whose failure was recorded
 * before transfer fees were read (its observation has no `feeCents`, so the
 * failure posted no debit). Runs on startup: each candidate is read again
 * with GET /transfers/{id}, and the debit is posted once (same effect key as
 * a failure recorded today) only when Pagar.me still reports that transfer
 * failed, for the same net, with a fee within the quoted one. Anything else
 * is skipped and left to an operator; nothing is ever sent to Pagar.me.
 */
export async function repairFailedWithdrawalFees(
  options: FailedWithdrawalFeeRepairOptions,
): Promise<{ repaired: number; skipped: number }> {
  const { db, mode, client } = options;
  const liveDemoSiteIds = options.liveDemoSiteIds ?? [];
  const { rows } = await db.execute(sql`
    SELECT w.id, w.site_id AS "siteId", w.account_id AS "accountId", w.environment,
      w.fee_cents AS "feeCents", w.net_cents AS "netCents", w.provider_reference AS "providerReference",
      op.id AS "operationId", ra.account_reference AS "accountReference"
    FROM withdrawal_intent w
    JOIN financial_operation op ON op.withdrawal_intent_id = w.id AND op.site_id = w.site_id
      AND op.account_id = w.account_id AND op.environment = w.environment AND op.kind = 'WITHDRAWAL'
    JOIN receiving_account ra ON ra.id = w.account_id AND ra.site_id = w.site_id
      AND ra.environment::text = w.environment::text AND ra.provider = 'PAGARME'
    JOIN site st ON st.id = w.site_id
    JOIN withdrawal_provider_observation o ON o.id = w.receipt_reference
      AND o.site_id = w.site_id AND o.environment = w.environment
    WHERE w.environment = ${mode} AND w.state = 'FAILED' AND op.state = 'FAILED'
      AND (${mode} <> 'live' OR NOT st.is_demo OR st.id = ANY(${liveDemoSiteIdsSql(liveDemoSiteIds)}))
      AND w.provider_reference IS NOT NULL AND w.provider_reference NOT LIKE 'rejected\\_%'
      AND o.payload->'observation'->'withdrawal'->>'status' = 'failed'
      AND NOT jsonb_exists(o.payload->'observation'->'withdrawal', 'feeCents')
      AND NOT EXISTS (SELECT 1 FROM financial_ledger_entry le WHERE le.site_id = w.site_id
        AND le.account_id = w.account_id AND le.environment = w.environment
        AND le.withdrawal_intent_id = w.id AND le.kind = 'WITHDRAWAL_FAILED_FEE')
    ORDER BY w.id LIMIT ${REPAIR_BATCH}`);
  let repaired = 0;
  let skipped = 0;
  for (const row of rows as unknown as Candidate[]) {
    if (options.isClosed?.()) break;
    let transfer: Awaited<ReturnType<typeof client.getWithdrawal>>;
    try {
      transfer = await client.getWithdrawal(
        row.accountReference,
        row.providerReference,
      );
    } catch {
      // Retried on the next start; the others are still repaired now.
      skipped++;
      continue;
    }
    const fee = transfer.feeCents;
    if (
      transfer.id !== row.providerReference ||
      transfer.status !== "failed" ||
      transfer.amountCents !== Number(row.netCents) ||
      fee === undefined ||
      fee < 1 ||
      fee > Number(row.feeCents)
    ) {
      skipped++;
      continue;
    }
    const effectKey = withdrawalFailedFeeEffectKey({
      siteId: row.siteId,
      accountId: row.accountId,
      environment: row.environment,
      withdrawalId: row.id,
      operationId: row.operationId,
    });
    const id = `withdrawal-failed-fee:${effectKey.slice("withdrawal.failed-fee.v1:".length)}`;
    const posted = await db.transaction(async (tx) => {
      // The failure is final; the lock only orders this against a repeat run.
      const locked = await tx.execute(sql`SELECT w.id FROM withdrawal_intent w
        WHERE w.id = ${row.id} AND w.site_id = ${row.siteId} AND w.account_id = ${row.accountId}
          AND w.environment = ${row.environment} AND w.state = 'FAILED' FOR UPDATE`);
      if (locked.rows.length !== 1) return false;
      const inserted = await tx.execute(sql`INSERT INTO financial_ledger_entry
        (id, site_id, account_id, environment, effect_key, kind, direction, currency, amount_cents,
          payment_id, withdrawal_intent_id, operation_id, event_id, compensates_entry_id, created_at)
        SELECT ${id}, ${row.siteId}, ${row.accountId}, ${row.environment}, ${effectKey},
          'WITHDRAWAL_FAILED_FEE', 'DEBIT', 'BRL', ${fee}, NULL, ${row.id}, ${row.operationId},
          NULL, NULL, clock_timestamp()
        WHERE NOT EXISTS (SELECT 1 FROM financial_ledger_entry le WHERE le.site_id = ${row.siteId}
          AND le.account_id = ${row.accountId} AND le.environment = ${row.environment}
          AND le.withdrawal_intent_id = ${row.id} AND le.kind = 'WITHDRAWAL_FAILED_FEE')
        ON CONFLICT DO NOTHING RETURNING id`);
      return inserted.rows.length === 1;
    });
    if (posted) repaired++;
    else skipped++;
  }
  return { repaired, skipped };
}
