import { readFileSync } from "node:fs";
import { withdrawalIntentSchema } from "@entrelacos/contracts";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { GiftPaymentConfig } from "./giftPaymentConfig";
import * as withdrawalClientModule from "./pagarmeWithdrawalClient";
import { PAGARME_WITHDRAWAL_POLICY_VERSION } from "./pagarmeWithdrawalClient";
import {
  createWithdrawalComposition,
  quotePagarmeWithdrawalFee,
  verifyPagarmeWithdrawalDispatchBudget,
} from "./withdrawalComposition";
import type { OriginalWithdrawal } from "./withdrawalExecution";
import * as repairModule from "./withdrawalFailedFeeRepair";
import * as refreshModule from "./withdrawalOnDemandRefresh";
import * as reservationModule from "./withdrawalReservations";

const now = new Date("2026-11-18T12:00:00.000Z");
const recipient = "rp_fixtureRecipient01";
const config: Extract<GiftPaymentConfig, { mode: "sandbox" | "live" }> = {
  mode: "sandbox",
  providerMode: "test",
  applicationEnvironment: "test",
  secretKey: "sk_test_fixture",
  platformRecipientId: "rp_platform01",
  webhookBasicUser: "webhook-user",
  webhookCredentialsHash: "a".repeat(64),
};
const scope = {
  siteId: "site-1",
  accountId: "account-1",
  accountReference: recipient,
  environment: "sandbox" as const,
  bankReference: "ba_fixtureBankAcct01",
  destinationVersion: 1,
  amountCents: 10_000,
  currency: "BRL" as const,
};
const balanceFixture = readFileSync(
  new URL("./__fixtures__/pagarme/recipient-balance.json", import.meta.url),
  "utf8",
);

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Pagar.me withdrawal fee quote", () => {
  it("quotes the fixed fee with the recipient net for a sandbox withdrawal", () => {
    expect(quotePagarmeWithdrawalFee(scope, now)).toEqual({
      ...scope,
      feeCents: 367,
      feeSemantics: "MAXIMUM",
      policyVersion: PAGARME_WITHDRAWAL_POLICY_VERSION,
      provenance: "provider",
      verification: "verified",
      observedAt: now,
      expiresAt: new Date(now.getTime() + 300_000),
    });
  });

  it("keeps the live gross budget semantics", () => {
    expect(
      quotePagarmeWithdrawalFee({ ...scope, environment: "live" }, now),
    ).toMatchObject({
      feeCents: 367,
      feeSemantics: "MAXIMUM_WITH_MINIMUM_NET",
    });
  });

  it.each([1, 366, 367])(
    "rejects a %i cent amount that does not exceed the fee",
    (amountCents) => {
      expect(() =>
        quotePagarmeWithdrawalFee({ ...scope, amountCents }, now),
      ).toThrow(
        expect.objectContaining({ status: 400, code: "WITHDRAWAL_INVALID" }),
      );
    },
  );

  it("accepts the smallest amount with a positive net transfer", () => {
    expect(
      quotePagarmeWithdrawalFee({ ...scope, amountCents: 368 }, now).feeCents,
    ).toBe(367);
  });
});

describe("Pagar.me dispatch budget", () => {
  const original = {
    correlation: {
      ...scope,
      amountCents: 10_000,
      feeCents: 367,
      netCents: 9_633,
      environment: "sandbox",
    },
  } as unknown as OriginalWithdrawal;
  const balance = (balanceCents: number, observedAt = now) => ({
    source: "provider" as const,
    provider: "PAGARME" as const,
    siteId: scope.siteId,
    accountBindingId: scope.accountId,
    accountReference: recipient,
    environment: "sandbox" as const,
    currency: "BRL" as const,
    observedAt,
    balanceCents,
  });

  it("requires the full gross amount plus other held commitments", () => {
    expect(() =>
      verifyPagarmeWithdrawalDispatchBudget(
        original,
        balance(15_000),
        5_000n,
        now,
      ),
    ).not.toThrow();
    expect(() =>
      verifyPagarmeWithdrawalDispatchBudget(
        original,
        balance(14_999),
        5_000n,
        now,
      ),
    ).toThrow();
  });

  it("rejects a stale or foreign balance", () => {
    expect(() =>
      verifyPagarmeWithdrawalDispatchBudget(
        original,
        balance(20_000, new Date(now.getTime() - 60_001)),
        0n,
        now,
      ),
    ).toThrow();
    expect(() =>
      verifyPagarmeWithdrawalDispatchBudget(
        original,
        { ...balance(20_000), accountReference: "rp_other" },
        0n,
        now,
      ),
    ).toThrow();
  });
});

describe("withdrawal composition", () => {
  it("exposes no ports or provider calls when payments are disabled", async () => {
    const db = { execute: vi.fn(), transaction: vi.fn() };
    const disabled = createWithdrawalComposition(
      { mode: "disabled" },
      { db: db as never },
    );
    expect(disabled.service).toBeUndefined();
    expect(disabled.ports).toEqual({});
    await expect(disabled.reconcilePending()).resolves.toEqual({
      kind: "IDLE",
    });
    disabled.start();
    await disabled.close();
    expect(db.execute).not.toHaveBeenCalled();
  });

  it("refuses a sandbox configuration in production", () => {
    const composition = createWithdrawalComposition(
      { ...config, applicationEnvironment: "production" },
      { db: {} as never },
    );
    expect(composition.service).toBeUndefined();
  });

  it("reads the available Pagar.me balance and quotes the fixed fee", async () => {
    const created = vi.spyOn(
      reservationModule,
      "createWithdrawalReservationService",
    );
    const fetch = vi.fn<typeof globalThis.fetch>(
      async () => new Response(balanceFixture, { status: 200 }),
    );
    const composition = createWithdrawalComposition(config, {
      db: { execute: vi.fn(), transaction: vi.fn() } as never,
      fetch,
      now: () => new Date(now),
    });
    try {
      expect(composition.ports.withdrawalReservation).toBe(composition.service);
      expect(composition.ports.finance).toBeDefined();
      const options = created.mock.calls[0]?.[0];
      if (!options || options.mode === "disabled")
        throw new Error("Expected reservation options");
      await expect(options.balance.getBalance(scope)).resolves.toEqual({
        source: "provider",
        provider: "PAGARME",
        siteId: scope.siteId,
        accountBindingId: scope.accountId,
        accountReference: recipient,
        environment: "sandbox",
        currency: "BRL",
        observedAt: now,
        balanceCents: 25_000,
      });
      expect(String(fetch.mock.calls[0]?.[0])).toMatch(
        new RegExp(`/recipients/${recipient}/balance$`),
      );
      await expect(
        options.feeQuotes.quoteWithdrawal(scope),
      ).resolves.toMatchObject({ feeCents: 367 });
    } finally {
      await composition.close();
    }
  });

  it("stamps a balance with the time its request started", async () => {
    // A transfer recorded while the GET was in flight may be missing from the
    // answer: holds are judged against the earliest instant it can reflect.
    const created = vi.spyOn(
      reservationModule,
      "createWithdrawalReservationService",
    );
    let clock = now.getTime();
    const fetch = vi.fn<typeof globalThis.fetch>(async () => {
      clock += 1_500;
      return new Response(balanceFixture, { status: 200 });
    });
    const composition = createWithdrawalComposition(config, {
      db: { execute: vi.fn(), transaction: vi.fn() } as never,
      fetch,
      now: () => new Date(clock),
    });
    try {
      const options = created.mock.calls[0]?.[0];
      if (!options || options.mode === "disabled")
        throw new Error("Expected reservation options");
      await expect(options.balance.getBalance(scope)).resolves.toMatchObject({
        observedAt: now,
      });
    } finally {
      await composition.close();
    }
  });

  it("does not read a balance for the platform recipient", async () => {
    const created = vi.spyOn(
      reservationModule,
      "createWithdrawalReservationService",
    );
    const fetch = vi.fn<typeof globalThis.fetch>();
    const composition = createWithdrawalComposition(config, {
      db: { execute: vi.fn(), transaction: vi.fn() } as never,
      fetch,
      now: () => new Date(now),
    });
    try {
      const options = created.mock.calls[0]?.[0];
      if (!options || options.mode === "disabled")
        throw new Error("Expected reservation options");
      await expect(
        options.balance.getBalance({
          ...scope,
          accountReference: config.platformRecipientId,
        }),
      ).rejects.toMatchObject({ code: "WITHDRAWAL_UNAVAILABLE" });
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      await composition.close();
    }
  });

  it("repairs failed-withdrawal fees once when it starts", async () => {
    const loop = {
      start: vi.fn(async () => {}),
      wake: vi.fn(),
      stop: vi.fn(async () => {}),
    };
    const repair = vi
      .spyOn(repairModule, "repairFailedWithdrawalFees")
      .mockResolvedValue({ repaired: 1, skipped: 0 });
    const composition = createWithdrawalComposition(config, {
      db: { execute: vi.fn(), transaction: vi.fn() } as never,
      createWorkerLoop: vi.fn(() => loop),
    });
    try {
      composition.start();
      composition.start();
      await vi.waitFor(() => expect(repair).toHaveBeenCalledOnce());
      expect(repair.mock.calls[0]?.[0]).toMatchObject({ mode: config.mode });
    } finally {
      await composition.close();
      repair.mockRestore();
    }
  });

  it("owns and stops its recovery worker", async () => {
    const loop = {
      start: vi.fn(async () => {}),
      wake: vi.fn(),
      stop: vi.fn(async () => {}),
    };
    const createWorkerLoop = vi.fn(() => loop);
    const composition = createWithdrawalComposition(config, {
      db: { execute: vi.fn(), transaction: vi.fn() } as never,
      createWorkerLoop,
    });
    composition.start();
    composition.start();
    expect(loop.start).toHaveBeenCalledOnce();
    await composition.close();
    expect(loop.stop).toHaveBeenCalledOnce();
    expect(() => composition.start()).toThrow();
  });
});

function emptyWithdrawalHistory(siteId = "site-1") {
  return {
    rows: [
      {
        id: null,
        siteId,
        amountCents: null,
        feeCents: null,
        netCents: null,
        currency: null,
        destinationVersion: null,
        state: null,
        createdAt: null,
        updatedAt: null,
        mode: null,
        accountMatches: false,
      },
    ],
  };
}

describe("withdrawal history ports", () => {
  it.each(["sandbox", "live"] as const)(
    "reads actual empty withdrawal history without a receiving account in %s mode",
    async (mode) => {
      const execute = vi.fn(async (_query: SQL) => emptyWithdrawalHistory());
      const fetch = vi.fn<typeof globalThis.fetch>();
      const composition = createWithdrawalComposition(
        mode === "live"
          ? {
              ...config,
              mode,
              providerMode: "live",
              applicationEnvironment: "production",
              secretKey: "sk_live_fixture",
            }
          : config,
        { db: { execute, transaction: vi.fn() } as never, fetch },
      );
      await expect(
        composition.ports.finance?.listWithdrawals?.("site-1"),
      ).resolves.toEqual([]);
      expect(execute).toHaveBeenCalledOnce();
      const query = new PgDialect().sqlToQuery(execute.mock.calls[0][0]);
      expect(query.sql).toContain('LEFT JOIN "receiving_account" a');
      expect(query.params).toEqual([mode, "site-1", mode, []]);
      expect(fetch).not.toHaveBeenCalled();
      await composition.close();
    },
  );

  it("asks Pagar.me for in-flight withdrawals on the first history page only", async () => {
    const refresh = vi.fn(async () => ({ checked: 1, limited: 0 }));
    let options:
      | Parameters<typeof refreshModule.createWithdrawalOnDemandRefresh>[0]
      | undefined;
    const spy = vi
      .spyOn(refreshModule, "createWithdrawalOnDemandRefresh")
      .mockImplementation((input) => {
        options = input;
        return { refresh };
      });
    const execute = vi.fn(async (query: SQL) =>
      new PgDialect().sqlToQuery(query).sql.includes("w.request_id")
        ? { rows: [{ operationId: "operation-1", requestId: "request-1" }] }
        : { rows: [] },
    );
    const composition = createWithdrawalComposition(config, {
      db: { execute, transaction: vi.fn() } as never,
    });
    try {
      await composition.ports.finance
        ?.listWithdrawalPage?.("site-1", { limit: 20 })
        .catch(() => undefined);
      expect(refresh).toHaveBeenCalledExactlyOnceWith("site-1");
      await composition.ports.finance
        ?.listWithdrawalPage?.("site-1", { limit: 20, cursor: "next" })
        .catch(() => undefined);
      expect(refresh).toHaveBeenCalledOnce();
      // In-flight means what the worker polls, of this site only.
      await expect(options?.listInFlight("site-1")).resolves.toEqual([
        { operationId: "operation-1", requestId: "request-1" },
      ]);
      const listed = new PgDialect().sqlToQuery(
        execute.mock.calls.at(-1)?.[0] as SQL,
      );
      expect(listed.sql).toContain("op.state IN ('PROCESSING','UNKNOWN')");
      // Never inside the dispatch lease: the POST may still be in flight.
      expect(listed.sql).toContain("op.lease_expires_at<=clock_timestamp()");
      expect(listed.params).toEqual(expect.arrayContaining(["site-1"]));
      expect(options?.timeoutMs).toBeGreaterThan(0);
    } finally {
      await composition.close();
      spy.mockRestore();
    }
  });

  it("preserves stored withdrawal history site validation", async () => {
    const composition = createWithdrawalComposition(config, {
      db: {
        execute: vi.fn(async () => emptyWithdrawalHistory("another-site")),
        transaction: vi.fn(),
      } as never,
    });
    await expect(
      composition.ports.finance?.listWithdrawals?.("site-1"),
    ).rejects.toMatchObject({ code: "WITHDRAWAL_HISTORY_UNAVAILABLE" });
    await composition.close();
  });

  it("drains withdrawal history reads before closing and rejects new reads after close", async () => {
    let release = () => {};
    const query = new Promise<void>((resolve) => {
      release = resolve;
    });
    const execute = vi.fn(async () => {
      await query;
      return emptyWithdrawalHistory();
    });
    const composition = createWithdrawalComposition(config, {
      db: { execute, transaction: vi.fn() } as never,
    });
    const reading = composition.ports.finance?.listWithdrawals?.("site-1");
    await Promise.resolve();
    expect(execute).toHaveBeenCalledOnce();
    let closed = false;
    const closing = composition.close().then(() => {
      closed = true;
    });
    await Promise.resolve();
    expect(closed).toBe(false);
    await expect(
      composition.ports.finance?.listWithdrawals?.("site-1"),
    ).rejects.toThrow("Withdrawal composition closed");
    release();
    await expect(reading).resolves.toEqual([]);
    await closing;
    expect(closed).toBe(true);
  });
});

describe("withdrawal decoration of a previous provider's account", () => {
  const live = {
    ...config,
    mode: "live" as const,
    providerMode: "live" as const,
    applicationEnvironment: "production" as const,
    secretKey: "sk_live_fixture",
  };
  const intent = {
    id: "withdrawal-legacy",
    siteId: "site-1",
    amountCents: 10_000,
    feeCents: 367,
    netCents: 9_633,
    currency: "BRL" as const,
    destinationVersion: 1,
    state: "COMPLETED" as const,
    createdAt: "2026-10-01T12:00:00.000Z",
    updatedAt: "2026-10-01T12:05:00.000Z",
    mode: "live" as const,
  };
  // Mirrors a completed withdrawal recorded by the legacy ASAAS custody: one
  // WITHDRAWAL operation with gross-budget fee semantics and a stored proof
  // that the Pagar.me custody cannot read.
  function legacyDatabase(provider: string) {
    const execute = vi.fn(async (query: SQL) => {
      const text = new PgDialect().sqlToQuery(query).sql;
      if (text.includes("withdrawal_provider_observation"))
        return {
          rows: [
            {
              payload: {
                version: 1,
                original: {
                  correlation: {
                    withdrawalId: intent.id,
                    siteId: intent.siteId,
                    accountId: "account-legacy",
                    environment: "live",
                    amountCents: intent.amountCents,
                  },
                },
                fence: { leaseOwner: "legacy-owner", leaseToken: "legacy" },
                observation: { status: "DONE", value: 96.33 },
              },
            },
          ],
        };
      return {
        rows: [
          {
            reference: "asaas-withdrawal:legacy-receipt",
            snapshot: {
              feeQuote: { feeSemantics: "MAXIMUM_WITH_MINIMUM_NET" },
            },
            provider,
          },
        ],
      };
    });
    return {
      execute,
      transaction: vi.fn(async (run: (tx: unknown) => unknown) =>
        run({ execute }),
      ),
    };
  }

  it("returns a completed legacy ASAAS withdrawal without Pagar.me settlement", async () => {
    const composition = createWithdrawalComposition(live, {
      db: legacyDatabase("ASAAS") as never,
    });
    try {
      const decorated = await composition.decorateIntent(intent);
      expect(decorated).toEqual({
        ...intent,
        feeSemantics: "MAXIMUM_WITH_MINIMUM_NET",
      });
      expect(withdrawalIntentSchema.safeParse(decorated).success).toBe(true);
    } finally {
      await composition.close();
    }
  });

  it("still refuses a completed Pagar.me withdrawal whose proof does not verify", async () => {
    const composition = createWithdrawalComposition(live, {
      db: legacyDatabase("PAGARME") as never,
    });
    try {
      await expect(composition.decorateIntent(intent)).rejects.toMatchObject({
        code: "WITHDRAWAL_UNAVAILABLE",
      });
    } finally {
      await composition.close();
    }
  });
});

describe("withdrawal refused by the destination bank", () => {
  const failed = {
    id: "withdrawal-failed",
    siteId: "site-1",
    amountCents: 2_000,
    feeCents: 367,
    netCents: 1_633,
    currency: "BRL" as const,
    destinationVersion: 1,
    state: "FAILED" as const,
    createdAt: "2026-12-03T12:00:00.000Z",
    updatedAt: "2026-12-03T12:30:00.000Z",
    mode: "sandbox" as const,
  };
  const original = {
    correlation: {
      withdrawalId: failed.id,
      operationId: "operation-1",
      siteId: "site-1",
      accountId: "account-1",
      environment: "sandbox",
      amountCents: 2_000,
    },
    holderBinding: {},
  };
  function failedDatabase(reference: string | null, keptFeeCents?: number) {
    const statements: { sql: string; params: unknown[] }[] = [];
    const execute = vi.fn(async (query: SQL) => {
      const compiled = new PgDialect().sqlToQuery(query);
      statements.push({ sql: compiled.sql, params: compiled.params });
      if (compiled.sql.includes("WITHDRAWAL_FAILED_FEE"))
        return {
          rows: keptFeeCents === undefined ? [] : [{ keptFeeCents }],
        };
      if (compiled.sql.includes("withdrawal_provider_observation"))
        return {
          rows: [{ payload: { original, fence: { leaseOwner: "worker" } } }],
        };
      if (compiled.sql.includes("financial_operator_alert"))
        return { rows: [{ id: "alert-1" }] };
      return {
        rows: [
          {
            reference,
            snapshot: { feeQuote: { feeSemantics: "MAXIMUM" } },
            provider: "PAGARME",
          },
        ],
      };
    });
    return {
      statements,
      db: {
        execute,
        transaction: vi.fn(async (run: (tx: unknown) => unknown) =>
          run({ execute }),
        ),
      },
    };
  }
  function withFailureReason(reason: string | null) {
    const actual = withdrawalClientModule.createPagarmeWithdrawalCustody;
    return vi
      .spyOn(withdrawalClientModule, "createPagarmeWithdrawalCustody")
      .mockImplementation((db, options) => ({
        ...actual(db, options),
        loadFailureReasonInTransaction: vi.fn(async () => reason as never),
      }));
  }

  it("exposes the classified bank reason on the failed withdrawal", async () => {
    withFailureReason("DESTINATION_ACCOUNT_INVALID");
    const { db } = failedDatabase(`pagarme-withdrawal:${"a".repeat(64)}`);
    const composition = createWithdrawalComposition(config, {
      db: db as never,
    });
    try {
      const decorated = await composition.decorateIntent(failed);
      expect(decorated).toEqual({
        ...failed,
        feeSemantics: "MAXIMUM",
        failureReason: "DESTINATION_ACCOUNT_INVALID",
      });
      expect(withdrawalIntentSchema.safeParse(decorated).success).toBe(true);
    } finally {
      await composition.close();
    }
  });

  it("exposes the fee Pagar.me kept, as debited to the couple", async () => {
    const spy = withFailureReason("DESTINATION_ACCOUNT_INVALID");
    const { db, statements } = failedDatabase(
      `pagarme-withdrawal:${"a".repeat(64)}`,
      367,
    );
    const composition = createWithdrawalComposition(config, {
      db: db as never,
    });
    try {
      const decorated = await composition.decorateIntent(failed);
      expect(decorated).toEqual({
        ...failed,
        feeSemantics: "MAXIMUM",
        failureReason: "DESTINATION_ACCOUNT_INVALID",
        keptFeeCents: 367,
      });
      expect(withdrawalIntentSchema.safeParse(decorated).success).toBe(true);
      const read = statements.find((statement) =>
        statement.sql.includes("WITHDRAWAL_FAILED_FEE"),
      );
      expect(read?.params).toEqual(
        expect.arrayContaining([failed.id, failed.siteId]),
      );
    } finally {
      await composition.close();
      spy.mockRestore();
    }
  });

  it("keeps a failed withdrawal without a bank reason unchanged", async () => {
    for (const [reason, reference] of [
      [null, `pagarme-withdrawal:${"a".repeat(64)}`],
      ["BANK_REJECTED", null],
    ] as const) {
      const spy = withFailureReason(reason);
      const { db } = failedDatabase(reference);
      const composition = createWithdrawalComposition(config, {
        db: db as never,
      });
      try {
        await expect(composition.decorateIntent(failed)).resolves.toEqual({
          ...failed,
          feeSemantics: "MAXIMUM",
        });
      } finally {
        await composition.close();
        spy.mockRestore();
      }
    }
  });

  async function alertInserts(
    failure: Parameters<
      NonNullable<
        Parameters<
          typeof withdrawalClientModule.createPagarmeWithdrawalAdapter
        >[0]["onFailure"]
      >
    >[1],
  ) {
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
    const { db, statements } = failedDatabase(null);
    const composition = createWithdrawalComposition(config, {
      db: db as never,
    });
    try {
      await options?.onFailure?.(original as never, failure);
      return statements.filter((statement) =>
        statement.sql.startsWith('INSERT INTO "financial_operator_alert"'),
      );
    } finally {
      await composition.close();
      spy.mockRestore();
    }
  }

  it("opens one operator alert per failed withdrawal with its reason", async () => {
    const inserts = await alertInserts({
      reason: "DESTINATION_ACCOUNT_INVALID",
    });
    expect(inserts).toHaveLength(1);
    const [insert] = inserts;
    expect(insert.sql).toContain(
      "ON CONFLICT (environment, kind, payment_reference) WHERE resolved_at IS NULL DO NOTHING",
    );
    expect(insert.params.slice(1, 9)).toEqual([
      "WITHDRAWAL_UNRESOLVED",
      "warning",
      "sandbox",
      "site-1",
      "account-1",
      "withdrawal-failed:operation-1",
      null,
      JSON.stringify({
        reason: "WITHDRAWAL_FAILED",
        reasonCode: "DESTINATION_ACCOUNT_INVALID",
        attribution: "COUPLE",
        withdrawalId: failed.id,
        amountCents: 2_000,
      }),
    ]);
  });

  it("raises a provider refusal as critical with its status and message", async () => {
    const [insert] = await alertInserts({
      reason: "PROVIDER_REJECTED",
      providerStatus: 422,
      providerMessage: "The amount field is invalid",
    });
    expect(insert.params[2]).toBe("critical");
    expect(JSON.parse(insert.params[8] as string)).toEqual({
      reason: "WITHDRAWAL_FAILED",
      reasonCode: "PROVIDER_REJECTED",
      attribution: "PLATFORM",
      withdrawalId: failed.id,
      amountCents: 2_000,
      providerStatus: 422,
      providerMessage: "The amount field is invalid",
    });
  });

  it("exposes a provider cancellation on a cancelled withdrawal", async () => {
    const spy = withFailureReason("PROVIDER_CANCELLED");
    const { db } = failedDatabase(`pagarme-withdrawal:${"a".repeat(64)}`);
    const composition = createWithdrawalComposition(config, {
      db: db as never,
    });
    try {
      const cancelled = { ...failed, state: "CANCELLED" as const };
      const decorated = await composition.decorateIntent(cancelled);
      expect(decorated).toEqual({
        ...cancelled,
        feeSemantics: "MAXIMUM",
        failureReason: "PROVIDER_CANCELLED",
      });
      expect(withdrawalIntentSchema.safeParse(decorated).success).toBe(true);
    } finally {
      await composition.close();
      spy.mockRestore();
    }
  });
});

describe("withdrawal the couple reported as not received", () => {
  const processing = {
    id: "withdrawal-late",
    siteId: "site-1",
    amountCents: 10_000,
    feeCents: 367,
    netCents: 9_633,
    currency: "BRL" as const,
    destinationVersion: 1,
    state: "PROCESSING" as const,
    createdAt: "2026-12-04T12:00:00.000Z",
    updatedAt: "2026-12-04T12:00:00.000Z",
    mode: "sandbox" as const,
  };
  function database(report: Record<string, unknown> | null) {
    const statements: { sql: string; params: unknown[] }[] = [];
    const execute = vi.fn(async (query: SQL) => {
      const compiled = new PgDialect().sqlToQuery(query);
      statements.push({ sql: compiled.sql, params: compiled.params });
      if (compiled.sql.includes("financial_operator_alert"))
        return { rows: report ? [report] : [] };
      return {
        rows: [
          {
            reference: null,
            snapshot: { feeQuote: { feeSemantics: "MAXIMUM" } },
            provider: "PAGARME",
          },
        ],
      };
    });
    return {
      statements,
      execute,
      db: {
        execute,
        transaction: vi.fn(async (run: (tx: unknown) => unknown) =>
          run({ execute }),
        ),
      },
    };
  }

  it("shows the open report on a processing withdrawal", async () => {
    const { db, statements } = database({
      reportedAt: new Date("2026-12-07T13:30:00.000Z"),
      transferReference: "544417786",
    });
    const composition = createWithdrawalComposition(config, {
      db: db as never,
    });
    try {
      const decorated = await composition.decorateIntent(processing);
      expect(decorated).toEqual({
        ...processing,
        feeSemantics: "MAXIMUM",
        notReceivedReport: {
          reportedAt: "2026-12-07T13:30:00.000Z",
          transferReference: "544417786",
        },
      });
      expect(withdrawalIntentSchema.safeParse(decorated).success).toBe(true);
      const read = statements.find((s) =>
        s.sql.includes("financial_operator_alert"),
      );
      expect(read?.params).toEqual(
        expect.arrayContaining([
          "sandbox",
          "withdrawal-not-received:withdrawal-late",
        ]),
      );
    } finally {
      await composition.close();
    }
  });

  it("leaves a processing withdrawal without a report unchanged", async () => {
    const { db } = database(null);
    const composition = createWithdrawalComposition(config, {
      db: db as never,
    });
    try {
      await expect(composition.decorateIntent(processing)).resolves.toEqual({
        ...processing,
        feeSemantics: "MAXIMUM",
      });
    } finally {
      await composition.close();
    }
  });

  it("resolves the report when the provider settles the withdrawal", async () => {
    const postingModule = await import("./withdrawalPostingRepository");
    const actual = postingModule.createWithdrawalPostingRepository;
    let ports: Parameters<typeof actual>[1] | undefined;
    const spy = vi
      .spyOn(postingModule, "createWithdrawalPostingRepository")
      .mockImplementation((db, options) => {
        ports = options;
        return actual(db, options);
      });
    const { db, statements, execute } = database(null);
    const composition = createWithdrawalComposition(config, {
      db: db as never,
    });
    try {
      const settle =
        ports && "ports" in ports ? ports.ports?.onSettledInTransaction : null;
      expect(settle).toBeTypeOf("function");
      await settle?.(
        { execute } as never,
        {
          withdrawalId: "withdrawal-late",
          environment: "sandbox",
        } as never,
      );
      const update = statements.find((s) =>
        s.sql.startsWith('UPDATE "financial_operator_alert"'),
      );
      expect(update?.params).toEqual(
        expect.arrayContaining([
          "sandbox",
          "WITHDRAWAL_UNRESOLVED",
          "withdrawal-not-received:withdrawal-late",
        ]),
      );
    } finally {
      await composition.close();
      spy.mockRestore();
    }
  });
});
