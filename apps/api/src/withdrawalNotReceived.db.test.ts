import { ownerFinanceAlertListResponseSchema } from "@entrelacos/contracts";
import {
  createDatabaseConnection,
  verifyDatabaseConnection,
} from "@entrelacos/database";
import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { listOwnerFinanceAlerts } from "./ownerFinanceRepository";
import {
  readWithdrawalNotReceivedReport,
  reportWithdrawalNotReceived,
  resolveWithdrawalNotReceivedAlert,
  WithdrawalNotReceivedError,
} from "./withdrawalNotReceived";

class Rollback extends Error {}

// São Paulo has kept UTC-03:00 all year since 2019.
const saoPaulo = (wallClock: string) => new Date(`${wallClock}-03:00`);
// Requested Friday 04/12 09:00: forecast Friday, late Monday 07/12 10:00.
const requestedAt = saoPaulo("2026-12-04T09:00:00.000");
const late = saoPaulo("2026-12-07T10:00:00.000");

type Transaction = Parameters<
  Parameters<
    ReturnType<typeof createDatabaseConnection>["db"]["transaction"]
  >[0]
>[0];

async function withFixture(run: (tx: Transaction) => Promise<void>) {
  const connection = createDatabaseConnection({ target: "test" });
  try {
    await verifyDatabaseConnection(connection);
    await expect(
      connection.db.transaction(async (tx) => {
        // Temporary copies keep the real columns and the open-alert unique
        // index; the transaction is rolled back at the end.
        await tx.execute(
          sql.raw(
            `CREATE TEMP TABLE site (LIKE public.site INCLUDING DEFAULTS) ON COMMIT DROP;
             CREATE TEMP TABLE gift_payment_record (LIKE public.gift_payment_record INCLUDING DEFAULTS) ON COMMIT DROP;
             CREATE TEMP TABLE withdrawal_intent (LIKE public.withdrawal_intent INCLUDING DEFAULTS) ON COMMIT DROP;
             CREATE TEMP TABLE receiving_account (id text, site_id text, environment text, provider text) ON COMMIT DROP;
             CREATE TEMP TABLE financial_operator_alert (LIKE public.financial_operator_alert INCLUDING ALL) ON COMMIT DROP;`,
          ),
        );
        await tx.execute(sql`INSERT INTO site (id, repository_slug, provisioning_key, display_name,
          partner_one_name, partner_two_name, event_date, is_demo) VALUES
          ('site-a', 'site-a', 'site-a', 'Ana & Bia', 'Ana', 'Bia', '2027-01-01', false),
          ('site-b', 'site-b', 'site-b', 'Caio & Davi', 'Caio', 'Davi', '2027-01-01', false)`);
        await tx.execute(sql`INSERT INTO receiving_account VALUES
          ('account-a', 'site-a', 'live', 'PAGARME'),
          ('account-old', 'site-a', 'live', 'ASAAS'),
          ('account-b', 'site-b', 'live', 'PAGARME')`);
        await tx.execute(sql`INSERT INTO withdrawal_intent (id, site_id, account_id, environment,
          operator_user_id, destination_version, request_id, request_hash, authorization_reference,
          policy_version, amount_cents, fee_cents, net_cents, state, reserved_cents, provider_reference,
          created_at, updated_at) VALUES
          ('withdrawal-1', 'site-a', 'account-a', 'live', 'user-a', 1, 'request-1', 'hash-1', 'auth-1',
            'fee-v1', 10000, 367, 9633, 'PROCESSING', 10000, '544417786',
            ${requestedAt.toISOString()}::timestamptz, ${requestedAt.toISOString()}::timestamptz),
          ('withdrawal-done', 'site-a', 'account-a', 'live', 'user-a', 1, 'request-2', 'hash-2', 'auth-2',
            'fee-v1', 10000, 367, 9633, 'COMPLETED', 0, '544417787',
            ${requestedAt.toISOString()}::timestamptz, ${requestedAt.toISOString()}::timestamptz),
          ('withdrawal-b', 'site-b', 'account-b', 'live', 'user-b', 1, 'request-3', 'hash-3', 'auth-3',
            'fee-v1', 10000, 367, 9633, 'PROCESSING', 10000, '544417788',
            ${requestedAt.toISOString()}::timestamptz, ${requestedAt.toISOString()}::timestamptz),
          ('withdrawal-old', 'site-a', 'account-old', 'live', 'user-a', 1, 'request-4', 'hash-4', 'auth-4',
            'fee-v1', 10000, 367, 9633, 'PROCESSING', 10000, NULL,
            ${requestedAt.toISOString()}::timestamptz, ${requestedAt.toISOString()}::timestamptz),
          ('withdrawal-unsent', 'site-a', 'account-a', 'live', 'user-a', 1, 'request-5', 'hash-5', 'auth-5',
            'fee-v1', 10000, 367, 9633, 'PROCESSING', 10000, NULL,
            ${requestedAt.toISOString()}::timestamptz, ${requestedAt.toISOString()}::timestamptz)`);
        await run(tx);
        throw new Rollback();
      }),
    ).rejects.toBeInstanceOf(Rollback);
  } finally {
    await connection.close();
  }
}

const report = (
  tx: Transaction,
  overrides: Partial<Parameters<typeof reportWithdrawalNotReceived>[1]> = {},
) =>
  reportWithdrawalNotReceived(tx as never, {
    mode: "live",
    liveDemoSiteIds: [],
    siteId: "site-a",
    withdrawalId: "withdrawal-1",
    now: late,
    ...overrides,
  });

async function rejection(promise: Promise<unknown>) {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(WithdrawalNotReceivedError);
  const { status, code } = error as WithdrawalNotReceivedError;
  return { status, code };
}

it("opens one alert per late withdrawal and returns it on a second click", async () => {
  await withFixture(async (tx) => {
    const first = await report(tx);
    const second = await report(tx, {
      now: new Date(late.getTime() + 60_000),
    });
    expect(first).toEqual({
      withdrawalId: "withdrawal-1",
      report: {
        reportedAt: expect.any(String),
        transferReference: "544417786",
      },
    });
    expect(second).toEqual(first);
    const stored = await tx.execute(
      sql`SELECT kind, severity, environment, site_id AS "siteId", account_id AS "accountId",
        payment_reference AS "paymentReference", details FROM financial_operator_alert`,
    );
    expect(stored.rows).toEqual([
      {
        kind: "WITHDRAWAL_UNRESOLVED",
        severity: "warning",
        environment: "live",
        siteId: "site-a",
        accountId: "account-a",
        paymentReference: "withdrawal-not-received:withdrawal-1",
        details: {
          reason: "WITHDRAWAL_NOT_RECEIVED",
          withdrawalId: "withdrawal-1",
          amountCents: 9633,
          requestedAt: requestedAt.toISOString(),
          transferReference: "544417786",
        },
      },
    ]);
    await expect(
      readWithdrawalNotReceivedReport(tx as never, {
        environment: "live",
        withdrawalId: "withdrawal-1",
      }),
    ).resolves.toEqual(first.report);
    const listed = ownerFinanceAlertListResponseSchema.parse(
      await listOwnerFinanceAlerts(tx as never, { status: "open", limit: 50 }),
    );
    expect(listed.alerts).toEqual([
      expect.objectContaining({
        kind: "WITHDRAWAL_NOT_RECEIVED",
        siteName: "Ana & Bia",
        amountCents: 9633,
        providerTransferReference: "544417786",
      }),
    ]);
  });
});

it("refuses another site's withdrawal without opening an alert", async () => {
  await withFixture(async (tx) => {
    expect(
      await rejection(report(tx, { withdrawalId: "withdrawal-b" })),
    ).toEqual({ status: 404, code: "WITHDRAWAL_NOT_FOUND" });
    expect(await rejection(report(tx, { withdrawalId: "missing" }))).toEqual({
      status: 404,
      code: "WITHDRAWAL_NOT_FOUND",
    });
    expect(await rejection(report(tx, { mode: "sandbox" }))).toEqual({
      status: 404,
      code: "WITHDRAWAL_NOT_FOUND",
    });
    const alerts = await tx.execute(
      sql`SELECT id FROM financial_operator_alert`,
    );
    expect(alerts.rows).toEqual([]);
  });
});

it("refuses a withdrawal that is no longer processing", async () => {
  await withFixture(async (tx) => {
    expect(
      await rejection(report(tx, { withdrawalId: "withdrawal-done" })),
    ).toEqual({ status: 409, code: "WITHDRAWAL_NOT_PROCESSING" });
    const alerts = await tx.execute(
      sql`SELECT id FROM financial_operator_alert`,
    );
    expect(alerts.rows).toEqual([]);
  });
});

it("refuses a report before the late threshold, by the server clock", async () => {
  await withFixture(async (tx) => {
    expect(
      await rejection(report(tx, { now: new Date(late.getTime() - 1) })),
    ).toEqual({ status: 409, code: "WITHDRAWAL_NOT_LATE" });
    const alerts = await tx.execute(
      sql`SELECT id FROM financial_operator_alert`,
    );
    expect(alerts.rows).toEqual([]);
  });
});

it("resolves the open report once the provider settles the withdrawal", async () => {
  await withFixture(async (tx) => {
    await report(tx);
    await expect(
      resolveWithdrawalNotReceivedAlert(tx as never, {
        environment: "live",
        withdrawalId: "withdrawal-1",
      }),
    ).resolves.toBe(true);
    await expect(
      resolveWithdrawalNotReceivedAlert(tx as never, {
        environment: "live",
        withdrawalId: "withdrawal-1",
      }),
    ).resolves.toBe(false);
    await expect(
      readWithdrawalNotReceivedReport(tx as never, {
        environment: "live",
        withdrawalId: "withdrawal-1",
      }),
    ).resolves.toBeNull();
    const stored = await tx.execute(
      sql`SELECT resolved_at IS NOT NULL AS resolved, resolved_note AS note FROM financial_operator_alert`,
    );
    expect(stored.rows).toEqual([
      {
        resolved: true,
        note: "Provider settled the withdrawal",
      },
    ]);
  });
});

it("refuses a withdrawal of the previous provider, which nothing settles here", async () => {
  await withFixture(async (tx) => {
    expect(
      await rejection(report(tx, { withdrawalId: "withdrawal-old" })),
    ).toEqual({ status: 404, code: "WITHDRAWAL_NOT_FOUND" });
  });
});

it("shows the transfer id Pagar.me returned after the report", async () => {
  await withFixture(async (tx) => {
    const first = await report(tx, { withdrawalId: "withdrawal-unsent" });
    expect(first.report.transferReference).toBeNull();
    await tx.execute(
      sql`UPDATE withdrawal_intent SET provider_reference = '544417799' WHERE id = 'withdrawal-unsent'`,
    );
    await expect(
      readWithdrawalNotReceivedReport(tx as never, {
        environment: "live",
        withdrawalId: "withdrawal-unsent",
      }),
    ).resolves.toEqual({ ...first.report, transferReference: "544417799" });
  });
});

it("lets the couple report again once an operator closed the alert by hand", async () => {
  await withFixture(async (tx) => {
    await report(tx);
    await tx.execute(
      sql`UPDATE financial_operator_alert SET resolved_at = clock_timestamp(), resolved_note = 'Checked'`,
    );
    await report(tx);
    const alerts = await tx.execute(
      sql`SELECT resolved_at IS NULL AS open FROM financial_operator_alert ORDER BY open`,
    );
    expect(alerts.rows).toEqual([{ open: false }, { open: true }]);
  });
});
