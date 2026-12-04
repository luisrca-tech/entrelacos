import { randomUUID } from "node:crypto";
import {
  createDatabaseConnection,
  verifyDatabaseConnection,
} from "@entrelacos/database";
import {
  financialOperatorAlert,
  receivingAccount,
  receivingDestination,
  site,
  user,
  withdrawalIntent,
} from "@entrelacos/database/schema";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import {
  reportWithdrawalNotReceived,
  WithdrawalNotReceivedError,
} from "./withdrawalNotReceived";

// Real tables, so the alert's site foreign key takes its lock as in
// production; two connections race a report against a settlement.
const fixture = `not-received-${randomUUID()}`;
const siteId = `${fixture}-site`;
const userId = `${fixture}-holder`;
const accountId = `${fixture}-account`;
const withdrawalId = `${fixture}-withdrawal`;
const connection = createDatabaseConnection({ target: "test" });
// Requested Friday 04/12 09:00 in São Paulo: late Monday 07/12 10:00.
const requestedAt = new Date("2026-12-04T12:00:00.000Z");
const late = new Date("2026-12-07T13:00:00.000Z");

beforeAll(async () => {
  await verifyDatabaseConnection(connection);
  await connection.db.insert(site).values({
    id: siteId,
    repositorySlug: siteId,
    provisioningKey: siteId,
    displayName: "Not received fixture",
    partnerOneName: "One",
    partnerTwoName: "Two",
    eventDate: "2027-10-24",
  });
  await connection.db.insert(user).values({
    id: userId,
    name: "Fixture holder",
    email: `${userId}@example.test`,
    role: "SITE_ADMIN",
    state: "ACTIVE",
  });
  await connection.db.insert(receivingAccount).values({
    id: accountId,
    siteId,
    environment: "sandbox",
    provider: "PAGARME",
    operatorUserId: userId,
    accountReference: `rp_${fixture.replace(/[^A-Za-z0-9]/g, "")}`,
    recipientReference: `rp_${fixture.replace(/[^A-Za-z0-9]/g, "")}`,
    isCurrent: true,
  });
  await connection.db.insert(receivingDestination).values({
    id: `${fixture}-destination`,
    siteId,
    accountId,
    environment: "sandbox",
    version: 1,
    bankReference: `bank-${fixture}`,
    bankState: "VERIFIED",
    isCurrent: true,
  });
  await connection.db.insert(withdrawalIntent).values({
    id: withdrawalId,
    siteId,
    accountId,
    environment: "sandbox",
    operatorUserId: userId,
    destinationVersion: 1,
    requestId: withdrawalId,
    requestHash: "a".repeat(64),
    authorizationReference: `auth-${withdrawalId}`,
    policyVersion: "fixture-policy",
    amountCents: 10000,
    feeCents: 367,
    netCents: 9633,
    reservedCents: 10000,
    state: "PROCESSING",
    providerReference: "544417786",
    createdAt: requestedAt,
    updatedAt: requestedAt,
  });
});

afterAll(async () => {
  await connection.db
    .delete(financialOperatorAlert)
    .where(eq(financialOperatorAlert.siteId, siteId));
  await connection.db
    .delete(withdrawalIntent)
    .where(eq(withdrawalIntent.siteId, siteId));
  await connection.db
    .delete(receivingDestination)
    .where(eq(receivingDestination.siteId, siteId));
  await connection.db
    .delete(receivingAccount)
    .where(eq(receivingAccount.siteId, siteId));
  await connection.db.delete(site).where(eq(site.id, siteId));
  await connection.db.delete(user).where(eq(user.id, userId));
  await connection.close();
});

it("waits for a settlement that locked the site first instead of deadlocking", async () => {
  const settlement = await connection.pool.connect();
  try {
    // The settlement's lock order: the site, then the withdrawal.
    await settlement.query("BEGIN");
    await settlement.query("SELECT id FROM site WHERE id=$1 FOR UPDATE", [
      siteId,
    ]);
    const report = reportWithdrawalNotReceived(connection.db, {
      mode: "sandbox",
      liveDemoSiteIds: [],
      siteId,
      withdrawalId,
      now: late,
    }).then(
      () => null,
      (error: unknown) => error,
    );
    // Let the report reach its first lock before the settlement goes on.
    await new Promise((resolve) => setTimeout(resolve, 300));
    await settlement.query(
      "SELECT id FROM withdrawal_intent WHERE id=$1 FOR UPDATE",
      [withdrawalId],
    );
    await settlement.query(
      "UPDATE withdrawal_intent SET state='COMPLETED',reservation_state='CONSUMED',reserved_cents=0,receipt_reference='receipt-1',resolution_observed_at=clock_timestamp() WHERE id=$1",
      [withdrawalId],
    );
    await settlement.query("COMMIT");
    const error = await report;
    expect(error).toBeInstanceOf(WithdrawalNotReceivedError);
    expect((error as WithdrawalNotReceivedError).code).toBe(
      "WITHDRAWAL_NOT_PROCESSING",
    );
  } catch (error) {
    await settlement.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    settlement.release();
  }
});
