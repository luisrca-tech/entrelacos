import { ownerFinanceAlertListResponseSchema } from "@entrelacos/contracts";
import {
  createDatabaseConnection,
  verifyDatabaseConnection,
} from "@entrelacos/database";
import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import {
  insertFinancialOperatorAlert,
  resolveFinancialOperatorAlert,
} from "./financialOperatorAlertRepository";
import type { GiftCheckoutOrderBinding } from "./giftCheckoutLifecycle";
import { giftExtraChargeAlert } from "./giftExtraChargeCheck";
import { listOwnerFinanceAlerts } from "./ownerFinanceRepository";

class Rollback extends Error {}

it("opens one extra-charge alert per checkout across re-reads, even after it is resolved, and lists it", async () => {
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
          siteId: "site-a",
          accountId: "account-1",
          environment: "live",
          attemptId: "checkout-1",
        } as GiftCheckoutOrderBinding;
        const finding = {
          cause: "MULTIPLE_PAID_CHARGES" as const,
          providerOrderId: "or_fixtureOrder0001",
          chargeCount: 2,
          foreignChargeCount: 1,
          paidChargeCount: 2,
          extraPaidCents: 10_369,
          foreignChargeIds: ["ch_fixtureExtra0001"],
        };
        const alert = giftExtraChargeAlert(binding, finding);
        await expect(insertFinancialOperatorAlert(tx, alert)).resolves.toBe(
          true,
        );
        // The next re-read finds the same charges.
        await expect(insertFinancialOperatorAlert(tx, alert)).resolves.toBe(
          false,
        );
        const listed = ownerFinanceAlertListResponseSchema.parse(
          await listOwnerFinanceAlerts(tx as never, {
            status: "open",
            limit: 50,
          }),
        );
        expect(listed.alerts).toEqual([
          expect.objectContaining({
            kind: "EXTRA_PROVIDER_CHARGE",
            severity: "critical",
            environment: "live",
            paymentReference: "extra-charge:checkout-1",
            amountCents: 10_369,
          }),
        ]);
        await expect(
          resolveFinancialOperatorAlert(tx, {
            environment: "live",
            kind: "ORDER_MISMATCH",
            paymentReference: "extra-charge:checkout-1",
            note: "Extra charge refunded",
          }),
        ).resolves.toBe(true);
        // A daily re-read after the operator resolved it opens nothing new.
        await expect(insertFinancialOperatorAlert(tx, alert)).resolves.toBe(
          false,
        );
        const count = await tx.execute(
          sql`SELECT count(*)::int AS n FROM financial_operator_alert`,
        );
        expect(count.rows[0]?.n).toBe(1);
        throw new Rollback();
      }),
    ).rejects.toBeInstanceOf(Rollback);
  } finally {
    await connection.close();
  }
});
