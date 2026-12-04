import {
  createDatabaseConnection,
  verifyDatabaseConnection,
} from "@entrelacos/database";
import { drizzle } from "drizzle-orm/node-postgres";
import { expect, it, vi } from "vitest";
import type { PagarmeWithdrawal } from "./pagarmeRecipientClient";
import { withdrawalFailedFeeEffectKey } from "./withdrawalExecution";
import { repairFailedWithdrawalFees } from "./withdrawalFailedFeeRepair";

// Fictitious rows only: temporary tables shadow the real ones for this
// session, so nothing outside the test is read or written.
it("debits once the fee Pagar.me kept on a failure recorded before fees were read", async () => {
  const connection = createDatabaseConnection({ target: "test" });
  try {
    await verifyDatabaseConnection(connection);
    const client = await connection.pool.connect();
    try {
      await client.query(`
        CREATE TEMP TABLE withdrawal_intent (
          id text PRIMARY KEY, site_id text, account_id text, environment text, state text,
          fee_cents integer, net_cents integer, provider_reference text, receipt_reference text,
          created_at timestamptz DEFAULT clock_timestamp()
        );
        CREATE TEMP TABLE financial_operation (
          id text PRIMARY KEY, site_id text, account_id text, environment text, state text, kind text,
          withdrawal_intent_id text
        );
        CREATE TEMP TABLE receiving_account (
          id text PRIMARY KEY, site_id text, environment text, provider text, account_reference text
        );
        CREATE TEMP TABLE withdrawal_provider_observation (
          id text PRIMARY KEY, site_id text, environment text, payload jsonb
        );
        CREATE TEMP TABLE financial_ledger_entry (
          id text PRIMARY KEY, site_id text, account_id text, environment text, effect_key text,
          kind text, direction text, currency text, amount_cents integer, payment_id text,
          withdrawal_intent_id text, operation_id text, event_id text, compensates_entry_id text,
          created_at timestamptz,
          UNIQUE (site_id, account_id, environment, effect_key)
        );
        INSERT INTO receiving_account VALUES
          ('account-one', 'site-one', 'live', 'PAGARME', 'rp_fixtureRecipient01');
        INSERT INTO withdrawal_intent (id, site_id, account_id, environment, state, fee_cents, net_cents, provider_reference, receipt_reference) VALUES
          ('legacy', 'site-one', 'account-one', 'live', 'FAILED', 367, 1630, '544399917', 'obs-legacy'),
          ('read', 'site-one', 'account-one', 'live', 'FAILED', 367, 1630, '544399918', 'obs-read'),
          ('local', 'site-one', 'account-one', 'live', 'FAILED', 367, 1630, 'rejected_0123456789abcdef0123456789abcdef', 'obs-local'),
          ('done', 'site-one', 'account-one', 'live', 'COMPLETED', 367, 633, '544417786', 'obs-done');
        INSERT INTO financial_operation VALUES
          ('op-legacy', 'site-one', 'account-one', 'live', 'FAILED', 'WITHDRAWAL', 'legacy'),
          ('op-read', 'site-one', 'account-one', 'live', 'FAILED', 'WITHDRAWAL', 'read'),
          ('op-local', 'site-one', 'account-one', 'live', 'FAILED', 'WITHDRAWAL', 'local'),
          ('op-done', 'site-one', 'account-one', 'live', 'SUCCEEDED', 'WITHDRAWAL', 'done');
        INSERT INTO withdrawal_provider_observation VALUES
          ('obs-legacy', 'site-one', 'live', '{"observation":{"withdrawal":{"status":"failed"}}}'),
          -- Read after fees were kept: its failure already posted the debit.
          ('obs-read', 'site-one', 'live', '{"observation":{"withdrawal":{"status":"failed","feeCents":367}}}'),
          ('obs-local', 'site-one', 'live', '{"observation":{"withdrawal":{"status":"failed"}}}'),
          ('obs-done', 'site-one', 'live', '{"observation":{"withdrawal":{"status":"transferred"}}}');
      `);
      const transfer: PagarmeWithdrawal = {
        id: "544399917",
        amountCents: 1630,
        status: "failed",
        updatedAt: "2026-12-03T18:00:00.000Z",
        feeCents: 367,
      };
      const getWithdrawal = vi.fn(async () => transfer);
      const db = drizzle(client);
      const run = () =>
        repairFailedWithdrawalFees({
          db,
          mode: "live",
          client: { getWithdrawal },
        });
      await expect(run()).resolves.toEqual({ repaired: 1, skipped: 0 });
      // Read-only GET of the one legacy transfer; never the others.
      expect(getWithdrawal).toHaveBeenCalledExactlyOnceWith(
        "rp_fixtureRecipient01",
        "544399917",
      );
      await expect(run()).resolves.toEqual({ repaired: 0, skipped: 0 });
      expect(getWithdrawal).toHaveBeenCalledOnce();
      const { rows } = await client.query(
        `SELECT kind, direction, currency, amount_cents AS "amountCents", effect_key AS "effectKey",
          withdrawal_intent_id AS "withdrawalIntentId", operation_id AS "operationId",
          payment_id AS "paymentId", event_id AS "eventId", compensates_entry_id AS "compensatesEntryId"
         FROM financial_ledger_entry`,
      );
      expect(rows).toEqual([
        {
          kind: "WITHDRAWAL_FAILED_FEE",
          direction: "DEBIT",
          currency: "BRL",
          amountCents: 367,
          effectKey: withdrawalFailedFeeEffectKey({
            siteId: "site-one",
            accountId: "account-one",
            environment: "live",
            withdrawalId: "legacy",
            operationId: "op-legacy",
          }),
          withdrawalIntentId: "legacy",
          operationId: "op-legacy",
          paymentId: null,
          eventId: null,
          compensatesEntryId: null,
        },
      ]);
    } finally {
      client.release(true);
    }
  } finally {
    await connection.close();
  }
});

it.each([
  ["a transfer that did not fail", { status: "transferred" }],
  ["another amount", { amountCents: 1631 }],
  ["a fee above the quoted one", { feeCents: 368 }],
  ["no fee", { feeCents: undefined }],
])("debits nothing for %s", async (_case, change) => {
  const connection = createDatabaseConnection({ target: "test" });
  try {
    await verifyDatabaseConnection(connection);
    const client = await connection.pool.connect();
    try {
      await client.query(`
        CREATE TEMP TABLE withdrawal_intent (
          id text PRIMARY KEY, site_id text, account_id text, environment text, state text,
          fee_cents integer, net_cents integer, provider_reference text, receipt_reference text,
          created_at timestamptz DEFAULT clock_timestamp()
        );
        CREATE TEMP TABLE financial_operation (
          id text PRIMARY KEY, site_id text, account_id text, environment text, state text, kind text,
          withdrawal_intent_id text
        );
        CREATE TEMP TABLE receiving_account (
          id text PRIMARY KEY, site_id text, environment text, provider text, account_reference text
        );
        CREATE TEMP TABLE withdrawal_provider_observation (
          id text PRIMARY KEY, site_id text, environment text, payload jsonb
        );
        CREATE TEMP TABLE financial_ledger_entry (
          id text PRIMARY KEY, site_id text, account_id text, environment text, effect_key text,
          kind text, direction text, currency text, amount_cents integer, payment_id text,
          withdrawal_intent_id text, operation_id text, event_id text, compensates_entry_id text,
          created_at timestamptz
        );
        INSERT INTO receiving_account VALUES
          ('account-one', 'site-one', 'live', 'PAGARME', 'rp_fixtureRecipient01');
        INSERT INTO withdrawal_intent (id, site_id, account_id, environment, state, fee_cents, net_cents, provider_reference, receipt_reference) VALUES
          ('legacy', 'site-one', 'account-one', 'live', 'FAILED', 367, 1630, '544399917', 'obs-legacy');
        INSERT INTO financial_operation VALUES
          ('op-legacy', 'site-one', 'account-one', 'live', 'FAILED', 'WITHDRAWAL', 'legacy');
        INSERT INTO withdrawal_provider_observation VALUES
          ('obs-legacy', 'site-one', 'live', '{"observation":{"withdrawal":{"status":"failed"}}}');
      `);
      const transfer = {
        id: "544399917",
        amountCents: 1630,
        status: "failed",
        updatedAt: "2026-12-03T18:00:00.000Z",
        feeCents: 367,
        ...change,
      } as PagarmeWithdrawal;
      await expect(
        repairFailedWithdrawalFees({
          db: drizzle(client),
          mode: "live",
          client: { getWithdrawal: vi.fn(async () => transfer) },
        }),
      ).resolves.toEqual({ repaired: 0, skipped: 1 });
      const { rows } = await client.query(
        "SELECT id FROM financial_ledger_entry",
      );
      expect(rows).toEqual([]);
    } finally {
      client.release(true);
    }
  } finally {
    await connection.close();
  }
});
