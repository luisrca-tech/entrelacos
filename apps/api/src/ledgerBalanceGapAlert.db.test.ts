import { ownerFinanceAlertListResponseSchema } from "@entrelacos/contracts";
import {
  createDatabaseConnection,
  verifyDatabaseConnection,
} from "@entrelacos/database";
import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import {
  insertFinancialOperatorAlert,
  ledgerBalanceGapAlert,
} from "./financialOperatorAlertRepository";
import { listOwnerFinanceAlerts } from "./ownerFinanceRepository";

class Rollback extends Error {}

it("keeps one open ledger gap alert per site account and lists it to the owner", async () => {
  const connection = createDatabaseConnection({ target: "test" });
  try {
    await verifyDatabaseConnection(connection);
    await expect(
      connection.db.transaction(async (tx) => {
        // Temporary copies keep the real kind check and the open-alert
        // unique index; the transaction is rolled back at the end.
        await tx.execute(
          sql.raw(
            `CREATE TEMP TABLE site (LIKE public.site INCLUDING DEFAULTS) ON COMMIT DROP;
             CREATE TEMP TABLE gift_payment_record (LIKE public.gift_payment_record INCLUDING DEFAULTS) ON COMMIT DROP;
             CREATE TEMP TABLE financial_operator_alert (LIKE public.financial_operator_alert INCLUDING ALL) ON COMMIT DROP;`,
          ),
        );
        await tx.execute(sql`INSERT INTO site (id, repository_slug, provisioning_key, display_name,
          partner_one_name, partner_two_name, event_date)
          VALUES ('site-a', 'site-a', 'site-a', 'Fictitious', 'One', 'Two', '2027-01-01')`);
        const binding = {
          provider: "PAGARME" as const,
          siteId: "site-a",
          accountBindingId: "account-1",
          accountReference: "rp_fixtureRecipient01",
          environment: "live" as const,
        };
        const gap = {
          shortfallCents: 3,
          ledgerAvailableCents: 1_633,
          providerAvailableCents: 1_630,
          scheduledCardCents: 0,
        };
        await expect(
          insertFinancialOperatorAlert(tx, ledgerBalanceGapAlert(binding, gap)),
        ).resolves.toBe(true);
        await expect(
          insertFinancialOperatorAlert(
            tx,
            ledgerBalanceGapAlert(binding, { ...gap, shortfallCents: 4 }),
          ),
        ).resolves.toBe(false);
        const listed = ownerFinanceAlertListResponseSchema.parse(
          await listOwnerFinanceAlerts(tx as never, {
            status: "open",
            limit: 50,
          }),
        );
        expect(listed.alerts).toEqual([
          expect.objectContaining({
            kind: "LEDGER_BALANCE_GAP",
            severity: "warning",
            environment: "live",
            paymentReference: "ledger-gap:site-a:account-1",
          }),
        ]);
        throw new Rollback();
      }),
    ).rejects.toBeInstanceOf(Rollback);
  } finally {
    await connection.close();
  }
});
