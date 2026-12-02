import { describe, expect, it, vi } from "vitest";
import type { PagarmeRecipient } from "./pagarmeRecipientClient";
import {
  anticipationSettingsMatch,
  createRecipientAnticipationCheckProcessor,
  type RecipientAnticipationCheckClaim,
  type RecipientAnticipationCheckStore,
  type RecipientAnticipationCheckWrite,
} from "./recipientAnticipationCheck";

const expected = {
  enabled: true,
  type: "1025",
  delay: 1,
  volumePercentage: 100,
};
const now = new Date("2026-12-03T13:00:00.000Z");

function recipient(
  automaticAnticipation: PagarmeRecipient["automaticAnticipation"],
): PagarmeRecipient {
  return {
    id: "rp_coupleRecipient01",
    code: "account-1",
    status: "active",
    kyc: { status: null, statusReason: null },
    bankAccount: null,
    automaticAnticipation,
  };
}

function harness(
  claim: Partial<RecipientAnticipationCheckClaim> | null,
  reads: PagarmeRecipient["automaticAnticipation"][],
  options: { alertsEnabled?: boolean; applied?: boolean } = {},
) {
  const writes: RecipientAnticipationCheckWrite[] = [];
  let due: number | null = now.getTime();
  const store: RecipientAnticipationCheckStore = {
    claimNext: vi.fn(async () =>
      claim === null
        ? null
        : {
            accountId: "account-1",
            siteId: "site-1",
            environment: "live" as const,
            recipientReference: "rp_coupleRecipient01",
            state: "UNVERIFIED" as const,
            reapplyAllowed: false,
            attempts: 0,
            leaseOwner: "lease-1",
            ...claim,
          },
    ),
    write: vi.fn(async (_claim, write) => {
      writes.push(write);
      return true;
    }),
    nextDueAt: vi.fn(async () => due),
  };
  const queue = [...reads];
  const recipients = {
    getRecipient: vi.fn(async () => {
      if (!queue.length) throw new Error("no more reads");
      return recipient(queue.shift() ?? null);
    }),
    applyAutomaticAnticipation: vi.fn(async () => options.applied ?? true),
  };
  const observe = vi.fn();
  const processor = createRecipientAnticipationCheckProcessor({
    store,
    recipients,
    alertsEnabled: options.alertsEnabled ?? true,
    now: () => now,
    observe,
  });
  return {
    observe,
    processor,
    store,
    recipients,
    writes,
    setDue(value: number | null) {
      due = value;
    },
  };
}

describe("recipient anticipation settings", () => {
  it("expects type 1025, delay 1, enabled and 100% or absent volume", () => {
    expect(anticipationSettingsMatch(expected)).toBe(true);
    expect(
      anticipationSettingsMatch({ ...expected, volumePercentage: null }),
    ).toBe(true);
    for (const settings of [
      null,
      { ...expected, enabled: false },
      { ...expected, type: "full" },
      { ...expected, delay: 29 },
      { ...expected, volumePercentage: 50 },
    ])
      expect(anticipationSettingsMatch(settings)).toBe(false);
  });
});

describe("recipient anticipation check processor", () => {
  it("confirms matching settings and stops checking", async () => {
    const { processor, writes, recipients } = harness({}, [expected]);
    expect(await processor.processNext()).toEqual({ kind: "OBSERVED" });
    expect(recipients.applyAutomaticAnticipation).not.toHaveBeenCalled();
    expect(writes).toEqual([
      expect.objectContaining({
        state: "CONFIRMED",
        nextCheckAt: null,
        reapplyAllowed: false,
        observed: expected,
        alert: null,
      }),
    ]);
  });

  it("alerts without a PATCH when the settings diverge and our own PATCH never failed", async () => {
    const diverged = { ...expected, delay: 29 };
    const { processor, writes, recipients } = harness(
      { reapplyAllowed: false },
      [diverged],
    );
    await processor.processNext();
    expect(recipients.applyAutomaticAnticipation).not.toHaveBeenCalled();
    expect(recipients.getRecipient).toHaveBeenCalledOnce();
    expect(writes).toEqual([
      expect.objectContaining({
        state: "MISMATCH",
        nextCheckAt: null,
        observed: diverged,
        alert: { reason: "RECIPIENT_SETTINGS_MISMATCH" },
      }),
    ]);
  });

  it("re-sends the PATCH and reads again when our own PATCH had failed", async () => {
    const { processor, writes, recipients } = harness(
      { reapplyAllowed: true },
      [null, expected],
    );
    await processor.processNext();
    expect(
      recipients.applyAutomaticAnticipation,
    ).toHaveBeenCalledExactlyOnceWith("rp_coupleRecipient01", "account-1");
    expect(recipients.getRecipient).toHaveBeenCalledTimes(2);
    expect(
      recipients.applyAutomaticAnticipation.mock.invocationCallOrder[0],
    ).toBeLessThan(recipients.getRecipient.mock.invocationCallOrder[1] ?? 0);
    expect(writes).toEqual([
      expect.objectContaining({
        state: "CONFIRMED",
        reapplyAllowed: false,
        alert: null,
      }),
    ]);
  });

  it("retries the PATCH at 1 h, 6 h and 24 h, then alerts", async () => {
    const delays: Array<number | null> = [];
    for (const attempts of [0, 1, 2, 3]) {
      const { processor, writes } = harness(
        { reapplyAllowed: true, attempts },
        [null, null],
        { applied: false },
      );
      await processor.processNext();
      const [write] = writes;
      delays.push(
        write?.nextCheckAt ? write.nextCheckAt.getTime() - now.getTime() : null,
      );
      if (attempts < 3)
        expect(write).toMatchObject({
          state: "UNVERIFIED",
          attempts: attempts + 1,
          reapplyAllowed: true,
          alert: null,
        });
      else
        expect(write).toMatchObject({
          state: "MISMATCH",
          reapplyAllowed: false,
          alert: { reason: "RECIPIENT_SETTINGS_MISMATCH" },
        });
    }
    expect(delays).toEqual([3_600_000, 21_600_000, 86_400_000, null]);
  });

  it("logs each check outcome without personal data", async () => {
    const { processor, observe } = harness({}, [{ ...expected, delay: 29 }]);
    await processor.processNext();
    expect(observe).toHaveBeenCalledExactlyOnceWith({
      level: "warn",
      event: "recipient_anticipation_check",
      operation: "processNext",
      siteId: "site-1",
      result: "MISMATCH",
      errorCode: "ANTICIPATION_SETTINGS_MISMATCH",
    });
  });

  it("creates no alert while the alert flag is off", async () => {
    const { processor, writes } = harness({}, [{ ...expected, delay: 29 }], {
      alertsEnabled: false,
    });
    await processor.processNext();
    expect(writes).toEqual([
      expect.objectContaining({ state: "MISMATCH", alert: null }),
    ]);
  });

  it("backs off a failed read without changing the state", async () => {
    const { processor, writes } = harness({ attempts: 1 }, []);
    await processor.processNext();
    expect(writes).toEqual([
      expect.objectContaining({
        state: "UNVERIFIED",
        attempts: 2,
        lastErrorCode: "PROVIDER_READ_UNAVAILABLE",
        nextCheckAt: new Date(now.getTime() + 21_600_000),
        alert: null,
      }),
    ]);
  });

  it("makes no query and no Pagar.me call when nothing is due", async () => {
    const { processor, store, recipients, setDue } = harness({}, [expected]);
    setDue(now.getTime() + 60_000);
    expect(await processor.nextDueAt()).toBe(now.getTime() + 60_000);
    expect(await processor.processNext()).toEqual({ kind: "IDLE" });
    setDue(null);
    await processor.nextDueAt();
    expect(await processor.processNext()).toEqual({ kind: "IDLE" });
    expect(store.claimNext).not.toHaveBeenCalled();
    expect(recipients.getRecipient).not.toHaveBeenCalled();
    // A scheduling signal (recipient.updated) makes the next cycle claim.
    processor.markDue();
    await processor.processNext();
    expect(store.claimNext).toHaveBeenCalledOnce();
  });
});
