import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  createDatabaseConnection,
  type DatabaseConnection,
  verifyDatabaseConnection,
} from "@entrelacos/database";
import {
  financialEventInbox,
  financialLedgerEntry,
  financialOperation,
  financialOperatorAlert,
  giftCardSettlement,
  giftItem,
  giftPaymentRecord,
  receivingAccount,
  receivingAnticipationCheck,
  receivingDestination,
  receivingVerificationEvidence,
  site,
  siteTerm,
  user,
} from "@entrelacos/database/schema";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { nextReleaseSummary, pendingCardReleases } from "./cardReleaseStatus";
import {
  expectedCardReleaseOn,
  firstCardSettlementCheckAt,
} from "./cardSettlementCheck";
import {
  type CardSettlementFeeEvent,
  createCardSettlementProcessor,
  createCardSettlementStore,
  realignCardSettlementChecks,
  sweepMissingCardSettlements,
} from "./cardSettlementRepository";
import { resolveFinancialOperatorAlert } from "./financialOperatorAlertRepository";
import { createFinancialOverviewRepository } from "./financialOverviewRepository";
import { createGiftPaymentComposition } from "./giftPaymentComposition";
import type { GiftPaymentConfig } from "./giftPaymentConfig";
import { unresolvedGiftPaymentSql } from "./giftPaymentRestrictions";
import type { GiftPaymentWorker } from "./giftPaymentWorker";

// End to end against the test PostgreSQL with Pagar.me answered by v5
// fixtures: checkout → webhook → worker (re-read) → ledger; duplicates,
// refunds, chargebacks and the reconciliation sweep. No network is used.
let connection: DatabaseConnection | undefined;
function database() {
  if (!connection) throw new Error("Test database unavailable");
  return connection.db;
}
beforeAll(async () => {
  connection = createDatabaseConnection({ target: "test" });
  await verifyDatabaseConnection(connection);
});
afterAll(async () => {
  await connection?.close();
});

const webhookUser = "entrelacos-webhook";
const webhookPassword = "w".repeat(40);
const authorization = `Basic ${Buffer.from(`${webhookUser}:${webhookPassword}`).toString("base64")}`;
const config: Exclude<GiftPaymentConfig, { mode: "disabled" }> = {
  mode: "sandbox",
  providerMode: "test",
  applicationEnvironment: "test",
  secretKey: "sk_test_fixtureSecretKey",
  platformRecipientId: "rp_platformFixture01",
  webhookBasicUser: webhookUser,
  webhookCredentialsHash: createHash("sha256")
    .update(`${webhookUser}:${webhookPassword}`)
    .digest("hex"),
};
const buyer = {
  name: "Maria Convidada",
  email: "maria@example.com",
  cpf: "12345678909",
  phone: "11987654321",
};

function fixtureJson(name: string): Record<string, unknown> {
  return JSON.parse(
    readFileSync(
      new URL(`./__fixtures__/pagarme/${name}.json`, import.meta.url),
      "utf8",
    ),
  );
}

type Order = Record<string, unknown> & {
  charges: Record<string, unknown>[];
};

/** A tiny in-memory Pagar.me answering POST/GET /orders from the fixtures. */
function fakePagarme() {
  const orders = new Map<string, Order>();
  const calls: string[] = [];
  // Couple payables per charge id, and the anticipation settings read back.
  const payables = new Map<string, Record<string, unknown>[]>();
  const recipient: { settings: Record<string, unknown> } = {
    settings: { enabled: true, type: "1025", delay: 1, volume_percentage: 100 },
  };
  const fetch = vi.fn(
    async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input));
      const method = init?.method ?? "GET";
      calls.push(`${method} ${url.pathname}${url.search}`);
      const reply = (status: number, body: unknown) =>
        new Response(JSON.stringify(body), {
          status,
          headers: { "content-type": "application/json" },
        });
      if (method === "POST" && url.pathname === "/core/v5/orders") {
        const body = JSON.parse(String(init?.body));
        const payment = body.payments[0];
        const template = fixtureJson(
          payment.payment_method === "pix"
            ? "order-pix-pending"
            : payment.credit_card?.card_token === "token_declined"
              ? "order-card-failed"
              : "order-card-paid",
        ) as Order;
        const id = `or_${randomUUID().replaceAll("-", "")}`;
        const charge = template.charges[0];
        const transaction = charge.last_transaction as Record<string, unknown>;
        const order: Order = {
          ...template,
          id,
          code: body.code,
          amount: payment.amount,
          charges: [
            {
              ...charge,
              id: `ch_${randomUUID().replaceAll("-", "")}`,
              code: body.code,
              amount: payment.amount,
              ...(charge.paid_amount ? { paid_amount: payment.amount } : {}),
              last_transaction: {
                ...transaction,
                ...(payment.credit_card?.card_token === "token_declined"
                  ? { acquirer_return_code: "51" }
                  : {}),
                amount: payment.amount,
                ...(payment.pix
                  ? {
                      expires_at: new Date(
                        Date.now() + payment.pix.expires_in * 1000,
                      ).toISOString(),
                    }
                  : {}),
                split: payment.split.map((rule: Record<string, unknown>) => ({
                  type: rule.type,
                  amount: rule.amount,
                  recipient: { id: rule.recipient_id },
                  options: rule.options,
                })),
              },
            },
          ],
        };
        orders.set(id, order);
        return reply(200, order);
      }
      const match = /^\/core\/v5\/orders\/(or_[A-Za-z0-9]+)$/.exec(
        url.pathname,
      );
      if (method === "GET" && match) {
        const order = orders.get(match[1]);
        return order ? reply(200, order) : reply(404, { message: "Not found" });
      }
      if (method === "GET" && url.pathname === "/core/v5/payables") {
        const chargeId = url.searchParams.get("charge_id") ?? "";
        const recipientId = url.searchParams.get("recipient_id");
        // Pagar.me lists the payables of the requested recipient only.
        const data = (payables.get(chargeId) ?? []).filter(
          (payable) => !recipientId || payable.recipient_id === recipientId,
        );
        return reply(200, { data, paging: {} });
      }
      const recipientPath =
        /^\/core\/v5\/recipients\/(rp_[A-Za-z0-9]+)(\/automatic-anticipation-settings)?$/.exec(
          url.pathname,
        );
      if (recipientPath && method === "PATCH" && recipientPath[2]) {
        recipient.settings = JSON.parse(String(init?.body));
        return reply(200, {});
      }
      if (recipientPath && method === "GET" && !recipientPath[2]) {
        const { gateway_recipients: _gateways, ...active } =
          fixtureJson("recipient-active");
        return reply(200, {
          ...active,
          id: recipientPath[1],
          automatic_anticipation_settings: recipient.settings,
        });
      }
      if (method === "GET" && url.pathname === "/core/v5/orders") {
        const code = url.searchParams.get("code");
        return reply(200, {
          data: [...orders.values()].filter((order) => order.code === code),
        });
      }
      return reply(404, { message: "Not found" });
    },
  );
  function setStatus(
    orderId: string,
    orderStatus: string,
    chargeStatus: string,
  ) {
    const order = orders.get(orderId) as Order;
    order.status = orderStatus;
    order.charges[0].status = chargeStatus;
    if (chargeStatus === "paid") order.charges[0].paid_amount = order.amount;
  }
  return { fetch, orders, calls, setStatus, payables, recipient };
}

async function receivingFixture() {
  const siteId = randomUUID();
  const operatorUserId = randomUUID();
  const accountId = randomUUID();
  const recipientId = `rp_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
  const operatorReference = randomUUID();
  const bankReference = `ba_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
  const giftId = randomUUID();
  const observedAt = new Date(Date.now() - 1_000);
  const db = database();
  await db.insert(user).values({
    id: operatorUserId,
    name: "Synthetic couple recipient",
    email: `${operatorUserId}@example.test`,
    role: "SITE_ADMIN",
    state: "ACTIVE",
  });
  await db.insert(site).values({
    id: siteId,
    repositorySlug: `pagarme-orders-${siteId}`,
    provisioningKey: `pagarme-orders:${siteId}`,
    displayName: "Pagar.me orders fixture",
    partnerOneName: "Fixture One",
    partnerTwoName: "Fixture Two",
    eventDate: "2027-05-22",
    lifecycle: "ACTIVE",
    publicationState: "PUBLISHED",
    isDemo: true,
  });
  await db.insert(siteTerm).values({
    id: randomUUID(),
    siteId,
    startsOn: "2020-01-01",
    endsOn: "2099-12-31",
    approvedAt: observedAt,
  });
  await db.insert(receivingAccount).values({
    id: accountId,
    siteId,
    provider: "PAGARME",
    environment: "sandbox",
    operatorUserId,
    operatorReference,
    accountReference: recipientId,
    recipientReference: recipientId,
    providerAccountState: "APPROVED",
    receivingCapability: true,
    withdrawalCapability: true,
    commercialEnabled: true,
    isCurrent: true,
    observedAt,
    createdAt: observedAt,
    updatedAt: observedAt,
  });
  await db.insert(receivingDestination).values({
    id: randomUUID(),
    siteId,
    accountId,
    environment: "sandbox",
    version: 1,
    bankReference,
    bankState: "VERIFIED",
    isCurrent: true,
    createdAt: observedAt,
  });
  const evidenceId = randomUUID();
  await db.insert(receivingVerificationEvidence).values({
    id: evidenceId,
    siteId,
    accountId,
    environment: "sandbox",
    destinationVersion: 1,
    accountReference: recipientId,
    operatorReference,
    recipientReference: recipientId,
    bankReference,
    verificationStatus: "VERIFIED",
    provenance: "SIMULATION",
    verificationReference: `pagarme-orders:${evidenceId}`,
    providerAccountState: "APPROVED",
    bankState: "VERIFIED",
    receivingCapability: true,
    withdrawalCapability: true,
    commercialEnabled: true,
    observedAt,
    bankObservedAt: observedAt,
    createdAt: observedAt,
  });
  await db.insert(giftItem).values({
    id: giftId,
    siteId,
    title: "Jantar no Porto",
    description: "",
    nominalCents: 10_000,
    currency: "BRL",
    publicationState: "PUBLISHED",
    sortOrder: 0,
  });
  return { siteId, accountId, recipientId, giftId };
}

function compose(
  options: { now?: () => Date; settings?: GiftPaymentConfig } = {},
) {
  const pagarme = fakePagarme();
  let worker: GiftPaymentWorker | undefined;
  let nextDueAt: (() => Promise<number | null>) | undefined;
  const wake = vi.fn();
  const refreshReceiving = vi.fn(async () => {});
  const composition = createGiftPaymentComposition(options.settings ?? config, {
    db: database(),
    fetch: pagarme.fetch as typeof globalThis.fetch,
    refreshReceiving,
    ...(options.now ? { now: options.now } : {}),
    createWorkerLoop: (loop) => {
      worker = loop.worker;
      nextDueAt = loop.nextDueAt;
      return { start: async () => {}, wake, stop: async () => {} };
    },
  });
  const ports = composition.ports;
  if (!ports.giftPayments || !ports.pagarmeWebhook || !worker || !nextDueAt)
    throw new Error("Composition unavailable");
  return {
    pagarme,
    nextDueAt,
    wake,
    refreshReceiving,
    payments: ports.giftPayments,
    webhook: ports.pagarmeWebhook,
    worker,
    close: () => composition.close(),
  };
}

async function checkout(
  app: ReturnType<typeof compose>,
  siteId: string,
  giftId: string,
  method: "PIX" | "CREDIT_CARD" = "PIX",
  cardToken = "token_fixture123",
) {
  const installments = method === "PIX" ? 1 : 6;
  const quote = await app.payments.createQuote(siteId, {
    giftId,
    method,
    ...(method === "CREDIT_CARD" ? { installmentCount: installments } : {}),
  });
  const recovery = {
    quoteId: quote.id,
    requestId: randomUUID(),
    recoveryToken: `${randomUUID().replaceAll("-", "").padEnd(42, "x")}A`,
  };
  const created = await app.payments.createCheckout(siteId, {
    ...recovery,
    method,
    installments,
    ...(method === "CREDIT_CARD"
      ? {
          cardToken,
          billingAddress: {
            zipCode: "01310100",
            street: "Avenida Paulista",
            streetNumber: "1000",
            neighborhood: "Bela Vista",
            city: "São Paulo",
            state: "SP",
          },
        }
      : {}),
    buyer,
  });
  const providerOrderId = [...app.pagarme.orders.values()].find(
    (order) => order.code === created.checkoutId,
  )?.id as string;
  return { quote, recovery, created, providerOrderId };
}

function event(
  type: string,
  orderId: string,
  code: string,
  chargeId?: string,
  id = `hook_${randomUUID().replaceAll("-", "")}`,
) {
  const data = type.startsWith("order.")
    ? { id: orderId, code, charges: chargeId ? [{ id: chargeId }] : [] }
    : { id: chargeId, order: { id: orderId, code } };
  return JSON.stringify({ id, type, data });
}

async function drain(worker: GiftPaymentWorker) {
  const kinds: string[] = [];
  for (let index = 0; index < 50; index++) {
    const { kind } = await worker.processNextReceivedPayment();
    kinds.push(kind);
    if (kind === "IDLE") break;
  }
  return kinds;
}

async function ledger(siteId: string) {
  return database()
    .select({
      kind: financialLedgerEntry.kind,
      direction: financialLedgerEntry.direction,
      amountCents: financialLedgerEntry.amountCents,
      eventId: financialLedgerEntry.eventId,
      compensatesEntryId: financialLedgerEntry.compensatesEntryId,
    })
    .from(financialLedgerEntry)
    .where(eq(financialLedgerEntry.siteId, siteId))
    .orderBy(financialLedgerEntry.createdAt);
}

describe("Pagar.me checkout, webhook and ledger on PostgreSQL", () => {
  it("credits the couple once after order.paid, re-reading the order first", async () => {
    const fixture = await receivingFixture();
    const app = compose();
    const { created, recovery, providerOrderId } = await checkout(
      app,
      fixture.siteId,
      fixture.giftId,
    );
    expect(created.status).toBe("AWAITING_PAYMENT");
    expect(created.pix?.qrCode).toContain("br.gov.bcb.pix");
    const order = app.pagarme.orders.get(providerOrderId) as Order;
    expect(order.amount).toBe(10369);
    app.pagarme.setStatus(providerOrderId, "paid", "paid");
    const body = event(
      "order.paid",
      providerOrderId,
      created.checkoutId,
      String(order.charges[0].id),
    );
    await expect(app.webhook.receive(authorization, body)).resolves.toEqual({
      accepted: true,
    });
    // Duplicate delivery: 200, stored once.
    await expect(app.webhook.receive(authorization, body)).resolves.toEqual({
      accepted: true,
    });
    const inbox = await database()
      .select({
        id: financialEventInbox.id,
        type: financialEventInbox.eventType,
      })
      .from(financialEventInbox)
      .where(eq(financialEventInbox.siteId, fixture.siteId));
    expect(inbox).toHaveLength(1);
    expect(inbox[0].type).toBe("ORDER_PAID");
    app.pagarme.calls.length = 0;
    expect(await drain(app.worker)).toContain("POSTED");
    expect(app.pagarme.calls).toContain(
      `GET /core/v5/orders/${providerOrderId}`,
    );
    expect(await ledger(fixture.siteId)).toEqual([
      {
        kind: "GIFT_RECEIVED",
        direction: "CREDIT",
        amountCents: 10_000,
        eventId: inbox[0].id,
        compensatesEntryId: null,
      },
    ]);
    const [payment] = await database()
      .select()
      .from(giftPaymentRecord)
      .where(eq(giftPaymentRecord.siteId, fixture.siteId));
    expect(payment).toMatchObject({
      providerPaymentReference: order.charges[0].id,
      providerStatus: "RECEIVED",
      verificationStatus: "VERIFIED",
      grossCents: 10369,
      commissionCents: 200,
      recipientNetCents: 10_000,
      processingCents: 169,
      splitFixedCents: 10_000,
      splitProviderReference: fixture.recipientId,
      platformNetCents: 369,
    });
    expect(
      await app.payments.getStatus(fixture.siteId, recovery),
    ).toMatchObject({ state: "RECEIVED", pix: null });
    // The couple's stored totals read the Pagar.me receipt.
    const totals = await createFinancialOverviewRepository(database(), {
      environment: "sandbox",
      applicationEnvironment: "test",
      now: () => new Date(),
    }).loadStoredTotals({
      provider: "PAGARME",
      siteId: fixture.siteId,
      accountBindingId: fixture.accountId,
      accountReference: fixture.recipientId,
      environment: "sandbox",
    });
    expect(totals?.totals).toMatchObject({
      nominalReceivedCents: 10_000,
      netReceivedCents: 10_000,
      commissionCents: 200,
      processingCents: 169,
    });
    // A replayed webhook after processing never posts again.
    await app.webhook.receive(
      authorization,
      event(
        "charge.paid",
        providerOrderId,
        created.checkoutId,
        String(order.charges[0].id),
      ),
    );
    await drain(app.worker);
    expect(await ledger(fixture.siteId)).toHaveLength(1);
    await app.close();
  });

  it("refuses unauthenticated webhooks with 401 and stores nothing", async () => {
    const fixture = await receivingFixture();
    const app = compose();
    const { created, providerOrderId } = await checkout(
      app,
      fixture.siteId,
      fixture.giftId,
    );
    const body = event("order.paid", providerOrderId, created.checkoutId);
    for (const header of [
      undefined,
      `Basic ${Buffer.from(`${webhookUser}:wrong-password`).toString("base64")}`,
    ]) {
      await expect(app.webhook.receive(header, body)).rejects.toMatchObject({
        status: 401,
      });
    }
    expect(
      await database()
        .select()
        .from(financialEventInbox)
        .where(eq(financialEventInbox.siteId, fixture.siteId)),
    ).toHaveLength(0);
    await app.close();
  });

  it("debits a refund once and opens a refund alert", async () => {
    const fixture = await receivingFixture();
    const app = compose();
    const { created, recovery, providerOrderId } = await checkout(
      app,
      fixture.siteId,
      fixture.giftId,
      "CREDIT_CARD",
    );
    // The card was decided in the creating call: the worker re-reads and posts.
    await drain(app.worker);
    expect(await ledger(fixture.siteId)).toHaveLength(1);
    const order = app.pagarme.orders.get(providerOrderId) as Order;
    const chargeId = String(order.charges[0].id);
    // Documented v5 shape: the charge reads `canceled`, its last
    // transaction `refunded` (there is no `refunded` charge status).
    app.pagarme.setStatus(providerOrderId, "canceled", "canceled");
    order.charges[0].canceled_amount = order.amount;
    (order.charges[0].last_transaction as Record<string, unknown>).status =
      "refunded";
    await app.webhook.receive(
      authorization,
      event("charge.refunded", providerOrderId, created.checkoutId, chargeId),
    );
    await drain(app.worker);
    await app.webhook.receive(
      authorization,
      event("order.canceled", providerOrderId, created.checkoutId),
    );
    await drain(app.worker);
    const entries = await ledger(fixture.siteId);
    expect(
      entries.map((entry) => [entry.kind, entry.direction, entry.amountCents]),
    ).toEqual([
      ["GIFT_RECEIVED", "CREDIT", 10_000],
      ["GIFT_REFUNDED", "DEBIT", 10_000],
    ]);
    expect(entries[1].compensatesEntryId).not.toBeNull();
    const alerts = await database()
      .select({
        kind: financialOperatorAlert.kind,
        severity: financialOperatorAlert.severity,
      })
      .from(financialOperatorAlert)
      .where(
        and(
          eq(financialOperatorAlert.siteId, fixture.siteId),
          eq(financialOperatorAlert.paymentReference, chargeId),
        ),
      );
    expect(alerts).toEqual([{ kind: "GIFT_REFUNDED", severity: "warning" }]);
    expect(
      await app.payments.getStatus(fixture.siteId, recovery),
    ).toMatchObject({ state: "REFUNDED" });

    // The compensated refund no longer blocks withdrawals or the overview.
    const blocking = async () =>
      Number(
        (
          await database().execute(sql`SELECT COUNT(*)::int AS n
            FROM ${giftPaymentRecord} p WHERE p.site_id = ${fixture.siteId}
              AND ${unresolvedGiftPaymentSql}`)
        ).rows[0].n,
      );
    expect(await blocking()).toBe(0);
    const overview = createFinancialOverviewRepository(database(), {
      environment: "sandbox",
      applicationEnvironment: "test",
      now: () => new Date(),
    });
    const totals = await overview.loadStoredTotals({
      provider: "PAGARME",
      siteId: fixture.siteId,
      accountBindingId: fixture.accountId,
      accountReference: fixture.recipientId,
      environment: "sandbox",
    });
    expect(totals?.unresolvedFinancialEventCount).toBe(0);
    expect(totals?.totals).toMatchObject({
      netReceivedCents: 10_000,
      refundedCents: 10_000,
    });

    // The couple had already spent the money: the account ledger is negative
    // and the refund blocks again until the balance is covered.
    const [payment] = await database()
      .select({ id: giftPaymentRecord.id })
      .from(giftPaymentRecord)
      .where(eq(giftPaymentRecord.siteId, fixture.siteId));
    const shortfall = randomUUID();
    await database()
      .insert(financialLedgerEntry)
      .values({
        id: shortfall,
        siteId: fixture.siteId,
        accountId: fixture.accountId,
        environment: "sandbox",
        effectKey: `TEST_SHORTFALL:${shortfall}`,
        kind: "TEST_SHORTFALL",
        direction: "DEBIT",
        currency: "BRL",
        amountCents: 5_000,
        paymentId: payment.id,
      });
    expect(await blocking()).toBe(1);
    // A later gift covers the shortfall: the block clears by itself.
    await checkout(app, fixture.siteId, fixture.giftId, "CREDIT_CARD");
    await drain(app.worker);
    expect(await blocking()).toBe(0);
    // Uncovered again: only an explicit operator decision clears it.
    await database()
      .update(financialLedgerEntry)
      .set({ amountCents: 50_000 })
      .where(eq(financialLedgerEntry.id, shortfall));
    expect(await blocking()).toBe(1);
    await resolveFinancialOperatorAlert(database(), {
      environment: "sandbox",
      kind: "GIFT_REFUNDED",
      paymentReference: chargeId,
      note: "Refund absorbed by the platform",
    });
    expect(await blocking()).toBe(0);
    await app.close();
  });

  it("debits a chargeback (charge.chargeback spelling) and opens a critical alert", async () => {
    const fixture = await receivingFixture();
    const app = compose();
    const { created, providerOrderId } = await checkout(
      app,
      fixture.siteId,
      fixture.giftId,
      "CREDIT_CARD",
    );
    await drain(app.worker);
    const order = app.pagarme.orders.get(providerOrderId) as Order;
    const chargeId = String(order.charges[0].id);
    app.pagarme.setStatus(providerOrderId, "paid", "chargedback");
    await app.webhook.receive(
      authorization,
      event("charge.chargeback", providerOrderId, created.checkoutId, chargeId),
    );
    await drain(app.worker);
    expect(
      (await ledger(fixture.siteId)).map((entry) => [
        entry.kind,
        entry.direction,
      ]),
    ).toEqual([
      ["GIFT_RECEIVED", "CREDIT"],
      ["GIFT_CHARGEBACK", "DEBIT"],
    ]);
    const alerts = await database()
      .select({
        kind: financialOperatorAlert.kind,
        severity: financialOperatorAlert.severity,
      })
      .from(financialOperatorAlert)
      .where(eq(financialOperatorAlert.paymentReference, chargeId));
    expect(alerts).toEqual([{ kind: "GIFT_CHARGEBACK", severity: "critical" }]);
    await app.close();
  });

  it("answers the create call with the card decision, not AWAITING_PAYMENT", async () => {
    const fixture = await receivingFixture();
    const app = compose();
    const paid = await checkout(
      app,
      fixture.siteId,
      fixture.giftId,
      "CREDIT_CARD",
    );
    expect(paid.created.status).toBe("RECEIVED");
    const declined = await checkout(
      app,
      fixture.siteId,
      fixture.giftId,
      "CREDIT_CARD",
      "token_declined",
    );
    expect(declined.created).toMatchObject({
      status: "CLOSED_UNPAID",
      decline: { reason: "ISSUER", noCaptureConfirmed: true },
    });
    const [operation] = await database()
      .select({ lastErrorCode: financialOperation.lastErrorCode })
      .from(financialOperation)
      .where(eq(financialOperation.id, declined.created.checkoutId));
    expect(operation?.lastErrorCode).toBe("CARD_DECLINED_ISSUER_NO_CAPTURE");
    expect(
      await app.payments.getStatus(fixture.siteId, declined.recovery),
    ).toMatchObject({
      state: "CLOSED_UNPAID",
      closedReason: "FAILED",
      decline: { reason: "ISSUER", noCaptureConfirmed: true },
    });
    await app.close();
  });

  it("debits a chargeback.received event that only names the charge", async () => {
    const fixture = await receivingFixture();
    const app = compose();
    const { providerOrderId } = await checkout(
      app,
      fixture.siteId,
      fixture.giftId,
      "CREDIT_CARD",
    );
    await drain(app.worker);
    const order = app.pagarme.orders.get(providerOrderId) as Order;
    const chargeId = String(order.charges[0].id);
    app.pagarme.setStatus(providerOrderId, "paid", "chargedback");
    await app.webhook.receive(
      authorization,
      JSON.stringify({
        id: `hook_${randomUUID().replaceAll("-", "")}`,
        type: "chargeback.received",
        data: { disputeId: "12345", chargeId, status: "OPEN" },
      }),
    );
    await drain(app.worker);
    expect((await ledger(fixture.siteId)).map((entry) => entry.kind)).toEqual([
      "GIFT_RECEIVED",
      "GIFT_CHARGEBACK",
    ]);
    const alerts = await database()
      .select({ kind: financialOperatorAlert.kind })
      .from(financialOperatorAlert)
      .where(eq(financialOperatorAlert.paymentReference, chargeId));
    expect(alerts).toEqual([{ kind: "GIFT_CHARGEBACK" }]);
    await app.close();
  });

  it("finds a chargeback on a paid order whose webhook never arrived", async () => {
    const fixture = await receivingFixture();
    const app = compose();
    const { created, providerOrderId } = await checkout(
      app,
      fixture.siteId,
      fixture.giftId,
      "CREDIT_CARD",
    );
    await drain(app.worker);
    expect(await ledger(fixture.siteId)).toHaveLength(1);
    const order = app.pagarme.orders.get(providerOrderId) as Order;
    const chargeId = String(order.charges[0].id);
    app.pagarme.setStatus(providerOrderId, "paid", "chargedback");
    // Paid two days ago; put this operation first in the sweep order.
    await database().execute(sql`UPDATE ${giftPaymentRecord}
      SET created_at = now() - interval '2 days', observed_at = now() - interval '2 days'
      WHERE site_id = ${fixture.siteId}`);
    await database().execute(sql`UPDATE financial_operation
      SET next_attempt_at = '2000-01-01T00:00:00Z'
      WHERE id = ${created.checkoutId} AND site_id = ${fixture.siteId}`);
    const mine = () =>
      app.pagarme.calls.filter((call) => call.includes(providerOrderId));
    app.pagarme.calls.length = 0;
    await drain(app.worker);
    expect(mine()).toContain(`GET /core/v5/orders/${providerOrderId}`);
    expect(
      (await ledger(fixture.siteId)).map((entry) => [
        entry.kind,
        entry.direction,
      ]),
    ).toEqual([
      ["GIFT_RECEIVED", "CREDIT"],
      ["GIFT_CHARGEBACK", "DEBIT"],
    ]);
    const alerts = await database()
      .select({ kind: financialOperatorAlert.kind })
      .from(financialOperatorAlert)
      .where(eq(financialOperatorAlert.paymentReference, chargeId));
    expect(alerts).toEqual([{ kind: "GIFT_CHARGEBACK" }]);
    // Reversed: the daily sweep stops re-reading it.
    await database().execute(sql`UPDATE financial_operation
      SET next_attempt_at = '2000-01-01T00:00:00Z'
      WHERE id = ${created.checkoutId} AND site_id = ${fixture.siteId}`);
    app.pagarme.calls.length = 0;
    await drain(app.worker);
    expect(mine()).toEqual([]);
    await app.close();
  });

  it("does not sweep a paid order of a previous provider's account", async () => {
    const fixture = await receivingFixture();
    const app = compose();
    const { created, providerOrderId } = await checkout(
      app,
      fixture.siteId,
      fixture.giftId,
      "CREDIT_CARD",
    );
    await drain(app.worker);
    expect(await ledger(fixture.siteId)).toHaveLength(1);
    // The site moved on: this paid order now belongs to a legacy ASAAS
    // account, which Pagar.me cannot read and no worker can resolve.
    await database().execute(sql`UPDATE ${receivingAccount}
      SET provider = 'ASAAS', is_current = false
      WHERE id = ${fixture.accountId} AND site_id = ${fixture.siteId}`);
    await database().execute(sql`UPDATE ${giftPaymentRecord}
      SET created_at = now() - interval '2 days', observed_at = now() - interval '2 days'
      WHERE site_id = ${fixture.siteId}`);
    await database().execute(sql`UPDATE financial_operation
      SET next_attempt_at = '2000-01-01T00:00:00Z'
      WHERE id = ${created.checkoutId} AND site_id = ${fixture.siteId}`);
    const inbox = () =>
      database()
        .select({ eventType: financialEventInbox.eventType })
        .from(financialEventInbox)
        .where(eq(financialEventInbox.siteId, fixture.siteId));
    const before = await inbox();
    app.pagarme.calls.length = 0;
    await drain(app.worker);
    expect(
      app.pagarme.calls.filter((call) => call.includes(providerOrderId)),
    ).toEqual([]);
    expect(await inbox()).toEqual(before);
    await app.close();
  });

  it("reconciles a checkout pending for more than 10 minutes through GET /orders/{id}", async () => {
    const fixture = await receivingFixture();
    let clock = new Date();
    const app = compose({ now: () => clock });
    const { created, providerOrderId, recovery } = await checkout(
      app,
      fixture.siteId,
      fixture.giftId,
    );
    // Paid at Pagar.me, but the webhook was lost.
    app.pagarme.setStatus(providerOrderId, "paid", "paid");
    // Other suites share this database: assert only on this fixture.
    const mine = () =>
      app.pagarme.calls.filter((call) => call.includes(providerOrderId));
    await drain(app.worker);
    expect(mine()).toEqual([]);
    expect(await ledger(fixture.siteId)).toHaveLength(0);
    clock = new Date(clock.getTime() + 9 * 60_000);
    await drain(app.worker);
    expect(await ledger(fixture.siteId)).toHaveLength(0);
    clock = new Date(clock.getTime() + 2 * 60_000);
    app.pagarme.calls.length = 0;
    expect(await drain(app.worker)).toContain("POSTED");
    expect(mine()).toEqual([`GET /core/v5/orders/${providerOrderId}`]);
    expect(await ledger(fixture.siteId)).toMatchObject([
      { kind: "GIFT_RECEIVED", amountCents: 10_000 },
    ]);
    const status = await app.payments.getStatus(fixture.siteId, recovery);
    expect(status).toMatchObject({
      checkoutId: created.checkoutId,
      state: "RECEIVED",
    });
    // Once paid, the sweep leaves it alone.
    clock = new Date(clock.getTime() + 20 * 60_000);
    app.pagarme.calls.length = 0;
    await drain(app.worker);
    expect(mine()).toEqual([]);
    await app.close();
  });

  it("closes an expired Pix order canceled by Pagar.me", async () => {
    const fixture = await receivingFixture();
    let clock = new Date();
    const app = compose({ now: () => clock });
    const { created, providerOrderId, recovery } = await checkout(
      app,
      fixture.siteId,
      fixture.giftId,
    );
    app.pagarme.setStatus(providerOrderId, "canceled", "canceled");
    clock = new Date(clock.getTime() + 31 * 60_000);
    await app.webhook.receive(
      authorization,
      event("order.canceled", providerOrderId, created.checkoutId),
    );
    await drain(app.worker);
    expect(
      await app.payments.getStatus(fixture.siteId, recovery),
    ).toMatchObject({
      state: "CLOSED_UNPAID",
      closedReason: "EXPIRED",
      mayStartNewAttempt: true,
    });
    expect(await ledger(fixture.siteId)).toHaveLength(0);
    await app.close();
  });

  it("refreshes the recipient on recipient.updated and alerts on unroutable events", async () => {
    const fixture = await receivingFixture();
    const app = compose();
    await app.webhook.receive(
      authorization,
      JSON.stringify({
        id: `hook_${randomUUID().replaceAll("-", "")}`,
        type: "recipient.updated",
        data: { id: fixture.recipientId, status: "active" },
      }),
    );
    await drain(app.worker);
    expect(app.refreshReceiving).toHaveBeenCalledWith(fixture.siteId);
    const unroutable = `hook_${randomUUID().replaceAll("-", "")}`;
    const foreignOrder = `or_${randomUUID().replaceAll("-", "")}`;
    await expect(
      app.webhook.receive(
        authorization,
        JSON.stringify({
          id: unroutable,
          type: "order.paid",
          data: {
            id: foreignOrder,
            code: "unknown-checkout",
            charges: [],
          },
        }),
      ),
    ).resolves.toEqual({ accepted: true });
    // A second event for the same foreign order does not open another alert.
    await app.webhook.receive(
      authorization,
      JSON.stringify({
        id: `hook_${randomUUID().replaceAll("-", "")}`,
        type: "order.canceled",
        data: { id: foreignOrder, code: "unknown-checkout", charges: [] },
      }),
    );
    const alerts = await database()
      .select({
        kind: financialOperatorAlert.kind,
        details: financialOperatorAlert.details,
      })
      .from(financialOperatorAlert)
      .where(
        and(
          eq(financialOperatorAlert.paymentReference, foreignOrder),
          sql`${financialOperatorAlert.resolvedAt} IS NULL`,
        ),
      );
    expect(alerts).toHaveLength(1);
    expect(alerts[0].kind).toBe("UNROUTABLE_PLATFORM_EVENT");
    // The platform's own recipient is not a site event: no alert.
    const platformEvent = `hook_${randomUUID().replaceAll("-", "")}`;
    await app.webhook.receive(
      authorization,
      JSON.stringify({
        id: platformEvent,
        type: "recipient.updated",
        data: { id: config.platformRecipientId, status: "active" },
      }),
    );
    expect(
      await database()
        .select({ id: financialOperatorAlert.id })
        .from(financialOperatorAlert)
        .where(
          sql`${financialOperatorAlert.details}->>'eventId' = ${platformEvent}`,
        ),
    ).toEqual([]);
    expect(unroutable).toMatch(/^hook_/);
    await app.close();
  });
});

// Card release checks (§1.3). Each test parks the queue rows of earlier tests
// so only its own rows can be due.
async function parkCheckQueues() {
  await database().execute(
    sql`UPDATE ${giftCardSettlement} SET next_check_at = NULL, fee_retry_at = NULL, lease_owner = NULL, lease_expires_at = NULL`,
  );
  await database().execute(
    sql`UPDATE ${receivingAnticipationCheck} SET next_check_at = NULL, lease_owner = NULL, lease_expires_at = NULL`,
  );
}

async function settlementOf(siteId: string) {
  return database()
    .select()
    .from(giftCardSettlement)
    .where(eq(giftCardSettlement.siteId, siteId));
}

async function anticipationAlerts(paymentReference: string) {
  return database()
    .select({
      kind: financialOperatorAlert.kind,
      details: financialOperatorAlert.details,
      resolvedAt: financialOperatorAlert.resolvedAt,
    })
    .from(financialOperatorAlert)
    .where(
      and(
        eq(financialOperatorAlert.kind, "ANTICIPATION_DENIED"),
        eq(financialOperatorAlert.paymentReference, paymentReference),
      ),
    );
}

/** A credited card checkout, with helpers to answer its couple payables. */
async function creditedCard(options: { alerts?: boolean } = {}) {
  const clock = { at: new Date() };
  const fixture = await receivingFixture();
  const app = compose({
    now: () => clock.at,
    settings: options.alerts
      ? { ...config, cardSettlementAlertsEnabled: true }
      : config,
  });
  const { created, providerOrderId } = await checkout(
    app,
    fixture.siteId,
    fixture.giftId,
    "CREDIT_CARD",
  );
  await drain(app.worker);
  const order = app.pagarme.orders.get(providerOrderId) as Order;
  const chargeId = String(order.charges[0].id);
  const [payment] = await database()
    .select()
    .from(giftPaymentRecord)
    .where(eq(giftPaymentRecord.siteId, fixture.siteId));
  const coupleCents =
    (payment.recipientNetCents ?? 0) + (payment.anticipationCents ?? 0);
  const expectedReleaseOn = expectedCardReleaseOn(payment.observedAt as Date);
  function setPayables(paymentOn: string, status = "waiting_funds") {
    app.pagarme.payables.set(chargeId, [
      {
        id: 1,
        status,
        amount: coupleCents,
        fee: 0,
        anticipation_fee: 0,
        installment: 1,
        charge_id: chargeId,
        recipient_id: fixture.recipientId,
        // Midnight in São Paulo.
        payment_date: `${paymentOn}T03:00:00Z`,
        type: "credit",
      },
    ]);
  }
  /** Moves the clock to the stored next check and runs the woken cycle. */
  async function runDueCheck() {
    const [row] = await settlementOf(fixture.siteId);
    if (!row?.nextCheckAt) throw new Error("No check scheduled");
    clock.at = row.nextCheckAt;
    await app.nextDueAt();
    await drain(app.worker);
  }
  return {
    fixture,
    app,
    chargeId,
    payment,
    clock,
    created,
    providerOrderId,
    expectedReleaseOn,
    setPayables,
    runDueCheck,
  };
}

function civilDaysAfter(date: string, days: number) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000)
    .toISOString()
    .slice(0, 10);
}

describe("card release and anticipation checks on PostgreSQL", () => {
  it("schedules exactly one release check when a card charge is credited", async () => {
    await parkCheckQueues();
    const card = await creditedCard();
    const { fixture, app, chargeId, payment } = card;
    // A replayed paid event does not schedule a second check.
    await app.webhook.receive(
      authorization,
      event(
        "charge.paid",
        card.providerOrderId,
        card.created.checkoutId,
        chargeId,
      ),
    );
    await drain(app.worker);
    const rows = await settlementOf(fixture.siteId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      paymentId: payment.id,
      chargeReference: chargeId,
      recipientReference: fixture.recipientId,
      state: "SCHEDULED",
      // Capture date in São Paulo + 2 business days, checked at 10:00.
      expectedReleaseOn: card.expectedReleaseOn,
      nextCheckAt: firstCardSettlementCheckAt(card.expectedReleaseOn),
      capturedAt: payment.observedAt,
      attempts: 0,
      installments: [],
    });
    await app.close();
  });

  it("credits a card even when its release check cannot be written, and a later start-up sweep adds it once", async () => {
    await parkCheckQueues();
    // The API may be deployed before Database CD applies 0034.
    await database().execute(
      sql`ALTER TABLE gift_card_settlement RENAME TO gift_card_settlement_hidden`,
    );
    let card: Awaited<ReturnType<typeof creditedCard>>;
    try {
      card = await creditedCard();
    } finally {
      await database().execute(
        sql`ALTER TABLE gift_card_settlement_hidden RENAME TO gift_card_settlement`,
      );
    }
    const { fixture, app, payment } = card;
    expect(await ledger(fixture.siteId)).toEqual([
      expect.objectContaining({ kind: "GIFT_RECEIVED", direction: "CREDIT" }),
    ]);
    const inbox = await database()
      .select({ state: financialEventInbox.state })
      .from(financialEventInbox)
      .where(eq(financialEventInbox.siteId, fixture.siteId));
    expect(inbox.map((row) => row.state)).toEqual(["PROCESSED"]);
    expect(await settlementOf(fixture.siteId)).toEqual([]);
    await app.close();
    // A later start runs the catch-up sweep on its first cycle.
    const restarted = compose();
    await drain(restarted.worker);
    const rows = await settlementOf(fixture.siteId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      paymentId: payment.id,
      state: "SCHEDULED",
      expectedReleaseOn: card.expectedReleaseOn,
      nextCheckAt: firstCardSettlementCheckAt(card.expectedReleaseOn),
    });
    await restarted.close();
    // Running it again inserts nothing.
    expect(
      await sweepMissingCardSettlements(database(), {
        environment: "sandbox",
        now: new Date(),
      }),
    ).toBe(0);
    expect(await settlementOf(fixture.siteId)).toHaveLength(1);
  });

  it("dates a swept check on the bank holiday calendar: a capture on 2026-12-30 is released on 2027-01-05", async () => {
    await parkCheckQueues();
    const card = await creditedCard();
    const { fixture, app, payment } = card;
    await app.close();
    // As if the check was never written: the sweep must date it.
    await database()
      .delete(giftCardSettlement)
      .where(eq(giftCardSettlement.paymentId, payment.id));
    // Wednesday 2026-12-30 at 12:00 in São Paulo; 31/12 and 01/01 are closed.
    await database()
      .update(giftPaymentRecord)
      .set({ observedAt: new Date("2026-12-30T15:00:00.000Z") })
      .where(eq(giftPaymentRecord.id, payment.id));
    const now = new Date("2026-12-30T16:00:00.000Z");
    expect(
      await sweepMissingCardSettlements(database(), {
        environment: "sandbox",
        now,
      }),
    ).toBe(1);
    const [row] = await settlementOf(fixture.siteId);
    expect(row).toMatchObject({
      expectedReleaseOn: "2027-01-05",
      nextCheckAt: new Date("2027-01-05T13:00:00.000Z"),
    });
    expect(
      await sweepMissingCardSettlements(database(), {
        environment: "sandbox",
        now,
      }),
    ).toBe(0);
  });

  it("sweeps only credited Pagar.me card payments, never Pix, refunded or other providers", async () => {
    await parkCheckQueues();
    const kept = await creditedCard();
    const refunded = await creditedCard();
    const otherProvider = await creditedCard();
    // A credited Pix payment.
    const pixFixture = await receivingFixture();
    const pixApp = compose();
    const pix = await checkout(pixApp, pixFixture.siteId, pixFixture.giftId);
    const pixOrder = pixApp.pagarme.orders.get(pix.providerOrderId) as Order;
    pixApp.pagarme.setStatus(pix.providerOrderId, "paid", "paid");
    await pixApp.webhook.receive(
      authorization,
      event(
        "order.paid",
        pix.providerOrderId,
        pix.created.checkoutId,
        String(pixOrder.charges[0].id),
      ),
    );
    await drain(pixApp.worker);
    expect(await ledger(pixFixture.siteId)).toHaveLength(1);
    const sites = [kept, refunded, otherProvider].map(
      (card) => card.fixture.siteId,
    );
    // As if every release check had been missed.
    await database().execute(
      sql`DELETE FROM ${giftCardSettlement} WHERE site_id IN (${sql.join(sites, sql`, `)})`,
    );
    await database().execute(
      sql`UPDATE ${giftPaymentRecord} SET provider_status = 'REFUNDED' WHERE site_id = ${refunded.fixture.siteId}`,
    );
    await database().execute(
      sql`UPDATE ${receivingAccount} SET provider = 'ASAAS' WHERE site_id = ${otherProvider.fixture.siteId}`,
    );
    await sweepMissingCardSettlements(database(), {
      environment: "sandbox",
      now: new Date(),
    });
    expect(await settlementOf(kept.fixture.siteId)).toEqual([
      expect.objectContaining({
        paymentId: kept.payment.id,
        state: "SCHEDULED",
      }),
    ]);
    for (const siteId of [
      refunded.fixture.siteId,
      otherProvider.fixture.siteId,
      pixFixture.siteId,
    ])
      expect(await settlementOf(siteId)).toEqual([]);
    for (const app of [kept.app, refunded.app, otherProvider.app, pixApp])
      await app.close();
  });

  it("keeps the inbox and reconciliation schedule when the new queues fail", async () => {
    await parkCheckQueues();
    const fixture = await receivingFixture();
    const app = compose();
    // A pending Pix checkout: the reconciliation sweep is due in 10 minutes.
    await checkout(app, fixture.siteId, fixture.giftId);
    await drain(app.worker);
    const expected = await app.nextDueAt();
    expect(expected).not.toBeNull();
    await database().execute(
      sql`ALTER TABLE gift_card_settlement RENAME TO gift_card_settlement_hidden`,
    );
    try {
      // Neither the failed claim nor the failed MIN pushes the loop into backoff.
      expect(await app.worker.processNextReceivedPayment()).not.toEqual({
        kind: "CLAIM_FAILED",
      });
      expect(await app.nextDueAt()).toBeLessThanOrEqual(expected as number);
    } finally {
      await database().execute(
        sql`ALTER TABLE gift_card_settlement_hidden RENAME TO gift_card_settlement`,
      );
    }
    await app.close();
  });

  it("reaches RELEASED through ANTICIPATED with two Pagar.me reads", async () => {
    await parkCheckQueues();
    const card = await creditedCard();
    const { fixture, app, expectedReleaseOn } = card;
    card.setPayables(expectedReleaseOn);
    app.pagarme.calls.length = 0;
    await card.runDueCheck();
    expect((await settlementOf(fixture.siteId))[0]).toMatchObject({
      state: "ANTICIPATED",
      attempts: 1,
      // 18:00 in São Paulo on the payment date.
      nextCheckAt: new Date(`${expectedReleaseOn}T21:00:00.000Z`),
    });
    card.setPayables(expectedReleaseOn, "paid");
    await card.runDueCheck();
    const [row] = await settlementOf(fixture.siteId);
    expect(row).toMatchObject({
      state: "RELEASED",
      releasedOn: expectedReleaseOn,
      nextCheckAt: null,
      attempts: 2,
      leaseOwner: null,
    });
    expect(row.installments).toEqual([
      expect.objectContaining({
        installment: 1,
        paymentOn: expectedReleaseOn,
        status: "paid",
      }),
    ]);
    // Two couple reads; the platform fee read finds no platform payable
    // here, so it records nothing and is tried again on the second read.
    expect(
      app.pagarme.calls.filter(
        (call) =>
          call.includes("/payables") &&
          call.includes(`recipient_id=${fixture.recipientId}`),
      ),
    ).toHaveLength(2);
    expect(row.feesObservedAt).toBeNull();
    await app.close();
  });

  it("retries a missed fee read after RELEASED as a measurement-only read, never touching the release state", async () => {
    await parkCheckQueues();
    const card = await creditedCard();
    const { fixture, app, chargeId, payment, expectedReleaseOn } = card;
    // No platform payable yet: both state reads miss the fees.
    card.setPayables(expectedReleaseOn);
    await card.runDueCheck();
    card.setPayables(expectedReleaseOn, "paid");
    await card.runDueCheck();
    const [released] = await settlementOf(fixture.siteId);
    expect(released).toMatchObject({
      state: "RELEASED",
      nextCheckAt: null,
      feesObservedAt: null,
      feeReadAttempts: 0,
    });
    expect(released.feeRetryAt).toBeInstanceOf(Date);
    const coupleCents =
      (payment.recipientNetCents ?? 0) + (payment.anticipationCents ?? 0);
    app.pagarme.payables.set(chargeId, [
      ...(app.pagarme.payables.get(chargeId) ?? []),
      {
        id: 2,
        status: "paid",
        amount: (payment.grossCents ?? 0) - coupleCents,
        fee: 31,
        anticipation_fee: 4,
        installment: 1,
        charge_id: chargeId,
        recipient_id: config.platformRecipientId,
        payment_date: `${expectedReleaseOn}T03:00:00Z`,
        type: "credit",
      },
    ]);
    card.clock.at = released.feeRetryAt as Date;
    await app.nextDueAt();
    await drain(app.worker);
    const [measured] = await settlementOf(fixture.siteId);
    expect(measured).toMatchObject({
      state: "RELEASED",
      releasedOn: released.releasedOn,
      attempts: released.attempts,
      nextCheckAt: null,
      feeRetryAt: null,
      platformFeeCents: 31,
      leaseOwner: null,
    });
    expect(measured.feesObservedAt).toBeInstanceOf(Date);
    await app.close();
  });

  it("records the real couple and platform fees once, on the first anticipated read", async () => {
    await parkCheckQueues();
    const card = await creditedCard();
    const { fixture, app, chargeId, payment, expectedReleaseOn } = card;
    const coupleCents =
      (payment.recipientNetCents ?? 0) + (payment.anticipationCents ?? 0);
    const platformCents = (payment.grossCents ?? 0) - coupleCents;
    function setPayables(status: string, platformFeeCents: number) {
      app.pagarme.payables.set(chargeId, [
        {
          id: 1,
          status,
          amount: coupleCents,
          fee: 0,
          anticipation_fee: (payment.anticipationCents ?? 0) + 3,
          installment: 1,
          charge_id: chargeId,
          recipient_id: fixture.recipientId,
          payment_date: `${expectedReleaseOn}T03:00:00Z`,
          type: "credit",
        },
        {
          id: 2,
          status,
          amount: platformCents,
          fee: platformFeeCents,
          anticipation_fee: 4,
          installment: 1,
          charge_id: chargeId,
          recipient_id: config.platformRecipientId,
          payment_date: `${expectedReleaseOn}T03:00:00Z`,
          type: "credit",
        },
      ]);
    }
    setPayables("waiting_funds", 31);
    await card.runDueCheck();
    const [first] = await settlementOf(fixture.siteId);
    expect(first).toMatchObject({
      state: "ANTICIPATED",
      coupleFeeCents: 0,
      // Three cents more anticipation than priced: the couple nets V − 3.
      coupleNetCents: (payment.recipientNetCents ?? 0) - 3,
      platformAmountCents: platformCents,
      platformFeeCents: 31,
      platformAnticipationFeeCents: 4,
    });
    expect(first.feesObservedAt).toBeInstanceOf(Date);
    // Copied from the quote, priced on the real schedule of its day.
    const predicted = first.predictedAnticipationDays ?? [];
    expect(predicted.length).toBeGreaterThan(0);
    expect(predicted.every((days, index) => days >= 30 * (index + 1) - 2)).toBe(
      true,
    );
    // A later read with other fees never overwrites the first measurement.
    setPayables("paid", 99);
    await card.runDueCheck();
    const [released] = await settlementOf(fixture.siteId);
    expect(released).toMatchObject({
      state: "RELEASED",
      platformFeeCents: 31,
      feesObservedAt: first.feesObservedAt,
    });
    await app.close();
  });

  it("denies a late charge after two late checks with one open alert, never two", async () => {
    await parkCheckQueues();
    const card = await creditedCard({ alerts: true });
    const { fixture, app, chargeId, expectedReleaseOn } = card;
    const lateOn = civilDaysAfter(expectedReleaseOn, 30);
    card.setPayables(lateOn);
    for (let check = 0; check < 3; check++) await card.runDueCheck();
    const [row] = await settlementOf(fixture.siteId);
    expect(row).toMatchObject({
      state: "NOT_ANTICIPATED",
      attempts: 3,
      nextCheckAt: new Date(`${lateOn}T21:00:00.000Z`),
      installments: [
        expect.objectContaining({ installment: 1, paymentOn: lateOn }),
      ],
    });
    expect(await anticipationAlerts(chargeId)).toEqual([
      expect.objectContaining({
        kind: "ANTICIPATION_DENIED",
        resolvedAt: null,
        details: {
          reason: "PAYABLE_NOT_ANTICIPATED",
          expectedReleaseOn,
          latestPaymentOn: lateOn,
        },
      }),
    ]);
    // The denial also made the recipient settings check run.
    const [check] = await database()
      .select()
      .from(receivingAnticipationCheck)
      .where(eq(receivingAnticipationCheck.accountId, fixture.accountId));
    expect(check).toMatchObject({
      recipientReference: fixture.recipientId,
      state: "CONFIRMED",
    });
    // A second denial of the same charge (state reset by hand) adds no alert.
    await database().execute(
      sql`UPDATE ${giftCardSettlement} SET state = 'SCHEDULED', attempts = 2,
        next_check_at = ${card.clock.at.toISOString()}::timestamptz WHERE site_id = ${fixture.siteId}`,
    );
    await card.runDueCheck();
    expect((await settlementOf(fixture.siteId))[0].state).toBe(
      "NOT_ANTICIPATED",
    );
    expect(await anticipationAlerts(chargeId)).toHaveLength(1);
    await app.close();
  });

  it("records the denial but opens no alert while CARD_SETTLEMENT_ALERTS_ENABLED is off", async () => {
    await parkCheckQueues();
    const card = await creditedCard();
    const { fixture, app, chargeId, expectedReleaseOn } = card;
    card.setPayables(civilDaysAfter(expectedReleaseOn, 30));
    // A recipient whose setting diverged would alert too, if alerts were on.
    app.pagarme.recipient.settings = {
      enabled: false,
      type: "full",
      delay: 29,
    };
    for (let check = 0; check < 3; check++) await card.runDueCheck();
    expect((await settlementOf(fixture.siteId))[0].state).toBe(
      "NOT_ANTICIPATED",
    );
    const [check] = await database()
      .select()
      .from(receivingAnticipationCheck)
      .where(eq(receivingAnticipationCheck.accountId, fixture.accountId));
    expect(check).toMatchObject({ state: "MISMATCH", nextCheckAt: null });
    expect(await anticipationAlerts(chargeId)).toEqual([]);
    expect(await anticipationAlerts(fixture.recipientId)).toEqual([]);
    // Our own PATCH never failed for this account: nothing is re-sent.
    expect(
      app.pagarme.calls.filter((call) => call.startsWith("PATCH")),
    ).toEqual([]);
    await app.close();
  });

  it("lets only one of two concurrent workers claim a due check", async () => {
    await parkCheckQueues();
    const card = await creditedCard();
    // Two API instances racing for the same row.
    const [store, other] = ["instance-a", "instance-b"].map((instanceId) =>
      createCardSettlementStore(database(), {
        environment: "sandbox",
        instanceId,
      }),
    );
    const at = firstCardSettlementCheckAt(card.expectedReleaseOn);
    const claims = await Promise.all([
      store.claimNext(at),
      other.claimNext(at),
      store.claimNext(at),
      other.claimNext(at),
    ]);
    const claimed = claims.filter((claim) => claim !== null);
    expect(claimed).toHaveLength(1);
    expect(claimed[0]?.siteId).toBe(card.fixture.siteId);
    // While the 2-minute lease holds, nobody else takes the row.
    expect(await other.claimNext(new Date(at.getTime() + 60_000))).toBeNull();
    expect((await store.claimNext(new Date(at.getTime() + 121_000)))?.id).toBe(
      claimed[0]?.id,
    );
    await card.app.close();
  });

  it("includes both check queues in nextDueAt and makes no Pagar.me call when nothing is due", async () => {
    await parkCheckQueues();
    const card = await creditedCard();
    const { fixture, app } = card;
    const firstCheck = firstCardSettlementCheckAt(card.expectedReleaseOn);
    expect(await app.nextDueAt()).toBeLessThanOrEqual(firstCheck.getTime());
    const recipientDue = new Date(card.clock.at.getTime() - 60_000);
    await database().execute(
      sql`INSERT INTO ${receivingAnticipationCheck} (account_id, site_id, environment, recipient_reference, next_check_at)
        VALUES (${fixture.accountId}, ${fixture.siteId}, 'sandbox', ${fixture.recipientId}, ${recipientDue.toISOString()}::timestamptz)
        ON CONFLICT (account_id) DO UPDATE SET next_check_at = EXCLUDED.next_check_at`,
    );
    expect(await app.nextDueAt()).toBeLessThanOrEqual(recipientDue.getTime());
    await database().execute(
      sql`UPDATE ${receivingAnticipationCheck} SET next_check_at = NULL WHERE account_id = ${fixture.accountId}`,
    );
    // Nothing of the new queues is due: a cycle reads only their MINs.
    await app.nextDueAt();
    const pool = connection?.pool as DatabaseConnection["pool"];
    const queries = vi.spyOn(pool, "query");
    app.pagarme.calls.length = 0;
    for (let cycle = 0; cycle < 3; cycle++) {
      await app.worker.processNextReceivedPayment();
      await app.nextDueAt();
    }
    const checkQueries = queries.mock.calls
      .map(([query]) =>
        typeof query === "string"
          ? query
          : String((query as { text?: string })?.text),
      )
      .filter((text) =>
        /gift_card_settlement|receiving_anticipation_check/.test(text),
      );
    queries.mockRestore();
    expect(checkQueries).toHaveLength(6);
    for (const text of checkQueries) expect(text).toMatch(/min\(/i);
    expect(
      app.pagarme.calls.filter((call) => /payables|recipients/.test(call)),
    ).toEqual([]);
    await app.close();
  });

  it("schedules the recipient check on recipient.updated and wakes the worker", async () => {
    await parkCheckQueues();
    const fixture = await receivingFixture();
    const app = compose();
    app.pagarme.recipient.settings = { enabled: true, type: "1025", delay: 1 };
    await app.webhook.receive(
      authorization,
      JSON.stringify({
        id: `hook_${randomUUID().replaceAll("-", "")}`,
        type: "recipient.updated",
        data: { id: fixture.recipientId, status: "active" },
      }),
    );
    app.wake.mockClear();
    await drain(app.worker);
    expect(app.wake).toHaveBeenCalled();
    const [check] = await database()
      .select()
      .from(receivingAnticipationCheck)
      .where(eq(receivingAnticipationCheck.accountId, fixture.accountId));
    // The woken cycle read the recipient and confirmed the setting.
    expect(check).toMatchObject({
      recipientReference: fixture.recipientId,
      state: "CONFIRMED",
      nextCheckAt: null,
      observed: {
        enabled: true,
        type: "1025",
        delay: 1,
        volumePercentage: null,
      },
    });
    expect(app.pagarme.calls).toContain(
      `GET /core/v5/recipients/${fixture.recipientId}`,
    );
    await app.close();
  });
});

async function overviewTotals(
  fixture: {
    siteId: string;
    accountId: string;
    recipientId: string;
  },
  /** A later clock for time travel; the real clock otherwise. */
  at?: Date,
) {
  const snapshot = await createFinancialOverviewRepository(database(), {
    environment: "sandbox",
    applicationEnvironment: "test",
    now: () => at ?? new Date(),
  }).loadStoredTotals({
    provider: "PAGARME",
    siteId: fixture.siteId,
    accountBindingId: fixture.accountId,
    accountReference: fixture.recipientId,
    environment: "sandbox",
  });
  if (!snapshot) throw new Error("Overview unavailable");
  return snapshot.totals;
}

describe("couple to-release total on PostgreSQL", () => {
  it("counts a credited card whose payable is still pending, with its expected date", async () => {
    await parkCheckQueues();
    const card = await creditedCard();
    const totals = await overviewTotals(card.fixture);
    // Credited (in the received net), but Pagar.me still holds the payable.
    expect(totals.netReceivedCents).toBe(card.payment.recipientNetCents);
    expect(totals.awaitingReleaseCents).toBe(0);
    expect(totals.cardAwaitingReleaseCents).toBe(
      card.payment.recipientNetCents,
    );
    expect(totals.nextRelease).toEqual({
      date: card.expectedReleaseOn,
      amountCents: card.payment.recipientNetCents,
    });
    expect(totals.allPendingSameDate).toBe(true);
    await card.app.close();
  });

  it("still counts a credited V2 card that has no release check row yet", async () => {
    await parkCheckQueues();
    const card = await creditedCard();
    await database()
      .delete(giftCardSettlement)
      .where(eq(giftCardSettlement.siteId, card.fixture.siteId));
    const totals = await overviewTotals(card.fixture);
    expect(totals.cardAwaitingReleaseCents).toBe(
      card.payment.recipientNetCents,
    );
    expect(totals.nextRelease).toEqual({
      date: card.expectedReleaseOn,
      amountCents: card.payment.recipientNetCents,
    });
    expect(totals.allPendingSameDate).toBe(true);
    await card.app.close();
  });

  it("drops a RELEASED card from the to-release total", async () => {
    await parkCheckQueues();
    const card = await creditedCard();
    await database()
      .update(giftCardSettlement)
      .set({
        state: "RELEASED",
        releasedOn: card.expectedReleaseOn,
        nextCheckAt: null,
      })
      .where(eq(giftCardSettlement.siteId, card.fixture.siteId));
    const totals = await overviewTotals(card.fixture);
    expect(totals.cardAwaitingReleaseCents ?? 0).toBe(0);
    expect(totals.nextRelease ?? null).toBeNull();
    expect(totals.netReceivedCents).toBe(card.payment.recipientNetCents);
    await card.app.close();
  });

  it("keeps a NOT_ANTICIPATED card pending on its own installment date", async () => {
    await parkCheckQueues();
    const card = await creditedCard();
    const last = civilDaysAfter(card.expectedReleaseOn, 60);
    await database()
      .update(giftCardSettlement)
      .set({
        state: "NOT_ANTICIPATED",
        installments: [
          {
            installment: 1,
            amountCents: card.payment.recipientNetCents ?? 0,
            anticipationFeeCents: 0,
            paymentOn: last,
            status: "waiting_funds",
          },
        ],
      })
      .where(eq(giftCardSettlement.siteId, card.fixture.siteId));
    const totals = await overviewTotals(card.fixture);
    expect(totals.cardAwaitingReleaseCents).toBe(
      card.payment.recipientNetCents,
    );
    expect(totals.nextRelease).toEqual({
      date: last,
      amountCents: card.payment.recipientNetCents,
    });
    await card.app.close();
  });
});

describe("non-anticipated card installments over time on PostgreSQL", () => {
  /** A credited card Pagar.me did not anticipate, released over 6 months. */
  async function deniedSixInstallments() {
    await parkCheckQueues();
    const card = await creditedCard();
    const net = card.payment.recipientNetCents ?? 0;
    const share = Math.floor(net / 6);
    const plan = Array.from({ length: 6 }, (_, index) => ({
      installment: index + 1,
      amount: index === 5 ? net - share * 5 : share,
      paymentOn: civilDaysAfter(card.expectedReleaseOn, 30 * (index + 1)),
    }));
    function setPayables(paid: number) {
      card.app.pagarme.payables.set(
        card.chargeId,
        plan.map((item) => ({
          id: item.installment,
          status: item.installment <= paid ? "paid" : "waiting_funds",
          amount: item.amount,
          fee: 0,
          anticipation_fee: 0,
          installment: item.installment,
          charge_id: card.chargeId,
          recipient_id: card.fixture.recipientId,
          payment_date: `${item.paymentOn}T03:00:00Z`,
          type: "credit",
        })),
      );
    }
    setPayables(0);
    // Two late reads, then the denial.
    for (let check = 0; check < 3; check++) await card.runDueCheck();
    return { card, plan, setPayables };
  }

  it("records paid installments and points the next release to the next unpaid one", async () => {
    const { card, plan, setPayables } = await deniedSixInstallments();
    const [denied] = await settlementOf(card.fixture.siteId);
    expect(denied).toMatchObject({
      state: "NOT_ANTICIPATED",
      // The first payout date, not the last one months later.
      nextCheckAt: new Date(`${plan[0].paymentOn}T21:00:00.000Z`),
    });
    // Time travel: on installment 2's date, Pagar.me paid 1 and 2.
    setPayables(2);
    await card.runDueCheck();
    const [row] = await settlementOf(card.fixture.siteId);
    expect(row.nextCheckAt).toEqual(
      new Date(`${plan[2].paymentOn}T21:00:00.000Z`),
    );
    expect(row.installments.map((item) => item.status)).toEqual([
      "paid",
      "paid",
      "waiting_funds",
      "waiting_funds",
      "waiting_funds",
      "waiting_funds",
    ]);
    // The overview's own computation over the stored row, on that day. The
    // overview read itself cannot run here: the time-travelled worker stored
    // facts later than the database clock, which the read rejects.
    const pending = pendingCardReleases(
      row,
      card.payment.observedAt as Date,
      card.payment.recipientNetCents ?? 0,
      plan[1].paymentOn,
    );
    expect(pending.reduce((sum, item) => sum + item.cents, 0)).toBe(
      plan.slice(2).reduce((sum, item) => sum + item.amount, 0),
    );
    expect(nextReleaseSummary(pending)).toEqual({
      nextRelease: { date: plan[2].paymentOn, amountCents: plan[2].amount },
      allPendingSameDate: false,
    });
    await card.app.close();
  });

  it("realigns a check stored on the last installment to the earliest unpaid one", async () => {
    const { card, plan } = await deniedSixInstallments();
    const last = new Date(`${plan[5].paymentOn}T21:00:00.000Z`);
    // As stored before the fix: next check on the last installment.
    await database()
      .update(giftCardSettlement)
      .set({ nextCheckAt: last })
      .where(eq(giftCardSettlement.siteId, card.fixture.siteId));
    const now = card.clock.at;
    const [stored] = await settlementOf(card.fixture.siteId);
    // Other tests share the sandbox environment: only this row is asserted.
    const realign = async () =>
      (
        await realignCardSettlementChecks(database(), {
          environment: "sandbox",
          now,
        })
      ).filter((id) => id === stored.id);
    expect(await realign()).toEqual([stored.id]);
    expect((await settlementOf(card.fixture.siteId))[0].nextCheckAt).toEqual(
      new Date(`${plan[0].paymentOn}T21:00:00.000Z`),
    );
    // Idempotent: a second pass changes nothing.
    expect(await realign()).toEqual([]);
    await card.app.close();
  });

  it("leaves a check in error backoff where the backoff put it", async () => {
    const { card, plan } = await deniedSixInstallments();
    const last = new Date(`${plan[5].paymentOn}T21:00:00.000Z`);
    // A failing check: its next attempt follows the error backoff.
    await database()
      .update(giftCardSettlement)
      .set({ nextCheckAt: last, errorSince: card.clock.at })
      .where(eq(giftCardSettlement.siteId, card.fixture.siteId));
    const [stored] = await settlementOf(card.fixture.siteId);
    expect(
      (
        await realignCardSettlementChecks(database(), {
          environment: "sandbox",
          now: card.clock.at,
        })
      ).filter((id) => id === stored.id),
    ).toEqual([]);
    expect((await settlementOf(card.fixture.siteId))[0].nextCheckAt).toEqual(
      last,
    );
    await card.app.close();
  });
});

// Keep the shared database tidy enough for repeated local runs.
afterAll(async () => {
  await connection?.db.execute(sql`SELECT 1`);
});

/**
 * A card check driven directly on PostgreSQL with a scripted Pagar.me: the
 * couple payables are set per step, the platform read fails or answers.
 */
async function feeRetryHarness(options: { platform: boolean }) {
  const card = await creditedCard();
  await card.app.close();
  const { payment, expectedReleaseOn } = card;
  const coupleCents =
    (payment.recipientNetCents ?? 0) + (payment.anticipationCents ?? 0);
  const state = {
    clock: firstCardSettlementCheckAt(expectedReleaseOn),
    couple: { status: "waiting_funds", paymentOn: expectedReleaseOn },
    platformFails: true,
  };
  const listPayables = vi.fn(async (recipientId: string) => {
    if (recipientId === config.platformRecipientId) {
      if (state.platformFails) throw new TypeError("unrecognized payables");
      return [];
    }
    return [
      {
        id: "1",
        recipientId,
        type: "credit",
        status: state.couple.status,
        amountCents: coupleCents,
        feeCents: 0,
        anticipationFeeCents: payment.anticipationCents ?? 0,
        installment: 1,
        chargeId: card.chargeId,
        paymentDate: `${state.couple.paymentOn}T03:00:00.000Z`,
      },
    ];
  });
  const events: CardSettlementFeeEvent[] = [];
  function processor(platformRecipientId: string | undefined) {
    return createCardSettlementProcessor({
      store: createCardSettlementStore(database(), {
        environment: "sandbox",
        instanceId: "fee-retry",
      }),
      payables: { listPayables },
      alertsEnabled: false,
      now: () => state.clock,
      observe: () => {},
      observeFees: (event) => events.push(event),
      ...(platformRecipientId ? { platformRecipientId } : {}),
    });
  }
  const check = processor(
    options.platform ? config.platformRecipientId : undefined,
  );
  async function run(at: Date, using = check) {
    state.clock = at;
    await using.nextDueAt();
    return using.processNext();
  }
  async function row() {
    return (await settlementOf(card.fixture.siteId))[0];
  }
  return { card, state, listPayables, events, processor, check, run, row };
}

describe("card fee measurement retries on PostgreSQL", () => {
  it("clears a pending fee retry once the charge was denied anticipation, so the row is not claimed again", async () => {
    await parkCheckQueues();
    const h = await feeRetryHarness({ platform: true });
    const { expectedReleaseOn } = h.card;
    // 10:00 on the expected day: anticipated, the platform read fails.
    expect(await h.run(h.state.clock)).toEqual({ kind: "OBSERVED" });
    expect(await h.row()).toMatchObject({
      state: "ANTICIPATED",
      feeReadAttempts: 0,
    });
    // The payable moves 10 days out: two late reads, then the denial.
    h.state.couple.paymentOn = civilDaysAfter(expectedReleaseOn, 10);
    for (const expected of ["SCHEDULED", "NOT_ANTICIPATED"]) {
      const { nextCheckAt } = await h.row();
      await h.run(nextCheckAt as Date);
      expect((await h.row()).state).toBe(expected);
    }
    const denied = await h.row();
    expect(denied.feeRetryAt).toBeInstanceOf(Date);
    // Paid early: the due retry classifies RELEASED and must skip.
    h.state.couple.status = "paid";
    const retryAt = new Date(
      Math.max(
        (denied.feeRetryAt as Date).getTime(),
        (denied.lastCheckedAt as Date).getTime(),
      ) + 1_000,
    );
    expect(retryAt.getTime()).toBeLessThan(
      (denied.nextCheckAt as Date).getTime(),
    );
    expect(await h.run(retryAt)).toEqual({ kind: "OBSERVED" });
    const after = await h.row();
    expect(after).toMatchObject({
      state: "NOT_ANTICIPATED",
      feeRetryAt: null,
      feesObservedAt: null,
    });
    const reads = h.listPayables.mock.calls.length;
    expect(await h.run(retryAt)).toEqual({ kind: "IDLE" });
    expect(h.listPayables).toHaveBeenCalledTimes(reads);
  });

  it("stops claiming a row for fee retries once the retry budget is spent, with one exhausted event", async () => {
    await parkCheckQueues();
    const h = await feeRetryHarness({ platform: true });
    // Paid on the first read: RELEASED, and the platform read fails.
    h.state.couple.status = "paid";
    await h.run(h.state.clock);
    expect(await h.row()).toMatchObject({
      state: "RELEASED",
      nextCheckAt: null,
      feeReadAttempts: 0,
    });
    for (let retry = 1; retry <= 3; retry++) {
      const { feeRetryAt } = await h.row();
      expect(feeRetryAt).toBeInstanceOf(Date);
      expect(await h.run(feeRetryAt as Date)).toEqual({ kind: "OBSERVED" });
      expect((await h.row()).feeReadAttempts).toBe(retry);
    }
    const exhausted = await h.row();
    expect(exhausted).toMatchObject({
      state: "RELEASED",
      feeRetryAt: null,
      feesObservedAt: null,
    });
    const results = h.events
      .filter((event) => event.event === "card_settlement_fee_read_failed")
      .map((event) => ("result" in event ? event.result : null));
    expect(results).toEqual([
      "retry_scheduled",
      "retry_scheduled",
      "retry_scheduled",
      "exhausted",
    ]);
    const reads = h.listPayables.mock.calls.length;
    expect(
      await h.run(new Date(h.state.clock.getTime() + 24 * 3_600_000)),
    ).toEqual({ kind: "IDLE" });
    expect(h.listPayables).toHaveBeenCalledTimes(reads);
  });

  it("clears a pending fee retry when the platform recipient is no longer configured", async () => {
    await parkCheckQueues();
    const h = await feeRetryHarness({ platform: true });
    await h.run(h.state.clock);
    const pending = await h.row();
    expect(pending.feeRetryAt).toBeInstanceOf(Date);
    const unset = h.processor(undefined);
    const retryAt = pending.feeRetryAt as Date;
    expect(await h.run(retryAt, unset)).toEqual({ kind: "OBSERVED" });
    expect((await h.row()).feeRetryAt).toBeNull();
    expect(await h.run(retryAt, unset)).toEqual({ kind: "IDLE" });
  });
});
