import { randomUUID } from "node:crypto";
import {
  createDatabaseConnection,
  verifyDatabaseConnection,
} from "@entrelacos/database";
import {
  financialEventInbox,
  financialOperation,
  receivingAccount,
  site,
  user,
} from "@entrelacos/database/schema";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { unresolvedScope } from "./withdrawalReservationRepository";

// A site that moved to Pagar.me keeps its previous ASAAS account, whose
// leftover events and operations no current code path can ever resolve.
const connection = createDatabaseConnection({ target: "test" });
const fixture = `previous-withdrawal-${randomUUID()}`;
const siteId = `${fixture}-site`;
const userId = `${fixture}-operator`;
const previousAccountId = `${fixture}-asaas`;
const accountId = `${fixture}-pagarme`;
const at = new Date("2026-03-01T12:00:00.000Z");

function deadLetter(account: string, suffix: string) {
  return {
    id: `${fixture}-event-${suffix}`,
    siteId,
    accountId: account,
    environment: "sandbox" as const,
    deliveryId: `${fixture}-delivery-${suffix}`,
    eventType: "ORDER_RECONCILE",
    payloadHash: "e".repeat(64),
    payload: { legacy: true },
    authenticatedAt: at,
    state: "DEAD_LETTER" as const,
    attempts: 8,
    createdAt: at,
    updatedAt: at,
  };
}

beforeAll(async () => {
  await verifyDatabaseConnection(connection);
  const db = connection.db;
  await db.insert(site).values({
    id: siteId,
    repositorySlug: siteId,
    provisioningKey: siteId,
    displayName: "Previous provider withdrawal fixture",
    partnerOneName: "One",
    partnerTwoName: "Two",
    eventDate: "2027-10-24",
  });
  await db.insert(user).values({
    id: userId,
    name: "Previous provider operator",
    email: `${userId}@example.test`,
    role: "SITE_ADMIN",
    state: "ACTIVE",
  });
  for (const [id, provider, isCurrent] of [
    [previousAccountId, "ASAAS", false],
    [accountId, "PAGARME", true],
  ] as const)
    await db.insert(receivingAccount).values({
      id,
      siteId,
      environment: "sandbox",
      provider,
      operatorUserId: userId,
      accountReference: `ref-${id}`,
      providerAccountState: "APPROVED",
      receivingCapability: true,
      withdrawalCapability: true,
      isCurrent,
      observedAt: at,
      createdAt: at,
      updatedAt: at,
    });
  await db
    .insert(financialEventInbox)
    .values(deadLetter(previousAccountId, "previous"));
  await db.insert(financialOperation).values({
    id: `${fixture}-previous-account-create`,
    siteId,
    accountId: previousAccountId,
    environment: "sandbox",
    kind: "ACCOUNT_CREATE",
    state: "UNKNOWN",
    requestId: `${fixture}-previous-account-create`,
    requestHash: "f".repeat(64),
    requestSnapshot: { legacy: true },
    attempts: 1,
    createdAt: at,
    updatedAt: at,
  });
});

afterAll(async () => {
  await connection.close();
});

describe("withdrawal uncertainty next to a previous provider's history", () => {
  const actor = { userId, siteId, sessionId: "session-one" };

  it("ignores unresolvable facts of a previous provider's account", async () => {
    expect(await unresolvedScope(connection.db, actor, "sandbox")).toBe(0);
  });

  it("still counts an unresolved fact of the current Pagar.me account", async () => {
    await connection.db
      .insert(financialEventInbox)
      .values(deadLetter(accountId, "current"));
    expect(await unresolvedScope(connection.db, actor, "sandbox")).toBe(1);
  });
});
