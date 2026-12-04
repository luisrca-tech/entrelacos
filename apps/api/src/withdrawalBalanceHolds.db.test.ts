import {
  createDatabaseConnection,
  verifyDatabaseConnection,
} from "@entrelacos/database";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  outstandingWithdrawalHoldCentsSql,
  withdrawalHoldOutsideBalance,
  withdrawalHoldOutsideBalanceSql,
} from "./withdrawalBalanceHolds";
import { checkPagarmeWithdrawalDispatchBudget } from "./withdrawalComposition";
import type { OriginalWithdrawal } from "./withdrawalExecution";

// The balance read on 2026-12-04 for demo-wedding: R$ 16,30 at Pagar.me,
// observed after transfer 544417786 (R$ 10,00) was created and recorded.
const observedAt = new Date("2026-12-04T14:58:00.000Z");
const scope = {
  siteId: "site-one",
  accountId: "account-one",
  environment: "sandbox",
  balanceObservedAt: observedAt,
};

type Row = [
  id: string,
  state: string,
  reservation: string,
  reservedCents: number,
  providerReference: string | null,
  updatedAt: string,
  accountId?: string,
];

describe("outstanding withdrawal holds", () => {
  const connection = createDatabaseConnection({ target: "test" });
  const connect = () => connection.pool.connect();
  let client: Awaited<ReturnType<typeof connect>>;
  beforeAll(async () => {
    await verifyDatabaseConnection(connection);
    client = await connect();
    // Shadows the real table for this session only (pg_temp comes first).
    await client.query(`CREATE TEMP TABLE withdrawal_intent (
      id text PRIMARY KEY, site_id text NOT NULL, account_id text NOT NULL,
      environment text NOT NULL, state text NOT NULL,
      reservation_state text NOT NULL, reserved_cents integer NOT NULL,
      provider_reference text, updated_at timestamptz NOT NULL
    )`);
  });
  beforeEach(async () => {
    await client.query("TRUNCATE withdrawal_intent");
  });
  afterAll(async () => {
    client?.release();
    await connection.close();
  });

  async function seed(...rows: Row[]) {
    for (const [id, state, reservation, cents, reference, at, account] of rows)
      await client.query(
        "INSERT INTO withdrawal_intent VALUES ($1,'site-one',$2,'sandbox',$3,$4,$5,$6,$7)",
        [
          id,
          account ?? "account-one",
          state,
          reservation,
          cents,
          reference,
          at,
        ],
      );
  }
  async function outstanding(extra: { excludeWithdrawalId?: string } = {}) {
    const result = await drizzle(client).execute(
      sql`SELECT ${outstandingWithdrawalHoldCentsSql({ ...scope, ...extra })} AS "heldCents"`,
    );
    return BigInt(String(result.rows[0].heldCents));
  }

  it("does not take a transfer Pagar.me already created off the balance again", async () => {
    await seed([
      "a3ac97be",
      "PROCESSING",
      "HELD",
      1000,
      "tr_544417786",
      "2026-12-04T14:50:00.000001Z",
    ]);
    // 1630 - 0 covers a request of 800.
    expect(await outstanding()).toBe(0n);
  });

  it("keeps the holds Pagar.me has not received yet", async () => {
    await seed(
      ["requested", "REQUESTED", "HELD", 1000, null, "2026-12-04T14:50:00Z"],
      [
        "awaiting",
        "AWAITING_AUTHORIZATION",
        "HELD",
        200,
        null,
        "2026-12-04T14:51:00Z",
      ],
      // Armed for dispatch: the transfer may or may not exist yet.
      ["armed", "PROCESSING", "HELD", 30, null, "2026-12-04T14:52:00Z"],
    );
    // 1630 - 1230 = 400 no longer covers 800.
    expect(await outstanding()).toBe(1230n);
  });

  it("keeps an UNKNOWN hold even with a provider reference", async () => {
    await seed(
      ["unknown", "UNKNOWN", "HELD", 1000, "tr_1", "2026-12-04T14:50:00Z"],
      ["unknown-bare", "UNKNOWN", "HELD", 7, null, "2026-12-04T14:50:00Z"],
    );
    expect(await outstanding()).toBe(1007n);
  });

  it("keeps a transfer recorded after the balance was observed", async () => {
    await seed([
      "late",
      "PROCESSING",
      "HELD",
      1000,
      "tr_2",
      "2026-12-04T14:58:00.000001Z",
    ]);
    expect(await outstanding()).toBe(1000n);
    await client.query("TRUNCATE withdrawal_intent");
    await seed([
      "same-instant",
      "PROCESSING",
      "HELD",
      1000,
      "tr_3",
      "2026-12-04T14:58:00Z",
    ]);
    expect(await outstanding()).toBe(0n);
  });

  it("ignores released, consumed, other accounts and the excluded withdrawal", async () => {
    await seed(
      ["done", "COMPLETED", "CONSUMED", 0, "tr_4", "2026-12-04T14:00:00Z"],
      ["failed", "FAILED", "RELEASED", 0, "tr_5", "2026-12-04T14:00:00Z"],
      [
        "other",
        "REQUESTED",
        "HELD",
        500,
        null,
        "2026-12-04T14:00:00Z",
        "account-two",
      ],
      ["self", "REQUESTED", "HELD", 900, null, "2026-12-04T14:00:00Z"],
      ["sibling", "REQUESTED", "HELD", 40, null, "2026-12-04T14:00:00Z"],
    );
    expect(await outstanding()).toBe(940n);
    expect(await outstanding({ excludeWithdrawalId: "self" })).toBe(40n);
  });

  describe("Pagar.me dispatch budget", () => {
    // Dispatching a new R$ 8,00 withdrawal against R$ 16,30.
    const original = {
      correlation: {
        siteId: "site-one",
        accountId: "account-one",
        accountReference: "rp_fixtureRecipient01",
        environment: "sandbox",
        withdrawalId: "new",
        amountCents: 800,
        feeCents: 367,
        netCents: 433,
      },
    } as unknown as OriginalWithdrawal;
    const dispatch = () =>
      checkPagarmeWithdrawalDispatchBudget(
        drizzle(client),
        original,
        async (binding) => ({
          source: "provider",
          provider: "PAGARME",
          siteId: binding.siteId,
          accountBindingId: binding.accountBindingId,
          accountReference: binding.accountReference,
          environment: "sandbox",
          currency: "BRL",
          observedAt,
          balanceCents: 1_630,
        }),
        () => new Date(observedAt.getTime() + 1_000),
      );

    it("dispatches when the other transfer is already out of the balance", async () => {
      await seed(
        [
          "a3ac97be",
          "PROCESSING",
          "HELD",
          1000,
          "tr_544417786",
          "2026-12-04T14:50:00Z",
        ],
        // Its own hold is never one of the others.
        ["new", "PROCESSING", "HELD", 800, null, "2026-12-04T14:57:00Z"],
      );
      await expect(dispatch()).resolves.toBeUndefined();
    });

    it.each([
      ["REQUESTED", null],
      ["AWAITING_AUTHORIZATION", null],
      ["PROCESSING", null],
      ["UNKNOWN", "tr_544417786"],
    ])(
      "refuses while another %s hold is not out of the balance",
      async (state, reference) => {
        await seed(
          ["other", state, "HELD", 1000, reference, "2026-12-04T14:50:00Z"],
          ["new", "PROCESSING", "HELD", 800, null, "2026-12-04T14:57:00Z"],
        );
        await expect(dispatch()).rejects.toMatchObject({
          code: "WITHDRAWAL_UNAVAILABLE",
        });
      },
    );
  });

  it("decides every row exactly like the in-memory rule", async () => {
    const rows: Row[] = [];
    let index = 0;
    for (const state of [
      "REQUESTED",
      "AWAITING_AUTHORIZATION",
      "PROCESSING",
      "UNKNOWN",
    ])
      for (const reference of [null, "tr_x"])
        for (const at of [
          "2026-12-04T14:57:59.999999Z",
          "2026-12-04T14:58:00Z",
          "2026-12-04T14:58:00.000001Z",
        ])
          rows.push([`held-${index++}`, state, "HELD", 1, reference, at]);
    rows.push(
      ["completed", "COMPLETED", "CONSUMED", 0, "tr_y", "2026-12-04T14:00:00Z"],
      ["cancelled", "CANCELLED", "RELEASED", 0, null, "2026-12-04T14:00:00Z"],
    );
    await seed(...rows);
    const result = await drizzle(client).execute(
      sql`SELECT w.id, w.state, w.reservation_state AS "reservationState", w.provider_reference AS "providerReference", w.updated_at::text AS "updatedAt", ${withdrawalHoldOutsideBalanceSql(observedAt)} AS "outside" FROM withdrawal_intent w ORDER BY w.id`,
    );
    expect(result.rows).toHaveLength(rows.length);
    for (const row of result.rows)
      expect([row.id, row.outside]).toEqual([
        row.id,
        withdrawalHoldOutsideBalance(row, observedAt),
      ]);
  });
});
