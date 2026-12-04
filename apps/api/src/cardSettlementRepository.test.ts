import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it, vi } from "vitest";
import {
  type CardSettlementClaim,
  type CardSettlementFeeRead,
  type CardSettlementFeeWrite,
  type CardSettlementStore,
  type CardSettlementWrite,
  createCardSettlementCatchUp,
  createCardSettlementProcessor,
  createCardSettlementStore,
} from "./cardSettlementRepository";
import { CARD_RECEIVABLE_SHORTFALL_ALERT_PREFIX } from "./financialOperatorAlertRepository";
import { PagarmeUnknownOutcomeError } from "./pagarmeHttpClient";
import type { PagarmePayable } from "./pagarmeRecipientClient";

const recipient = "rp_coupleRecipient01";

function payable(change: Partial<PagarmePayable> = {}): PagarmePayable {
  return {
    id: "1",
    recipientId: recipient,
    type: "credit",
    status: "waiting_funds",
    amountCents: 1_027,
    feeCents: 0,
    anticipationFeeCents: 0,
    installment: 1,
    chargeId: "ch_fixtureCharge0001",
    paymentDate: "2026-12-03T03:00:00.000Z",
    ...change,
  };
}

function harness(
  claim: Partial<CardSettlementClaim>,
  reads: Array<PagarmePayable[] | Error>,
  options: {
    alertsEnabled?: boolean;
    at?: Date;
    platformRecipientId?: string;
  } = {},
) {
  let now = options.at ?? new Date("2026-12-03T13:00:00.000Z");
  let row: CardSettlementClaim = {
    id: "settlement-1",
    siteId: "site-1",
    accountId: "account-1",
    environment: "live",
    paymentId: "payment-1",
    chargeReference: "ch_fixtureCharge0001",
    recipientReference: recipient,
    state: "SCHEDULED",
    expectedReleaseOn: "2026-12-03",
    attempts: 0,
    recipientNetCents: 1_000,
    anticipationCents: 27,
    commissionCents: 20,
    grossCents: 1_180,
    predictedAnticipationDays: [32],
    feesObserved: false,
    feeReadAttempts: 0,
    checkDue: true,
    errorSince: null,
    leaseOwner: "lease-1",
    ...claim,
  };
  let nextCheck: number | null = now.getTime();
  let feeRetry: number | null = null;
  const isDue = (at: number | null) => at !== null && at <= now.getTime();
  const writes: CardSettlementWrite[] = [];
  const feeWrites: CardSettlementFeeWrite[] = [];
  function recordFees(write: {
    fees: unknown;
    feeRead: CardSettlementFeeRead | null;
  }) {
    row = {
      ...row,
      feesObserved: row.feesObserved || write.fees !== null,
      feeReadAttempts: write.feeRead?.attempts ?? row.feeReadAttempts,
    };
    if (write.fees !== null) feeRetry = null;
    else if (write.feeRead) feeRetry = write.feeRead.retryAt?.getTime() ?? null;
  }
  const store: CardSettlementStore = {
    claimNext: vi.fn(async () =>
      isDue(nextCheck) || isDue(feeRetry)
        ? { ...row, checkDue: isDue(nextCheck) }
        : null,
    ),
    write: vi.fn(async (_claim, write) => {
      writes.push(write);
      row = {
        ...row,
        state: write.state,
        attempts: write.attempts,
        errorSince: write.errorSince,
      };
      recordFees(write);
      nextCheck = write.nextCheckAt?.getTime() ?? null;
      return true;
    }),
    writeFees: vi.fn(async (_claim, write) => {
      feeWrites.push(write);
      recordFees(write);
      return true;
    }),
    nextDueAt: vi.fn(async () =>
      [nextCheck, feeRetry].reduce<number | null>(
        (min, at) =>
          at === null ? min : min === null ? at : Math.min(min, at),
        null,
      ),
    ),
  };
  const queue = [...reads];
  const payables = {
    listPayables: vi.fn(async () => {
      const next = queue.shift();
      if (!next) throw new Error("unexpected read");
      if (next instanceof Error) throw next;
      return next;
    }),
  };
  const onRecipientCheckScheduled = vi.fn();
  const observe = vi.fn();
  const observeFees = vi.fn();
  const processor = createCardSettlementProcessor({
    store,
    payables,
    alertsEnabled: options.alertsEnabled ?? true,
    now: () => now,
    onRecipientCheckScheduled,
    observe,
    observeFees,
    ...(options.platformRecipientId
      ? { platformRecipientId: options.platformRecipientId }
      : {}),
  });
  return {
    processor,
    store,
    payables,
    writes,
    feeWrites,
    onRecipientCheckScheduled,
    observe,
    observeFees,
    advance(to: Date) {
      now = to;
    },
  };
}

describe("card settlement processor", () => {
  it("reads the charge payables of the couple recipient only", async () => {
    const { processor, payables } = harness({}, [[payable()]]);
    await processor.processNext();
    expect(payables.listPayables).toHaveBeenCalledExactlyOnceWith(recipient, {
      chargeId: "ch_fixtureCharge0001",
    });
  });

  it("reaches RELEASED through ANTICIPATED with two Pagar.me reads", async () => {
    const { processor, payables, writes, advance } = harness({}, [
      [payable({ anticipationFeeCents: 27 })],
      [payable({ status: "paid", anticipationFeeCents: 27 })],
    ]);
    expect(await processor.processNext()).toEqual({ kind: "OBSERVED" });
    expect(writes[0]).toMatchObject({
      state: "ANTICIPATED",
      attempts: 1,
      anticipationFeeCents: 27,
      nextCheckAt: new Date("2026-12-03T21:00:00.000Z"),
      lastErrorCode: null,
      alert: null,
    });
    advance(new Date("2026-12-03T21:00:00.000Z"));
    await processor.nextDueAt();
    await processor.processNext();
    expect(writes[1]).toMatchObject({
      state: "RELEASED",
      releasedOn: "2026-12-03",
      nextCheckAt: null,
      attempts: 2,
    });
    await processor.nextDueAt();
    expect(await processor.processNext()).toEqual({ kind: "IDLE" });
    expect(payables.listPayables).toHaveBeenCalledTimes(2);
  });

  it("stores the late-read phase as SCHEDULED, never as NOT_ANTICIPATED", async () => {
    // Before the denial the couple must not see the anticipation alert: a
    // SCHEDULED row reaches the admin as AWAITING_RELEASE.
    const late = [payable({ paymentDate: "2027-01-04T03:00:00.000Z" })];
    for (const attempts of [0, 1]) {
      const { processor, writes } = harness({ attempts }, [late]);
      await processor.processNext();
      expect(writes[0]).toMatchObject({
        state: "SCHEDULED",
        alert: null,
        scheduleRecipientCheck: false,
      });
    }
  });

  it("denies after two late reads, alerts once and asks for a recipient check", async () => {
    const late = [payable({ paymentDate: "2027-01-04T03:00:00.000Z" })];
    const { processor, writes, onRecipientCheckScheduled } = harness(
      { attempts: 2 },
      [late],
    );
    await processor.processNext();
    expect(writes[0]).toMatchObject({
      state: "NOT_ANTICIPATED",
      nextCheckAt: new Date("2027-01-04T21:00:00.000Z"),
      scheduleRecipientCheck: true,
      alert: {
        reason: "PAYABLE_NOT_ANTICIPATED",
        expectedReleaseOn: "2026-12-03",
        latestPaymentOn: "2027-01-04",
      },
    });
    expect(onRecipientCheckScheduled).toHaveBeenCalledOnce();
  });

  it("does not alert again on a read after the denial", async () => {
    const late = [payable({ paymentDate: "2027-01-04T03:00:00.000Z" })];
    const { processor, writes } = harness(
      { attempts: 3, state: "NOT_ANTICIPATED" },
      [late],
    );
    await processor.processNext();
    expect(writes[0]).toMatchObject({
      state: "NOT_ANTICIPATED",
      alert: null,
      scheduleRecipientCheck: false,
    });
  });

  it("records the denial without an alert while the flag is off", async () => {
    const late = [payable({ paymentDate: "2027-01-04T03:00:00.000Z" })];
    const { processor, writes } = harness({ attempts: 2 }, [late], {
      alertsEnabled: false,
    });
    await processor.processNext();
    expect(writes[0]).toMatchObject({
      state: "NOT_ANTICIPATED",
      alert: null,
      scheduleRecipientCheck: true,
    });
  });

  it("keeps the state on unrecognized payables and backs off", async () => {
    const { processor, writes } = harness({}, [[]]);
    await processor.processNext();
    expect(writes[0]).toMatchObject({
      state: "SCHEDULED",
      attempts: 0,
      lastErrorCode: "PAYABLES_UNRECOGNIZED",
      errorSince: new Date("2026-12-03T13:00:00.000Z"),
      nextCheckAt: new Date("2026-12-03T14:00:00.000Z"),
      alert: null,
    });
  });

  it("backs off provider errors and alerts after 7 days without a valid read", async () => {
    const error = new PagarmeUnknownOutcomeError("server", 503);
    const since = new Date("2026-12-03T13:00:00.000Z");
    const first = harness({ errorSince: since }, [error], {
      at: new Date("2026-12-04T13:00:00.000Z"),
    });
    await first.processor.processNext();
    expect(first.writes[0]).toMatchObject({
      lastErrorCode: "PROVIDER_READ_UNAVAILABLE",
      errorSince: since,
      nextCheckAt: new Date("2026-12-05T13:00:00.000Z"),
      alert: null,
    });
    const week = harness({ errorSince: since }, [error], {
      at: new Date("2026-12-10T13:00:00.000Z"),
    });
    await week.processor.processNext();
    expect(week.writes[0]).toMatchObject({
      state: "SCHEDULED",
      nextCheckAt: new Date("2026-12-11T13:00:00.000Z"),
      alert: { reason: "CHECK_UNAVAILABLE" },
    });
  });

  it("logs each check outcome without personal data or amounts", async () => {
    const ok = harness({}, [[payable()]]);
    await ok.processor.processNext();
    expect(ok.observe).toHaveBeenCalledExactlyOnceWith({
      level: "info",
      event: "card_settlement_check",
      operation: "processNext",
      siteId: "site-1",
      result: "ANTICIPATED",
    });
    const failed = harness({}, [[]]);
    await failed.processor.processNext();
    expect(failed.observe).toHaveBeenCalledExactlyOnceWith({
      level: "warn",
      event: "card_settlement_check",
      operation: "processNext",
      siteId: "site-1",
      result: "SCHEDULED",
      errorCode: "PAYABLES_UNRECOGNIZED",
    });
  });

  it("makes no query and no Pagar.me call when nothing is due", async () => {
    const { processor, store, payables } = harness({}, []);
    vi.mocked(store.nextDueAt).mockResolvedValue(null);
    await processor.nextDueAt();
    for (let cycle = 0; cycle < 3; cycle++)
      expect(await processor.processNext()).toEqual({ kind: "IDLE" });
    expect(store.claimNext).not.toHaveBeenCalled();
    expect(store.write).not.toHaveBeenCalled();
    expect(payables.listPayables).not.toHaveBeenCalled();
  });
});

describe("card settlement fee measurement", () => {
  const platform = "rp_platformRecipient1";
  const coupleRead = (change: Partial<PagarmePayable> = {}) =>
    payable({ amountCents: 1_027, anticipationFeeCents: 30, ...change });
  const platformRead = (change: Partial<PagarmePayable> = {}) =>
    payable({
      id: "2",
      recipientId: platform,
      amountCents: 153,
      feeCents: 31,
      anticipationFeeCents: 4,
      ...change,
    });

  it("records couple and platform fees on the first ANTICIPATED read and logs both shortfalls", async () => {
    const { processor, payables, writes, observeFees } = harness(
      {},
      [[coupleRead()], [platformRead()]],
      { platformRecipientId: platform },
    );
    expect(await processor.processNext()).toEqual({ kind: "OBSERVED" });
    expect(payables.listPayables).toHaveBeenNthCalledWith(2, platform, {
      chargeId: "ch_fixtureCharge0001",
    });
    expect(writes[0]).toMatchObject({
      state: "ANTICIPATED",
      anticipationFeeCents: 30,
      fees: {
        coupleFeeCents: 0,
        coupleNetCents: 997,
        platformAmountCents: 153,
        platformFeeCents: 31,
        platformAnticipationFeeCents: 4,
        predictedAnticipationDays: [32],
      },
    });
    expect(observeFees.mock.calls.map(([event]) => event)).toEqual([
      {
        level: "warn",
        event: "card_settlement_couple_shortfall",
        operation: "processNext",
        siteId: "site-1",
        paymentId: "payment-1",
        shortfallCents: 3,
        anticipationDays: [32],
        predictedAnticipationDays: [32],
      },
      {
        level: "warn",
        event: "card_settlement_platform_shortfall",
        operation: "processNext",
        siteId: "site-1",
        paymentId: "payment-1",
        shortfallCents: 1,
        anticipationDays: [32],
        predictedAnticipationDays: [32],
      },
    ]);
  });

  it("logs no shortfall when the couple and the platform net what was promised", async () => {
    // Priced on the real schedule: C = 1030 carries 30 of anticipation.
    const { processor, writes, observeFees } = harness(
      { anticipationCents: 30, grossCents: 1_184 },
      [
        [coupleRead({ amountCents: 1_030, anticipationFeeCents: 30 })],
        [platformRead({ amountCents: 154 })],
      ],
      { platformRecipientId: platform },
    );
    await processor.processNext();
    expect(writes[0].fees).toMatchObject({
      coupleNetCents: 1_000,
      platformAmountCents: 154,
    });
    expect(observeFees).not.toHaveBeenCalled();
  });

  it("keeps the state when the platform read fails and measures again on the next valid read", async () => {
    const { processor, writes, observeFees, advance } = harness(
      {},
      [
        [coupleRead()],
        new PagarmeUnknownOutcomeError("server", 503),
        [coupleRead({ status: "paid" })],
        [platformRead({ status: "paid" })],
      ],
      { platformRecipientId: platform },
    );
    expect(await processor.processNext()).toEqual({ kind: "OBSERVED" });
    expect(writes[0]).toMatchObject({
      state: "ANTICIPATED",
      attempts: 1,
      lastErrorCode: null,
      errorSince: null,
      fees: null,
    });
    // The failure is reported (no amounts) and a fee-only retry scheduled.
    expect(observeFees).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        event: "card_settlement_fee_read_failed",
        errorCode: "PROVIDER_READ_UNAVAILABLE",
        result: "retry_scheduled",
      }),
    );
    advance(new Date("2026-12-03T21:00:00.000Z"));
    await processor.nextDueAt();
    await processor.processNext();
    expect(writes[1]).toMatchObject({
      state: "RELEASED",
      fees: { coupleNetCents: 997, platformAmountCents: 153 },
    });
  });

  it("measures only once, and never on a late or denied read", async () => {
    const observed = harness({ feesObserved: true }, [[coupleRead()]], {
      platformRecipientId: platform,
    });
    await observed.processor.processNext();
    expect(observed.payables.listPayables).toHaveBeenCalledTimes(1);
    expect(observed.writes[0].fees).toBeNull();
    const late = harness(
      {},
      [[coupleRead({ paymentDate: "2027-01-04T03:00:00.000Z" })]],
      { platformRecipientId: platform },
    );
    await late.processor.processNext();
    expect(late.writes[0]).toMatchObject({ state: "SCHEDULED", fees: null });
    expect(late.payables.listPayables).toHaveBeenCalledTimes(1);
  });

  it("logs the reference days for a legacy quote without predicted days", async () => {
    const { processor, writes, observeFees } = harness(
      { predictedAnticipationDays: null, grossCents: 1_181 },
      [
        [coupleRead()],
        [platformRead({ amountCents: 154, anticipationFeeCents: 3 })],
      ],
      { platformRecipientId: platform },
    );
    await processor.processNext();
    expect(writes[0].fees?.predictedAnticipationDays).toBeNull();
    expect(observeFees).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        event: "card_settlement_couple_shortfall",
        predictedAnticipationDays: [28],
      }),
    );
  });
});

describe("card settlement catch-up sweep", () => {
  it("sweeps again rescanAfterMs after a success, and still retries a failure", async () => {
    const t0 = new Date("2026-12-03T13:00:00.000Z").getTime();
    let now = t0;
    const run = vi
      .fn<() => Promise<{ inserted: number; realigned: number }>>()
      .mockResolvedValueOnce({ inserted: 0, realigned: 0 })
      .mockRejectedValueOnce(new Error("connection reset"))
      .mockResolvedValue({ inserted: 1, realigned: 0 });
    const catchUp = createCardSettlementCatchUp({
      run,
      now: () => new Date(now),
      retryAfterMs: 600_000,
      rescanAfterMs: 6 * 3_600_000,
      observe: () => {},
    });
    await catchUp.maybeRun();
    expect(run).toHaveBeenCalledTimes(1);
    now = t0 + 5 * 3_600_000 + 59 * 60_000;
    await catchUp.maybeRun();
    expect(run).toHaveBeenCalledTimes(1);
    // A card posted by the old API during a deploy overlap is caught here.
    now = t0 + 6 * 3_600_000;
    await catchUp.maybeRun();
    expect(run).toHaveBeenCalledTimes(2);
    // That sweep failed: retried after retryAfterMs, not after 6 h.
    now += 599_999;
    await catchUp.maybeRun();
    expect(run).toHaveBeenCalledTimes(2);
    now += 1;
    await catchUp.maybeRun();
    expect(run).toHaveBeenCalledTimes(3);
  });

  it("runs once, retries a failure only after the interval and never throws", async () => {
    let now = new Date("2026-12-03T13:00:00.000Z");
    const run = vi
      .fn<() => Promise<{ inserted: number; realigned: number }>>()
      .mockRejectedValueOnce(
        new Error('relation "gift_card_settlement" does not exist'),
      )
      .mockResolvedValueOnce({ inserted: 2, realigned: 0 });
    const observe = vi.fn();
    const onInserted = vi.fn();
    const catchUp = createCardSettlementCatchUp({
      run,
      now: () => now,
      retryAfterMs: 600_000,
      rescanAfterMs: 6 * 3_600_000,
      observe,
      onInserted,
    });
    await expect(catchUp.maybeRun()).resolves.toBeUndefined();
    await catchUp.maybeRun();
    expect(run).toHaveBeenCalledOnce();
    expect(observe).toHaveBeenLastCalledWith(
      expect.objectContaining({
        result: "failed",
        errorCode: "CARD_SETTLEMENT_UNAVAILABLE",
      }),
    );
    now = new Date(now.getTime() + 600_000);
    await catchUp.maybeRun();
    expect(run).toHaveBeenCalledTimes(2);
    expect(onInserted).toHaveBeenCalledOnce();
    expect(observe).toHaveBeenLastCalledWith(
      expect.objectContaining({ result: "inserted", count: 2 }),
    );
    await catchUp.maybeRun();
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("logs realigned checks as realigned, not as inserted rows", async () => {
    const observe = vi.fn();
    const onInserted = vi.fn();
    const catchUp = createCardSettlementCatchUp({
      run: async () => ({ inserted: 0, realigned: 3 }),
      now: () => new Date("2026-12-03T13:00:00.000Z"),
      retryAfterMs: 600_000,
      rescanAfterMs: 6 * 3_600_000,
      observe,
      onInserted,
    });
    await catchUp.maybeRun();
    expect(observe).toHaveBeenCalledOnce();
    expect(observe).toHaveBeenCalledWith({
      level: "info",
      event: "card_settlement_sweep",
      operation: "realignCardSettlementChecks",
      result: "realigned",
      count: 3,
    });
    // A check moved earlier may now be due.
    expect(onInserted).toHaveBeenCalledOnce();
  });
});

describe("card settlement fee read failures and retries", () => {
  const platform = "rp_platformRecipient1";
  const coupleRead = (change: Partial<PagarmePayable> = {}) =>
    payable({ amountCents: 1_027, anticipationFeeCents: 30, ...change });
  const platformRead = (change: Partial<PagarmePayable> = {}) =>
    payable({
      id: "2",
      recipientId: platform,
      amountCents: 153,
      feeCents: 31,
      anticipationFeeCents: 4,
      ...change,
    });
  const released = {
    state: "ANTICIPATED" as const,
    attempts: 1,
  };
  const paidAt = new Date("2026-12-03T21:00:00.000Z");
  const failedEvents = (calls: unknown[][]) =>
    calls
      .map(([event]) => event as { event: string })
      .filter((event) => event.event === "card_settlement_fee_read_failed");

  it("reports a platform read that fails on RELEASED, retries it 3 h later and records the fees", async () => {
    const { processor, payables, writes, feeWrites, observeFees, advance } =
      harness(
        released,
        [
          [coupleRead({ status: "paid" })],
          new PagarmeUnknownOutcomeError("server", 503),
          [coupleRead({ status: "paid" })],
          [platformRead({ status: "paid" })],
        ],
        { platformRecipientId: platform, at: paidAt },
      );
    expect(await processor.processNext()).toEqual({ kind: "OBSERVED" });
    expect(writes[0]).toMatchObject({
      state: "RELEASED",
      nextCheckAt: null,
      fees: null,
      // A normal check does not spend the retry budget.
      feeRead: {
        attempts: 0,
        retryAt: new Date("2026-12-04T00:00:00.000Z"),
      },
    });
    expect(failedEvents(observeFees.mock.calls)).toEqual([
      {
        level: "warn",
        event: "card_settlement_fee_read_failed",
        operation: "processNext",
        siteId: "site-1",
        paymentId: "payment-1",
        errorCode: "PROVIDER_READ_UNAVAILABLE",
        result: "retry_scheduled",
        count: 0,
      },
    ]);
    advance(new Date("2026-12-04T00:00:00.000Z"));
    await processor.nextDueAt();
    expect(await processor.processNext()).toEqual({ kind: "OBSERVED" });
    // A fee-only read: the RELEASED state is never written again.
    expect(writes).toHaveLength(1);
    expect(feeWrites[0]).toMatchObject({
      fees: { coupleNetCents: 997, platformAmountCents: 153 },
    });
    expect(payables.listPayables).toHaveBeenCalledTimes(4);
    await processor.nextDueAt();
    expect(await processor.processNext()).toEqual({ kind: "IDLE" });
  });

  it("stops after three retries with one final exhausted event", async () => {
    const reads: Array<PagarmePayable[] | Error> = [
      [coupleRead({ status: "paid" })],
      [],
    ];
    for (let retry = 0; retry < 3; retry++)
      reads.push([coupleRead({ status: "paid" })], []);
    const { processor, payables, feeWrites, observeFees, advance } = harness(
      released,
      reads,
      { platformRecipientId: platform, at: paidAt },
    );
    await processor.processNext();
    for (let retry = 1; retry <= 3; retry++) {
      advance(new Date(paidAt.getTime() + retry * 3 * 3_600_000));
      await processor.nextDueAt();
      expect(await processor.processNext()).toEqual({ kind: "OBSERVED" });
    }
    expect(feeWrites.at(-1)).toMatchObject({
      fees: null,
      feeRead: { attempts: 3, retryAt: null },
    });
    const events = failedEvents(observeFees.mock.calls) as unknown as {
      result: string;
      errorCode: string;
    }[];
    expect(events.map((event) => event.result)).toEqual([
      "retry_scheduled",
      "retry_scheduled",
      "retry_scheduled",
      "exhausted",
    ]);
    expect(
      events.every((event) => event.errorCode === "PAYABLES_UNRECOGNIZED"),
    ).toBe(true);
    advance(new Date(paidAt.getTime() + 30 * 3_600_000));
    await processor.nextDueAt();
    expect(await processor.processNext()).toEqual({ kind: "IDLE" });
    expect(payables.listPayables).toHaveBeenCalledTimes(8);
  });

  it("treats platform payables that do not add up to G − C as incomplete", async () => {
    const { writes, processor, observeFees } = harness(
      {},
      [[coupleRead()], [platformRead({ amountCents: 100 })]],
      { platformRecipientId: platform },
    );
    await processor.processNext();
    expect(writes[0]).toMatchObject({
      state: "ANTICIPATED",
      fees: null,
      feeRead: { attempts: 0 },
    });
    expect(failedEvents(observeFees.mock.calls)).toEqual([
      expect.objectContaining({ errorCode: "PAYABLES_INCOMPLETE" }),
    ]);
  });

  it("never measures a charge that was not anticipated", async () => {
    const { processor, payables, writes } = harness(
      { state: "NOT_ANTICIPATED", attempts: 3 },
      [[coupleRead({ status: "paid" })]],
      { platformRecipientId: platform, at: paidAt },
    );
    await processor.processNext();
    expect(writes[0]).toMatchObject({
      state: "RELEASED",
      fees: null,
      feeRead: null,
    });
    expect(payables.listPayables).toHaveBeenCalledTimes(1);
  });

  it("reports a missing platform recipient once per process", async () => {
    const { processor, observeFees, advance } = harness(
      {},
      [[coupleRead()], [coupleRead({ status: "paid" })]],
      { at: new Date("2026-12-03T13:00:00.000Z") },
    );
    await processor.processNext();
    advance(paidAt);
    await processor.nextDueAt();
    await processor.processNext();
    expect(failedEvents(observeFees.mock.calls)).toEqual([
      {
        level: "warn",
        event: "card_settlement_fee_read_failed",
        operation: "processNext",
        siteId: "site-1",
        paymentId: "payment-1",
        errorCode: "PLATFORM_RECIPIENT_UNSET",
        result: "disabled",
      },
    ]);
  });

  it("alerts when the platform anticipation measured exceeds the modelled one", async () => {
    const { processor, observeFees } = harness(
      {},
      [[coupleRead()], [platformRead({ anticipationFeeCents: 6 })]],
      { platformRecipientId: platform },
    );
    await processor.processNext();
    // Modelled: round((153 − 31) · 2.72% · 32/30) = round(3.54) = 4.
    expect(observeFees).toHaveBeenCalledWith({
      level: "warn",
      event: "card_settlement_platform_anticipation_above_model",
      operation: "processNext",
      siteId: "site-1",
      paymentId: "payment-1",
      modelledCents: 4,
      measuredCents: 6,
      predictedAnticipationDays: [32],
    });
  });

  it("never alerts on a legacy order without predicted days (the 30·i − 2 reference is below the real days)", async () => {
    // Reference model: round((153 − 31) · 2.72% · 28/30) = 3 < 4 measured.
    const { processor, observeFees } = harness(
      { predictedAnticipationDays: null },
      [[coupleRead()], [platformRead()]],
      { platformRecipientId: platform },
    );
    await processor.processNext();
    expect(
      observeFees.mock.calls.some(
        ([event]) =>
          event.event === "card_settlement_platform_anticipation_above_model",
      ),
    ).toBe(false);
  });

  it("keeps a valid state read when the fee measurement throws, and reports it as a failed fee read", async () => {
    // Seven predicted days make the model throw (it allows 1x to 6x).
    const { processor, writes, observeFees } = harness(
      { predictedAnticipationDays: [32, 60, 88, 118, 148, 179, 209] },
      [[coupleRead()], [platformRead()]],
      { platformRecipientId: platform },
    );
    expect(await processor.processNext()).toEqual({ kind: "OBSERVED" });
    expect(writes[0]).toMatchObject({
      state: "ANTICIPATED",
      attempts: 1,
      lastErrorCode: null,
      errorSince: null,
      fees: null,
      feeRead: { attempts: 0 },
    });
    expect(observeFees).toHaveBeenCalledWith(
      expect.objectContaining({
        event: "card_settlement_fee_read_failed",
        result: "retry_scheduled",
      }),
    );
  });

  it("spends the retry budget on retry reads only, not on normal checks", async () => {
    // Platform read fails on the ANTICIPATED read and on the RELEASED read.
    const { processor, writes, observeFees, advance } = harness(
      {},
      [[coupleRead()], [], [coupleRead({ status: "paid" })], []],
      { platformRecipientId: platform },
    );
    await processor.processNext();
    advance(paidAt);
    await processor.nextDueAt();
    await processor.processNext();
    expect(writes.map((write) => write.feeRead?.attempts)).toEqual([0, 0]);
    expect(writes[1]).toMatchObject({
      state: "RELEASED",
      feeRead: { retryAt: new Date("2026-12-04T00:00:00.000Z") },
    });
    expect(
      failedEvents(observeFees.mock.calls).map(
        (event) => (event as unknown as { result: string }).result,
      ),
    ).toEqual(["retry_scheduled", "retry_scheduled"]);
  });

  it("reports exhaustion once: a later normal check failure stays quiet", async () => {
    const { processor, writes, observeFees } = harness(
      { feeReadAttempts: 3 },
      [[coupleRead()], []],
      { platformRecipientId: platform },
    );
    await processor.processNext();
    expect(writes[0]).toMatchObject({
      state: "ANTICIPATED",
      fees: null,
      feeRead: null,
    });
    expect(failedEvents(observeFees.mock.calls)).toEqual([]);
  });

  it("does not alert when the platform anticipation matches the model", async () => {
    const { processor, observeFees } = harness(
      {},
      [[coupleRead()], [platformRead()]],
      { platformRecipientId: platform },
    );
    await processor.processNext();
    expect(
      observeFees.mock.calls.some(
        ([event]) =>
          event.event === "card_settlement_platform_anticipation_above_model",
      ),
    ).toBe(false);
  });
});

describe("card receivable below the promised gift", () => {
  // The 1x legacy charge of 2026-12-01: C = 1027, Pagar.me charged 30.
  const short = { anticipationFeeCents: 30 };

  it("opens a critical shortfall alert on the first final read, with amounts and days only", async () => {
    const { processor, writes } = harness({}, [[payable(short)]]);
    await processor.processNext();
    expect(writes[0]).toMatchObject({
      state: "ANTICIPATED",
      alert: null,
      shortfallAlert: {
        promisedCents: 1_000,
        netCents: 997,
        shortfallCents: 3,
        anticipationFeeCents: 30,
        impliedAnticipationDays: [32],
        predictedAnticipationDays: [32],
      },
    });
  });

  it("opens it on a RELEASED first read and after a denial, without a platform recipient", async () => {
    const paid = [payable({ ...short, status: "paid" })];
    for (const state of ["SCHEDULED", "NOT_ANTICIPATED"] as const) {
      const { processor, writes } = harness({ state }, [paid]);
      await processor.processNext();
      expect(writes[0]).toMatchObject({
        state: "RELEASED",
        shortfallAlert: { netCents: 997, shortfallCents: 3 },
      });
    }
  });

  it("does not open it when the couple nets the promised gift", async () => {
    const { processor, writes } = harness({}, [
      [payable({ anticipationFeeCents: 27 })],
    ]);
    await processor.processNext();
    expect(writes[0]).toMatchObject({
      state: "ANTICIPATED",
      shortfallAlert: null,
    });
  });

  it("does not open it again when an anticipated charge is released", async () => {
    const { processor, writes } = harness({ state: "ANTICIPATED" }, [
      [payable({ ...short, status: "paid" })],
    ]);
    await processor.processNext();
    expect(writes[0]).toMatchObject({
      state: "RELEASED",
      shortfallAlert: null,
    });
  });

  it("does not open it on a late read", async () => {
    const late = harness({}, [
      [payable({ ...short, paymentDate: "2027-01-04T03:00:00.000Z" })],
    ]);
    await late.processor.processNext();
    expect(late.writes[0]).toMatchObject({
      state: "SCHEDULED",
      shortfallAlert: null,
    });
  });

  it("opens it while the anticipation alerts flag is off: the amounts are final", async () => {
    // The flag guards the anticipation classifier; a measured shortfall is
    // money the couple was promised and must reach an operator.
    const off = harness({}, [[payable(short)]], { alertsEnabled: false });
    await off.processor.processNext();
    expect(off.writes[0]).toMatchObject({
      state: "ANTICIPATED",
      shortfallAlert: { netCents: 997, shortfallCents: 3 },
    });
  });

  it("writes the alert in the state transaction, keyed by the charge", async () => {
    const dialect = new PgDialect();
    const queries: { sql: string; params: unknown[] }[] = [];
    let committed = false;
    const tx = {
      execute: vi.fn(async (statement: SQL) => {
        queries.push(dialect.sqlToQuery(statement));
        return { rows: [{ id: "settlement-1" }] };
      }),
    };
    const db = {
      execute: vi.fn(async () => {
        throw new Error("outside the transaction");
      }),
      transaction: vi.fn(
        async (callback: (tx: unknown) => Promise<unknown>) => {
          const result = await callback(tx);
          committed = true;
          return result;
        },
      ),
    };
    const store = createCardSettlementStore(db as never, {
      environment: "live",
      instanceId: "instance-1",
    });
    const claim = {
      id: "settlement-1",
      siteId: "site-1",
      accountId: "account-1",
      environment: "live",
      paymentId: "payment-1",
      chargeReference: "ch_fixtureCharge0001",
      recipientReference: recipient,
      state: "SCHEDULED",
      expectedReleaseOn: "2026-12-03",
      attempts: 0,
      recipientNetCents: 1_000,
      anticipationCents: 27,
      commissionCents: 20,
      grossCents: 1_180,
      predictedAnticipationDays: [28],
      feesObserved: false,
      feeReadAttempts: 0,
      checkDue: true,
      errorSince: null,
      leaseOwner: "lease-1",
    } satisfies CardSettlementClaim;
    const write: CardSettlementWrite = {
      state: "ANTICIPATED",
      attempts: 1,
      installments: [],
      anticipationFeeCents: 30,
      releasedOn: null,
      nextCheckAt: null,
      lastCheckedAt: new Date("2026-12-03T13:00:00.000Z"),
      lastErrorCode: null,
      errorSince: null,
      alert: null,
      shortfallAlert: {
        promisedCents: 1_000,
        netCents: 997,
        shortfallCents: 3,
        anticipationFeeCents: 30,
        impliedAnticipationDays: [32],
        predictedAnticipationDays: [28],
      },
      scheduleRecipientCheck: false,
      fees: null,
      feeRead: null,
    };
    expect(
      await store.write(claim, write, new Date("2026-12-03T13:00:00.000Z")),
    ).toBe(true);
    expect(committed).toBe(true);
    expect(db.execute).not.toHaveBeenCalled();
    const insert = queries.find((query) =>
      query.sql.includes("financial_operator_alert"),
    );
    expect(insert?.params).toEqual(
      expect.arrayContaining([
        "ANTICIPATION_DENIED",
        "critical",
        "live",
        "site-1",
        "account-1",
        `${CARD_RECEIVABLE_SHORTFALL_ALERT_PREFIX}ch_fixtureCharge0001`,
      ]),
    );
    const details = JSON.parse(
      String(insert?.params.find((param) => String(param).startsWith("{"))),
    );
    expect(details).toEqual({
      promisedCents: 1_000,
      netCents: 997,
      shortfallCents: 3,
      anticipationFeeCents: 30,
      impliedAnticipationDays: "32",
      predictedAnticipationDays: "28",
    });
  });
});
