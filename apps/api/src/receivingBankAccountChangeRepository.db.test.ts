import { randomUUID } from "node:crypto";
import {
  createDatabaseConnection,
  verifyDatabaseConnection,
} from "@entrelacos/database";
import {
  financialOperatorAlert,
  receivingAccount,
  receivingBankAccountChange,
  receivingDestination,
  receivingSetupHolder,
  site,
  user,
  withdrawalIntent,
} from "@entrelacos/database/schema";
import { and, asc, eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ReceivingBankAccountChangeError } from "./receivingBankAccountChange";
import {
  createReceivingBankAccountChangeRepository,
  readDestinationPaidOut,
} from "./receivingBankAccountChangeRepository";

const fixture = `bank-change-${randomUUID()}`;
const siteId = `${fixture}-site`;
const holderId = `${fixture}-holder`;
const otherId = `${fixture}-other`;
const accountId = `${fixture}-account`;
const recipientReference = `rp_${fixture.replace(/[^A-Za-z0-9]/g, "")}`;
const connection = createDatabaseConnection({ target: "test" });
const repository = createReceivingBankAccountChangeRepository(connection.db, {
  mode: "sandbox",
});
const nextAccount = {
  id: "ba_fixtureBankAcct02",
  maskedAccount: "Conta **** 8901",
  bankCode: "260",
  accountLastDigits: "90",
};

async function destinations() {
  return connection.db
    .select({
      version: receivingDestination.version,
      bankReference: receivingDestination.bankReference,
      maskedDescriptor: receivingDestination.maskedDescriptor,
      bankState: receivingDestination.bankState,
      isCurrent: receivingDestination.isCurrent,
    })
    .from(receivingDestination)
    .where(eq(receivingDestination.siteId, siteId))
    .orderBy(asc(receivingDestination.version));
}
async function changes() {
  return connection.db
    .select({
      source: receivingBankAccountChange.source,
      outcome: receivingBankAccountChange.outcome,
      bankCode: receivingBankAccountChange.bankCode,
      accountLastDigits: receivingBankAccountChange.accountLastDigits,
      actorUserId: receivingBankAccountChange.actorUserId,
      previousVersion: receivingBankAccountChange.previousVersion,
      destinationVersion: receivingBankAccountChange.destinationVersion,
      previousMaskedDescriptor:
        receivingBankAccountChange.previousMaskedDescriptor,
      maskedDescriptor: receivingBankAccountChange.maskedDescriptor,
    })
    .from(receivingBankAccountChange)
    .where(eq(receivingBankAccountChange.siteId, siteId))
    .orderBy(asc(receivingBankAccountChange.destinationVersion));
}

beforeAll(async () => {
  await verifyDatabaseConnection(connection);
  await connection.db.insert(site).values({
    id: siteId,
    repositorySlug: siteId,
    provisioningKey: siteId,
    displayName: "Bank account change fixture",
    partnerOneName: "One",
    partnerTwoName: "Two",
    eventDate: "2027-10-24",
  });
  await connection.db.insert(user).values(
    [holderId, otherId].map((id) => ({
      id,
      name: "Fixture user",
      email: `${id}@example.test`,
      role: "SITE_ADMIN" as const,
      state: "ACTIVE" as const,
    })),
  );
  await connection.db.insert(receivingAccount).values({
    id: accountId,
    siteId,
    environment: "sandbox",
    provider: "PAGARME",
    operatorUserId: holderId,
    accountReference: recipientReference,
    recipientReference,
    isCurrent: true,
  });
  await connection.db.insert(receivingSetupHolder).values({
    id: `${fixture}-holder-slot`,
    siteId,
    environment: "sandbox",
    holderUserId: holderId,
    designatedByUserId: holderId,
  });
});

beforeEach(async () => {
  await connection.db
    .delete(financialOperatorAlert)
    .where(eq(financialOperatorAlert.siteId, siteId));
  await connection.db
    .delete(withdrawalIntent)
    .where(eq(withdrawalIntent.siteId, siteId));
  await connection.db
    .delete(receivingBankAccountChange)
    .where(eq(receivingBankAccountChange.siteId, siteId));
  await connection.db
    .delete(receivingDestination)
    .where(eq(receivingDestination.siteId, siteId));
  await connection.db.insert(receivingDestination).values({
    id: `${fixture}-destination-1`,
    siteId,
    accountId,
    environment: "sandbox",
    version: 1,
    bankReference: "ba_fixtureBankAcct01",
    maskedDescriptor: "Conta **** 3456",
    bankState: "VERIFIED",
    isCurrent: true,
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
    .delete(receivingBankAccountChange)
    .where(eq(receivingBankAccountChange.siteId, siteId));
  await connection.db
    .delete(receivingDestination)
    .where(eq(receivingDestination.siteId, siteId));
  await connection.db
    .delete(receivingSetupHolder)
    .where(eq(receivingSetupHolder.siteId, siteId));
  await connection.db
    .delete(receivingAccount)
    .where(eq(receivingAccount.siteId, siteId));
  await connection.db.delete(site).where(eq(site.id, siteId));
  await connection.db.delete(user).where(inArray(user.id, [holderId, otherId]));
  await connection.close();
});

async function withdrawal(
  state: "PROCESSING" | "UNKNOWN" | "REQUESTED" | "COMPLETED" | "FAILED",
) {
  const id = `${fixture}-withdrawal-${randomUUID()}`;
  const held = !["COMPLETED", "FAILED"].includes(state);
  await connection.db.insert(withdrawalIntent).values({
    id,
    siteId,
    accountId,
    environment: "sandbox",
    operatorUserId: holderId,
    destinationVersion: 1,
    requestId: id,
    requestHash: "a".repeat(64),
    authorizationReference: `auth-${id}`,
    policyVersion: "fixture-policy",
    amountCents: 1000,
    feeCents: 367,
    netCents: 633,
    state,
    reservationState: held
      ? "HELD"
      : state === "COMPLETED"
        ? "CONSUMED"
        : "RELEASED",
    reservedCents: held ? 1000 : 0,
    ...(held ? {} : { resolutionObservedAt: new Date() }),
  });
}

describe("receiving bank account change repository", () => {
  it("reads the binding, the holder and the current destination", async () => {
    await expect(repository.read(siteId)).resolves.toEqual({
      siteId,
      accountId,
      environment: "sandbox",
      recipientReference,
      operatorUserId: holderId,
      holderUserId: holderId,
      holderName: "Fixture user",
      destination: {
        id: `${fixture}-destination-1`,
        version: 1,
        bankReference: "ba_fixtureBankAcct01",
        maskedDescriptor: "Conta **** 3456",
        bankState: "VERIFIED",
        paidOut: false,
      },
      changeBlock: null,
    });
    await expect(repository.read(`${fixture}-missing`)).resolves.toBeNull();
  });

  it("marks the destination paid out only once a withdrawal to it completed", async () => {
    const scope = {
      siteId,
      accountId,
      environment: "sandbox" as const,
      destinationVersion: 1,
    };
    await withdrawal("FAILED");
    expect((await repository.read(siteId))?.destination?.paidOut).toBe(false);
    await expect(readDestinationPaidOut(connection.db, scope)).resolves.toBe(
      false,
    );
    await withdrawal("COMPLETED");
    expect((await repository.read(siteId))?.destination?.paidOut).toBe(true);
    await expect(readDestinationPaidOut(connection.db, scope)).resolves.toBe(
      true,
    );
    await expect(
      readDestinationPaidOut(connection.db, {
        ...scope,
        destinationVersion: 2,
      }),
    ).resolves.toBe(false);
    await expect(
      readDestinationPaidOut(connection.db, { ...scope, environment: "live" }),
    ).resolves.toBe(false);
  });

  it("records the next destination version and its audit row in one transaction", async () => {
    let seen: unknown;
    const state = await repository.changeInLock(
      siteId,
      holderId,
      async (locked) => {
        seen = locked.destination?.version;
        return nextAccount;
      },
    );
    expect(seen).toBe(1);
    expect(state.destination).toMatchObject({
      version: 2,
      bankReference: nextAccount.id,
      maskedDescriptor: nextAccount.maskedAccount,
      bankState: "PENDING",
    });
    // The old version is kept, never mutated beyond losing `is_current`.
    expect(await destinations()).toEqual([
      {
        version: 1,
        bankReference: "ba_fixtureBankAcct01",
        maskedDescriptor: "Conta **** 3456",
        bankState: "VERIFIED",
        isCurrent: false,
      },
      {
        version: 2,
        bankReference: nextAccount.id,
        maskedDescriptor: nextAccount.maskedAccount,
        bankState: "PENDING",
        isCurrent: true,
      },
    ]);
    expect(await changes()).toEqual([
      {
        source: "HOLDER_REQUEST",
        outcome: "CHANGED",
        bankCode: "260",
        accountLastDigits: "90",
        actorUserId: holderId,
        previousVersion: 1,
        destinationVersion: 2,
        previousMaskedDescriptor: "Conta **** 3456",
        maskedDescriptor: nextAccount.maskedAccount,
      },
    ]);
  });

  it("leaves nothing behind when the local write fails after Pagar.me answered", async () => {
    await expect(
      repository.changeInLock(siteId, holderId, async () => ({
        ...nextAccount,
        // Breaks receiving_destination_mask_check on the insert.
        maskedAccount: `Conta **** ${"1".repeat(130)}`,
      })),
    ).rejects.toThrow();
    expect(await destinations()).toEqual([
      expect.objectContaining({ version: 1, isCurrent: true }),
    ]);
    expect(await changes()).toEqual([]);
  });

  it("changes nothing when Pagar.me refuses", async () => {
    await expect(
      repository.changeInLock(siteId, holderId, async () => {
        throw new Error("refused");
      }),
    ).rejects.toThrow("refused");
    expect(await destinations()).toHaveLength(1);
    expect(await changes()).toEqual([]);
  });

  it("refuses anyone but the receiving holder before dispatching", async () => {
    let dispatched = false;
    await expect(
      repository.changeInLock(siteId, otherId, async () => {
        dispatched = true;
        return nextAccount;
      }),
    ).rejects.toMatchObject({ status: 403, code: "RECIPIENT_REQUIRED" });
    expect(dispatched).toBe(false);
  });

  it.each(["PROCESSING", "UNKNOWN", "REQUESTED"] as const)(
    "blocks the change while a %s withdrawal holds balance",
    async (state) => {
      await withdrawal(state);
      await expect(repository.read(siteId)).resolves.toMatchObject({
        changeBlock: "WITHDRAWAL_IN_FLIGHT",
      });
      let dispatched = false;
      const error = await repository
        .changeInLock(siteId, holderId, async () => {
          dispatched = true;
          return nextAccount;
        })
        .catch((cause) => cause);
      expect(error).toBeInstanceOf(ReceivingBankAccountChangeError);
      expect(error).toMatchObject({
        status: 409,
        code: "BANK_ACCOUNT_CHANGE_BLOCKED",
      });
      expect(dispatched).toBe(false);
    },
  );

  it("blocks the change while a withdrawal stays unresolved for an operator", async () => {
    await connection.db.insert(financialOperatorAlert).values({
      id: `${fixture}-alert`,
      kind: "WITHDRAWAL_UNRESOLVED",
      severity: "critical",
      environment: "sandbox",
      siteId,
      accountId,
      paymentReference: `${fixture}-transfer`,
    });
    await expect(repository.read(siteId)).resolves.toMatchObject({
      changeBlock: "WITHDRAWAL_IN_FLIGHT",
    });
  });

  it("blocks the change for an unresolved withdrawal alert without a reference", async () => {
    await connection.db.insert(financialOperatorAlert).values({
      id: `${fixture}-alert-unreferenced`,
      kind: "WITHDRAWAL_UNRESOLVED",
      severity: "critical",
      environment: "sandbox",
      siteId,
      accountId,
      paymentReference: null,
    });
    await expect(repository.read(siteId)).resolves.toMatchObject({
      changeBlock: "WITHDRAWAL_IN_FLIGHT",
    });
  });

  it("does not block the change for a ledger gap reported to operators", async () => {
    // A gap is about balances, not about a transfer in flight.
    await connection.db.insert(financialOperatorAlert).values({
      id: `${fixture}-gap`,
      kind: "WITHDRAWAL_UNRESOLVED",
      severity: "warning",
      environment: "sandbox",
      siteId,
      accountId,
      paymentReference: `ledger-gap:${siteId}:${accountId}`,
    });
    await expect(repository.read(siteId)).resolves.toMatchObject({
      changeBlock: null,
    });
  });

  it("lets settled withdrawals through", async () => {
    await withdrawal("COMPLETED");
    await withdrawal("FAILED");
    await expect(repository.read(siteId)).resolves.toMatchObject({
      changeBlock: null,
    });
  });

  it("serializes concurrent changes on the site lock", async () => {
    let release = () => {};
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    let entered = () => {};
    const firstEntered = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const order: string[] = [];
    const first = repository.changeInLock(siteId, holderId, async () => {
      entered();
      order.push("first");
      await pending;
      return nextAccount;
    });
    await firstEntered;
    const second = repository.changeInLock(siteId, holderId, async (locked) => {
      order.push(`second saw v${locked.destination?.version}`);
      return {
        id: "ba_fixtureBankAcct03",
        maskedAccount: "Conta **** 5555",
        bankCode: "341",
        accountLastDigits: "55",
      };
    });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(order).toEqual(["first"]);
    release();
    await first;
    await second;
    expect(order).toEqual(["first", "second saw v2"]);
    expect((await changes()).map((row) => row.destinationVersion)).toEqual([
      2, 3,
    ]);
  });

  it("converges the account Pagar.me holds once, as a provider reconcile", async () => {
    const first = await repository.converge(siteId, nextAccount, null);
    expect(first.changed).toBe(true);
    expect(first.state.destination?.version).toBe(2);
    const again = await repository.converge(siteId, nextAccount, null);
    expect(again.changed).toBe(false);
    expect(await changes()).toEqual([
      expect.objectContaining({
        source: "PROVIDER_RECONCILE",
        outcome: "RECONCILED",
        actorUserId: null,
        previousVersion: 1,
        destinationVersion: 2,
      }),
    ]);
    const current = await connection.db
      .select({ version: receivingDestination.version })
      .from(receivingDestination)
      .where(
        and(
          eq(receivingDestination.siteId, siteId),
          eq(receivingDestination.isCurrent, true),
        ),
      );
    expect(current).toEqual([{ version: 2 }]);
  });

  it("attributes a converged change to the holder who asked for it", async () => {
    await repository.converge(siteId, nextAccount, { actorUserId: holderId });
    expect(await changes()).toEqual([
      expect.objectContaining({
        source: "HOLDER_REQUEST",
        actorUserId: holderId,
      }),
    ]);
  });

  it("audits a refused attempt without touching the destination", async () => {
    await repository.recordAttempt({
      siteId,
      actorUserId: holderId,
      outcome: "REJECTED",
      bankCode: "001",
      accountLastDigits: "69",
      providerStatus: 422,
    });
    expect(await changes()).toEqual([
      {
        source: "HOLDER_REQUEST",
        outcome: "REJECTED",
        bankCode: "001",
        accountLastDigits: "69",
        actorUserId: holderId,
        previousVersion: 1,
        destinationVersion: null,
        previousMaskedDescriptor: "Conta **** 3456",
        maskedDescriptor: null,
      },
    ]);
    expect(await destinations()).toHaveLength(1);
  });
});
