import { ownerFinanceAlertListResponseSchema } from "@entrelacos/contracts";
import {
  createDatabaseConnection,
  verifyDatabaseConnection,
} from "@entrelacos/database";
import { sql } from "drizzle-orm";
import { expect, it, vi } from "vitest";
import { listOwnerFinanceAlerts } from "./ownerFinanceRepository";
import * as withdrawalClientModule from "./pagarmeWithdrawalClient";
import { createWithdrawalComposition } from "./withdrawalComposition";

class Rollback extends Error {}

it("opens one operator alert per failed withdrawal and lists it to the owner", async () => {
  const connection = createDatabaseConnection({ target: "test" });
  const actual = withdrawalClientModule.createPagarmeWithdrawalAdapter;
  let options:
    | Parameters<
        typeof withdrawalClientModule.createPagarmeWithdrawalAdapter
      >[0]
    | undefined;
  const spy = vi
    .spyOn(withdrawalClientModule, "createPagarmeWithdrawalAdapter")
    .mockImplementation((input) => {
      options = input;
      return actual(input);
    });
  try {
    await verifyDatabaseConnection(connection);
    await expect(
      connection.db.transaction(async (tx) => {
        // Temporary copies keep the real checks and the open-alert unique
        // index; the transaction is rolled back at the end.
        await tx.execute(
          sql.raw(
            `CREATE TEMP TABLE site (LIKE public.site INCLUDING DEFAULTS) ON COMMIT DROP;
             CREATE TEMP TABLE gift_payment_record (LIKE public.gift_payment_record INCLUDING DEFAULTS) ON COMMIT DROP;
             CREATE TEMP TABLE financial_operator_alert (LIKE public.financial_operator_alert INCLUDING ALL) ON COMMIT DROP;`,
          ),
        );
        await tx.execute(sql`INSERT INTO site (id, repository_slug, provisioning_key, display_name,
          partner_one_name, partner_two_name, event_date)
          VALUES ('site-a', 'site-a', 'site-a', 'Ana & Bia', 'One', 'Two', '2027-01-01')`);
        const composition = createWithdrawalComposition(
          {
            mode: "live",
            providerMode: "live",
            applicationEnvironment: "production",
            secretKey: "sk_live_fixture",
            platformRecipientId: "rp_platform01",
            webhookBasicUser: "webhook-user",
            webhookCredentialsHash: "a".repeat(64),
          },
          { db: tx as never, fetch: vi.fn<typeof fetch>() },
        );
        try {
          const original = {
            correlation: {
              withdrawalId: "withdrawal-1",
              operationId: "operation-1",
              siteId: "site-a",
              accountId: "account-1",
              environment: "live",
              amountCents: 2_000,
            },
          };
          await options?.onFailure?.(original as never, {
            reason: "DESTINATION_ACCOUNT_INVALID",
          });
          await options?.onFailure?.(original as never, {
            reason: "DESTINATION_ACCOUNT_INVALID",
          });
        } finally {
          await composition.close();
        }
        const stored = await tx.execute(
          sql`SELECT kind, severity, payment_reference AS "paymentReference", details FROM financial_operator_alert`,
        );
        expect(stored.rows).toEqual([
          {
            kind: "WITHDRAWAL_UNRESOLVED",
            severity: "warning",
            paymentReference: "withdrawal-failed:operation-1",
            details: {
              reason: "WITHDRAWAL_FAILED",
              reasonCode: "DESTINATION_ACCOUNT_INVALID",
              attribution: "COUPLE",
              withdrawalId: "withdrawal-1",
              amountCents: 2_000,
            },
          },
        ]);
        const listed = ownerFinanceAlertListResponseSchema.parse(
          await listOwnerFinanceAlerts(tx as never, {
            status: "open",
            limit: 50,
          }),
        );
        expect(listed.alerts).toEqual([
          expect.objectContaining({
            kind: "WITHDRAWAL_FAILED",
            severity: "warning",
            environment: "live",
            siteName: "Ana & Bia",
            amountCents: 2_000,
          }),
        ]);
        throw new Rollback();
      }),
    ).rejects.toBeInstanceOf(Rollback);
  } finally {
    spy.mockRestore();
    await connection.close();
  }
});
