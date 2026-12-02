import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  GiftPaymentWorker,
  GiftPaymentWorkerResult,
} from "./giftPaymentWorker";
import {
  AUXILIARY_QUEUE_RETRY_MS,
  combineGiftPaymentDeadlines,
  combineGiftPaymentWorkerResults,
  createGiftPaymentWorkerLoop,
  type GiftPaymentWorkerLoop,
  type GiftPaymentWorkerLoopOptions,
  isolateAuxiliaryQueue,
} from "./giftPaymentWorkerLoop";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function fixture() {
  const processNextReceivedPayment = vi
    .fn<GiftPaymentWorker["processNextReceivedPayment"]>()
    .mockResolvedValue({ kind: "IDLE" });
  const options: GiftPaymentWorkerLoopOptions = {
    worker: { processNextReceivedPayment },
    nextDueAt: vi.fn(async (): Promise<number | null> => null),
    idleDelayMs: 100,
    retryDelayMs: 20,
    maxRetryDelayMs: 50,
  };
  return { options, processNextReceivedPayment };
}

async function settle() {
  for (let index = 0; index < 8; index++) await Promise.resolve();
}

const progressKinds = [
  "POSTED",
  "OBSERVED",
  "DUPLICATE",
  "NO_REGRESSION",
  "DEAD_LETTER",
] as const;

describe("private received payment worker loop", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("waits for the persisted deadline after a retry and reloads it on restart", async () => {
    const values = fixture();
    const dueAt = Date.now() + 70;
    const attempt = vi.fn();
    values.options.nextDueAt = async () => dueAt;
    values.processNextReceivedPayment.mockImplementation(async () => {
      if (Date.now() < dueAt) return { kind: "RETRY" };
      attempt();
      return { kind: "IDLE" };
    });
    const first = createGiftPaymentWorkerLoop(values.options);
    first.start();
    await vi.advanceTimersByTimeAsync(30);
    expect(values.processNextReceivedPayment).toHaveBeenCalledTimes(1);
    await first.stop();

    const restarted = createGiftPaymentWorkerLoop(values.options);
    restarted.start();
    await vi.advanceTimersByTimeAsync(39);
    expect(values.processNextReceivedPayment).toHaveBeenCalledTimes(2);
    expect(attempt).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(attempt).toHaveBeenCalledOnce();
    await restarted.stop();
  });

  it("coalesces signals received during a stale deadline read", async () => {
    const values = fixture();
    const due = deferred<number | null>();
    values.options.nextDueAt = vi
      .fn()
      .mockReturnValueOnce(due.promise)
      .mockResolvedValue(null);
    const loop = createGiftPaymentWorkerLoop(values.options);
    loop.start();
    await settle();
    loop.wake();
    loop.wake();
    due.resolve(null);
    await vi.advanceTimersByTimeAsync(0);
    expect(values.processNextReceivedPayment).toHaveBeenCalledTimes(2);
    await loop.stop();
  });

  it("recovers a durable operation without a signal on the next safety sweep", async () => {
    const values = fixture();
    values.options.idleDelayMs = 1_800_000;
    let persisted = false;
    const processed = vi.fn();
    values.processNextReceivedPayment.mockImplementation(async () => {
      if (persisted) {
        processed();
        persisted = false;
      }
      return { kind: "IDLE" };
    });
    const loop = createGiftPaymentWorkerLoop(values.options);
    loop.start();
    await settle();
    persisted = true;
    await vi.advanceTimersByTimeAsync(1_799_999);
    expect(values.processNextReceivedPayment).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(processed).toHaveBeenCalledOnce();
    loop.wake();
    loop.wake();
    await vi.advanceTimersByTimeAsync(0);
    expect(values.processNextReceivedPayment).toHaveBeenCalledTimes(3);
    expect(processed).toHaveBeenCalledOnce();
    await loop.stop();
  });

  it("does not dispatch or schedule work during construction or stop before start", async () => {
    const values = fixture();
    const loop = createGiftPaymentWorkerLoop(values.options);
    const stopped = loop.stop();
    expect(loop.stop()).toBe(stopped);
    await stopped;
    expect(values.processNextReceivedPayment).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(
    (["idleDelayMs", "retryDelayMs", "maxRetryDelayMs"] as const).flatMap(
      (field) =>
        [0, -1, 0.5, Number.NaN, Number.POSITIVE_INFINITY, 2_147_483_648].map(
          (value) => ({ field, value }),
        ),
    ),
  )(
    "rejects invalid native timer configuration: $field=$value",
    ({ field, value }) => {
      const values = fixture();
      values.options[field] = value;
      expect(() => createGiftPaymentWorkerLoop(values.options)).toThrow();
      expect(values.processNextReceivedPayment).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it("rejects a retry cap below its initial delay before dispatch", () => {
    const values = fixture();
    values.options.maxRetryDelayMs = 19;
    expect(() => createGiftPaymentWorkerLoop(values.options)).toThrow();
    expect(values.processNextReceivedPayment).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([null, {}, { processNextReceivedPayment: null }])(
    "rejects an incomplete worker port: %j",
    (worker) => {
      const values = fixture();
      Object.assign(values.options, { worker });
      expect(() => createGiftPaymentWorkerLoop(values.options)).toThrow();
      expect(values.processNextReceivedPayment).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it("accepts the native timer upper bound without overflowing to an immediate wait", async () => {
    const values = fixture();
    values.options.idleDelayMs = 2_147_483_647;
    const loop = createGiftPaymentWorkerLoop(values.options);
    loop.start();
    await settle();
    await vi.advanceTimersByTimeAsync(2_147_483_646);
    expect(values.processNextReceivedPayment).toHaveBeenCalledTimes(1);
    await loop.stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("pins the original callable, receiver, scope and cadence across pending steps, waits and restart", async () => {
    const values = fixture();
    const step = deferred<GiftPaymentWorkerResult>();
    const receiver = {
      scope: "original-account/sandbox",
      processNextReceivedPayment: vi.fn(function (this: { scope: string }) {
        expect(this).toBe(receiver);
        expect(this.scope).toBe("original-account/sandbox");
        return step.promise;
      }),
    };
    values.options.worker = receiver;
    const original = receiver.processNextReceivedPayment;
    const replacement = vi.fn().mockResolvedValue({ kind: "POSTED" });
    const loop = createGiftPaymentWorkerLoop(values.options);
    receiver.processNextReceivedPayment = replacement;
    values.options.worker = {
      scope: "foreign-account/live",
      processNextReceivedPayment: replacement,
    } as GiftPaymentWorker;
    values.options.idleDelayMs = 1;
    values.options.retryDelayMs = 1;
    values.options.maxRetryDelayMs = 1;
    loop.start();
    expect(original).toHaveBeenCalledTimes(1);
    step.resolve({ kind: "IDLE" });
    await settle();
    await vi.advanceTimersByTimeAsync(99);
    expect(original).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(original).toHaveBeenCalledTimes(2);
    await loop.stop();
    const restarted = loop.start();
    expect(original).toHaveBeenCalledTimes(3);
    expect(replacement).not.toHaveBeenCalled();
    expect(loop.stop()).toBe(restarted);
    await restarted;
  });

  it("reads and captures the worker callable once before any asynchronous work", async () => {
    const values = fixture();
    const getter = vi.fn(() => values.processNextReceivedPayment);
    Object.defineProperty(values.options.worker, "processNextReceivedPayment", {
      get: getter,
    });
    const loop = createGiftPaymentWorkerLoop(values.options);
    expect(getter).toHaveBeenCalledTimes(1);
    loop.start();
    await settle();
    await vi.advanceTimersByTimeAsync(100);
    expect(getter).toHaveBeenCalledTimes(1);
    expect(values.processNextReceivedPayment).toHaveBeenCalledTimes(2);
    await loop.stop();
  });

  it("returns the same run for duplicate starts while a step or wait is owned", async () => {
    const values = fixture();
    const step = deferred<GiftPaymentWorkerResult>();
    values.processNextReceivedPayment.mockReturnValueOnce(step.promise);
    const loop = createGiftPaymentWorkerLoop(values.options);
    const running = loop.start();
    expect(loop.start()).toBe(running);
    expect(values.processNextReceivedPayment).toHaveBeenCalledTimes(1);
    step.resolve({ kind: "IDLE" });
    await settle();
    expect(loop.start()).toBe(running);
    expect(vi.getTimerCount()).toBe(1);
    expect(loop.stop()).toBe(running);
    await running;
  });

  it("establishes run ownership before a reentrant start and repeated stop in dispatch", async () => {
    const values = fixture();
    const step = deferred<GiftPaymentWorkerResult>();
    let loop!: GiftPaymentWorkerLoop;
    let reentrantStart: Promise<void> | undefined;
    let reentrantStop: Promise<void> | undefined;
    values.processNextReceivedPayment.mockImplementationOnce(() => {
      reentrantStart = loop.start();
      reentrantStop = loop.stop();
      expect(loop.stop()).toBe(reentrantStop);
      expect(loop.start()).toBe(reentrantStart);
      return step.promise;
    });
    loop = createGiftPaymentWorkerLoop(values.options);
    const running = loop.start();
    expect(reentrantStart).toBe(running);
    expect(reentrantStop).toBe(running);
    expect(values.processNextReceivedPayment).toHaveBeenCalledTimes(1);
    let drained = false;
    void running.then(() => {
      drained = true;
    });
    await settle();
    expect(drained).toBe(false);
    step.resolve({ kind: "POSTED" });
    await running;
    expect(drained).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    expect(values.processNextReceivedPayment).toHaveBeenCalledTimes(1);
  });

  it.each(["success", "rejection"] as const)(
    "stops admissions immediately but drains a genuine pending %s before restart",
    async (outcome) => {
      const values = fixture();
      const step = deferred<GiftPaymentWorkerResult>();
      const restartedStep = deferred<GiftPaymentWorkerResult>();
      values.processNextReceivedPayment
        .mockReturnValueOnce(step.promise)
        .mockReturnValueOnce(restartedStep.promise);
      const loop = createGiftPaymentWorkerLoop(values.options);
      const running = loop.start();
      const stopped = loop.stop();
      expect(stopped).toBe(running);
      expect(loop.stop()).toBe(stopped);
      expect(loop.start()).toBe(running);
      let drained = false;
      void stopped.then(() => {
        drained = true;
      });
      await vi.advanceTimersByTimeAsync(10_000);
      expect(drained).toBe(false);
      expect(values.processNextReceivedPayment).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
      if (outcome === "success") step.resolve({ kind: "POSTED" });
      else step.reject(new Error("original step rejected"));
      await stopped;
      expect(drained).toBe(true);
      expect(loop.stop()).toBe(stopped);
      expect(values.processNextReceivedPayment).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
      const restarted = loop.start();
      expect(restarted).not.toBe(running);
      expect(values.processNextReceivedPayment).toHaveBeenCalledTimes(2);
      expect(loop.stop()).toBe(restarted);
      restartedStep.resolve({ kind: "IDLE" });
      await restarted;
      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it("does not release the run in a reentrant settlement callback before loop drainage", async () => {
    const values = fixture();
    const step = deferred<GiftPaymentWorkerResult>();
    let loop!: GiftPaymentWorkerLoop;
    let reentrantStart: Promise<void> | undefined;
    let reentrantStop: Promise<void> | undefined;
    void step.promise.then(() => {
      reentrantStart = loop.start();
      reentrantStop = loop.stop();
    });
    values.processNextReceivedPayment.mockReturnValueOnce(step.promise);
    loop = createGiftPaymentWorkerLoop(values.options);
    const running = loop.start();
    const stopped = loop.stop();
    step.resolve({ kind: "POSTED" });
    await stopped;
    expect(reentrantStart).toBe(running);
    expect(reentrantStop).toBe(stopped);
    expect(values.processNextReceivedPayment).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps shutdown pending forever when the actual worker promise never settles", async () => {
    const values = fixture();
    values.processNextReceivedPayment.mockReturnValueOnce(
      new Promise<GiftPaymentWorkerResult>(() => {}),
    );
    const loop = createGiftPaymentWorkerLoop(values.options);
    const running = loop.start();
    const stopped = loop.stop();
    let drained = false;
    void stopped.then(() => {
      drained = true;
    });
    await vi.advanceTimersByTimeAsync(86_400_000);
    expect(drained).toBe(false);
    expect(loop.stop()).toBe(stopped);
    expect(loop.start()).toBe(running);
    expect(values.processNextReceivedPayment).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    { kind: "IDLE", delay: 100 },
    { kind: "CLAIM_FAILED", delay: 20 },
    { kind: "UNRESOLVED", delay: 20 },
  ] as const)(
    "waits the configured $delay ms after $kind",
    async ({ kind, delay }) => {
      const values = fixture();
      const next = deferred<GiftPaymentWorkerResult>();
      values.processNextReceivedPayment
        .mockResolvedValueOnce({ kind })
        .mockReturnValueOnce(next.promise);
      const loop = createGiftPaymentWorkerLoop(values.options);
      loop.start();
      await settle();
      expect(vi.getTimerCount()).toBe(1);
      await vi.advanceTimersByTimeAsync(delay - 1);
      expect(values.processNextReceivedPayment).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(values.processNextReceivedPayment).toHaveBeenCalledTimes(2);
      const stopped = loop.stop();
      next.resolve({ kind: "IDLE" });
      await stopped;
    },
  );

  it.each(progressKinds)(
    "yields a native timer after successful progress %s",
    async (kind) => {
      const values = fixture();
      const next = deferred<GiftPaymentWorkerResult>();
      const events: string[] = [];
      values.processNextReceivedPayment
        .mockResolvedValueOnce({ kind })
        .mockImplementationOnce(() => {
          events.push("next step");
          return next.promise;
        });
      const loop = createGiftPaymentWorkerLoop(values.options);
      loop.start();
      setTimeout(() => events.push("other timer"), 0);
      await settle();
      expect(values.processNextReceivedPayment).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(2);
      await vi.advanceTimersByTimeAsync(0);
      expect(values.processNextReceivedPayment).toHaveBeenCalledTimes(2);
      expect(events).toEqual(["other timer", "next step"]);
      const stopped = loop.stop();
      next.resolve({ kind: "IDLE" });
      await stopped;
    },
  );

  it("uses deterministic capped backoff across failed claims, unresolved results and rejected steps", async () => {
    const values = fixture();
    values.processNextReceivedPayment
      .mockResolvedValueOnce({ kind: "CLAIM_FAILED" })
      .mockResolvedValueOnce({ kind: "UNRESOLVED" })
      .mockRejectedValueOnce(new Error("unavailable"))
      .mockResolvedValueOnce({ kind: "CLAIM_FAILED" });
    const loop = createGiftPaymentWorkerLoop(values.options);
    loop.start();
    await settle();
    for (const [index, delay] of [20, 40, 50, 50].entries()) {
      await vi.advanceTimersByTimeAsync(delay - 1);
      expect(values.processNextReceivedPayment).toHaveBeenCalledTimes(
        index + 1,
      );
      await vi.advanceTimersByTimeAsync(1);
      expect(values.processNextReceivedPayment).toHaveBeenCalledTimes(
        index + 2,
      );
    }
    await loop.stop();
  });

  it.each(["IDLE", ...progressKinds] as const)(
    "resets retry backoff after %s",
    async (kind) => {
      const values = fixture();
      values.processNextReceivedPayment
        .mockResolvedValueOnce({ kind: "CLAIM_FAILED" })
        .mockResolvedValueOnce({ kind })
        .mockResolvedValueOnce({ kind: "CLAIM_FAILED" });
      const loop = createGiftPaymentWorkerLoop(values.options);
      loop.start();
      await settle();
      await vi.advanceTimersByTimeAsync(20);
      expect(values.processNextReceivedPayment).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(kind === "IDLE" ? 100 : 1);
      expect(values.processNextReceivedPayment).toHaveBeenCalledTimes(3);
      await vi.advanceTimersByTimeAsync(19);
      expect(values.processNextReceivedPayment).toHaveBeenCalledTimes(3);
      await vi.advanceTimersByTimeAsync(1);
      expect(values.processNextReceivedPayment).toHaveBeenCalledTimes(4);
      await loop.stop();
    },
  );

  it("backs off a synchronous worker throw without losing ownership or rejecting shutdown", async () => {
    const values = fixture();
    values.processNextReceivedPayment.mockImplementationOnce(() => {
      throw new Error("worker unavailable");
    });
    const loop = createGiftPaymentWorkerLoop(values.options);
    loop.start();
    expect(values.processNextReceivedPayment).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(19);
    expect(values.processNextReceivedPayment).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(values.processNextReceivedPayment).toHaveBeenCalledTimes(2);
    await loop.stop();
  });

  it.each([
    "IDLE",
    "RETRY",
    "UNRESOLVED",
    "CLAIM_FAILED",
    ...progressKinds,
  ] as const)(
    "interrupts only its actually owned %s timer and memoizes shutdown",
    async (kind) => {
      const values = fixture();
      values.processNextReceivedPayment.mockResolvedValueOnce({ kind });
      const loop = createGiftPaymentWorkerLoop(values.options);
      const running = loop.start();
      await settle();
      const unrelated = vi.fn();
      setTimeout(unrelated, 5_000);
      const clearTimeout = vi.spyOn(globalThis, "clearTimeout");
      const stopped = loop.stop();
      expect(stopped).toBe(running);
      expect(loop.stop()).toBe(stopped);
      expect(loop.start()).toBe(running);
      expect(clearTimeout).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(1);
      await stopped;
      expect(loop.stop()).toBe(stopped);
      await vi.advanceTimersByTimeAsync(5_000);
      expect(unrelated).toHaveBeenCalledTimes(1);
      expect(values.processNextReceivedPayment).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it("does not cancel an expired wait or unrelated timer while the next genuine step is pending", async () => {
    const values = fixture();
    const next = deferred<GiftPaymentWorkerResult>();
    values.processNextReceivedPayment
      .mockReturnValueOnce(Promise.resolve({ kind: "IDLE" }))
      .mockReturnValueOnce(next.promise);
    const loop = createGiftPaymentWorkerLoop(values.options);
    loop.start();
    await settle();
    await vi.advanceTimersByTimeAsync(100);
    expect(values.processNextReceivedPayment).toHaveBeenCalledTimes(2);
    const unrelated = vi.fn();
    setTimeout(unrelated, 100);
    const clearTimeout = vi.spyOn(globalThis, "clearTimeout");
    const stopped = loop.stop();
    expect(loop.stop()).toBe(stopped);
    expect(clearTimeout).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(1);
    let drained = false;
    void stopped.then(() => {
      drained = true;
    });
    await vi.advanceTimersByTimeAsync(100);
    expect(unrelated).toHaveBeenCalledTimes(1);
    expect(drained).toBe(false);
    next.resolve({ kind: "POSTED" });
    await stopped;
    expect(drained).toBe(true);
    expect(values.processNextReceivedPayment).toHaveBeenCalledTimes(2);
  });
});

describe("payment worker loop with overdue deferred work", () => {
  const retryDelayMs = 5_000;
  const maxRetryDelayMs = 30 * 60_000;
  const idleDelayMs = 30 * 60_000;
  const drainWindowMs = 200;

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  function productionCadence(
    step: GiftPaymentWorker["processNextReceivedPayment"],
    nextDueAt: GiftPaymentWorkerLoopOptions["nextDueAt"],
  ) {
    const processNextReceivedPayment = vi.fn(step);
    const loop = createGiftPaymentWorkerLoop({
      worker: { processNextReceivedPayment },
      nextDueAt,
      idleDelayMs,
      retryDelayMs,
      maxRetryDelayMs,
    });
    return { loop, processNextReceivedPayment };
  }

  async function expectBackoff(
    calls: ReturnType<typeof vi.fn>,
    delays: readonly number[],
  ) {
    for (const delay of delays) {
      const before = calls.mock.calls.length;
      await vi.advanceTimersByTimeAsync(delay - 1);
      expect(calls).toHaveBeenCalledTimes(before);
      await vi.advanceTimersByTimeAsync(1);
      expect(calls).toHaveBeenCalledTimes(before + 1);
    }
  }

  it("drains overdue deferred items back-to-back and reaches a later webhook", async () => {
    const overdue = 26;
    const kinds: string[] = [];
    let index = 0;
    const { loop, processNextReceivedPayment } = productionCadence(
      async () => {
        const kind =
          index < overdue ? "RETRY" : index === overdue ? "POSTED" : "IDLE";
        index++;
        kinds.push(kind);
        return { kind };
      },
      async () => (index <= overdue ? Date.now() - 60_000 : null),
    );
    loop.start();
    // Far less than the first 5 s backoff step; zero-delay timers may be
    // clamped to a few milliseconds when nested.
    await vi.advanceTimersByTimeAsync(drainWindowMs);
    expect(kinds).toEqual([
      ...Array.from({ length: overdue }, () => "RETRY"),
      "POSTED",
      "IDLE",
    ]);
    await vi.advanceTimersByTimeAsync(idleDelayMs);
    expect(processNextReceivedPayment).toHaveBeenCalledTimes(overdue + 3);
    await loop.stop();
  });

  it("treats a dead-lettered item with more due work as progress", async () => {
    const results: GiftPaymentWorkerResult["kind"][] = [
      "DEAD_LETTER",
      "RETRY",
      "DEAD_LETTER",
      "POSTED",
    ];
    const { loop, processNextReceivedPayment } = productionCadence(
      async () => ({ kind: results.shift() ?? "IDLE" }),
      async () => (results.length ? Date.now() - 1 : null),
    );
    loop.start();
    await vi.advanceTimersByTimeAsync(drainWindowMs);
    expect(processNextReceivedPayment).toHaveBeenCalledTimes(5);
    await loop.stop();
  });

  it("resets the backoff once a deferred item shows the claim works again", async () => {
    const results: GiftPaymentWorkerResult["kind"][] = [
      "CLAIM_FAILED",
      "CLAIM_FAILED",
      "RETRY",
      "CLAIM_FAILED",
    ];
    const { loop, processNextReceivedPayment } = productionCadence(
      async () => ({ kind: results.shift() ?? "IDLE" }),
      async () => Date.now() - 1,
    );
    loop.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(processNextReceivedPayment).toHaveBeenCalledTimes(1);
    await expectBackoff(processNextReceivedPayment, [5_000, 10_000]);
    await vi.advanceTimersByTimeAsync(drainWindowMs);
    expect(processNextReceivedPayment).toHaveBeenCalledTimes(4);
    await vi.advanceTimersByTimeAsync(5_000 - 2 * drainWindowMs);
    expect(processNextReceivedPayment).toHaveBeenCalledTimes(4);
    await vi.advanceTimersByTimeAsync(2 * drainWindowMs);
    expect(processNextReceivedPayment).toHaveBeenCalledTimes(5);
    await loop.stop();
  });

  it.each([
    ["a failed claim", "CLAIM_FAILED"],
    ["a failed defer", "UNRESOLVED"],
  ] as const)("backs off %s even while work is due", async (_label, kind) => {
    const { loop, processNextReceivedPayment } = productionCadence(
      async () => ({ kind }),
      async () => Date.now() - 1,
    );
    loop.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(processNextReceivedPayment).toHaveBeenCalledTimes(1);
    await expectBackoff(
      processNextReceivedPayment,
      [5_000, 10_000, 20_000, 40_000],
    );
    await loop.stop();
  });

  it("backs off a failed defer even when the next deadline is far away", async () => {
    const { loop, processNextReceivedPayment } = productionCadence(
      async () => ({ kind: "UNRESOLVED" }),
      async () => Date.now() + 10 * 60_000,
    );
    loop.start();
    await vi.advanceTimersByTimeAsync(0);
    await expectBackoff(processNextReceivedPayment, [5_000, 10_000]);
    await loop.stop();
  });

  it("backs off a thrown step and a failed deadline read", async () => {
    const thrown = productionCadence(
      async () => {
        throw new Error("database unavailable");
      },
      async () => Date.now() - 1,
    );
    thrown.loop.start();
    await vi.advanceTimersByTimeAsync(0);
    await expectBackoff(
      thrown.processNextReceivedPayment,
      [5_000, 10_000, 20_000],
    );
    await thrown.loop.stop();

    const unreadable = productionCadence(
      async () => ({ kind: "RETRY" }),
      async () => {
        throw new Error("database unavailable");
      },
    );
    unreadable.loop.start();
    await vi.advanceTimersByTimeAsync(0);
    await expectBackoff(
      unreadable.processNextReceivedPayment,
      [5_000, 10_000, 20_000],
    );
    await unreadable.loop.stop();
  });

  it("caps the failure backoff at the configured maximum", async () => {
    const { loop, processNextReceivedPayment } = productionCadence(
      async () => ({ kind: "CLAIM_FAILED" }),
      async () => null,
    );
    loop.start();
    await vi.advanceTimersByTimeAsync(0);
    await expectBackoff(
      processNextReceivedPayment,
      [
        5_000, 10_000, 20_000, 40_000, 80_000, 160_000, 320_000, 640_000,
        1_280_000, 1_800_000, 1_800_000,
      ],
    );
    await loop.stop();
  });

  it("waits the idle delay when nothing is scheduled", async () => {
    const { loop, processNextReceivedPayment } = productionCadence(
      async () => ({ kind: "IDLE" }),
      async () => null,
    );
    loop.start();
    await vi.advanceTimersByTimeAsync(0);
    await expectBackoff(processNextReceivedPayment, [idleDelayMs, idleDelayMs]);
    await loop.stop();
  });

  it("does not spin when the schedule is due but nothing can be claimed", async () => {
    // E.g. a row leased by another instance is due yet skipped by the claim.
    const { loop, processNextReceivedPayment } = productionCadence(
      async () => ({ kind: "IDLE" }),
      async () => Date.now() - 1,
    );
    loop.start();
    await vi.advanceTimersByTimeAsync(0);
    await expectBackoff(processNextReceivedPayment, [5_000, 10_000]);
    await loop.stop();
  });

  it("wakes immediately during a failure backoff and resets it after progress", async () => {
    const results: GiftPaymentWorkerResult["kind"][] = [
      "CLAIM_FAILED",
      "CLAIM_FAILED",
      "POSTED",
      "CLAIM_FAILED",
    ];
    const { loop, processNextReceivedPayment } = productionCadence(
      async () => ({ kind: results.shift() ?? "IDLE" }),
      async () => null,
    );
    loop.start();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(processNextReceivedPayment).toHaveBeenCalledTimes(2);
    loop.wake();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(0);
    expect(processNextReceivedPayment).toHaveBeenCalledTimes(4);
    await expectBackoff(processNextReceivedPayment, [5_000]);
    await loop.stop();
  });
});

describe("combined payment worker step", () => {
  const fulfilled = (
    kind: GiftPaymentWorkerResult["kind"],
  ): PromiseSettledResult<GiftPaymentWorkerResult> => ({
    status: "fulfilled",
    value: { kind },
  });
  const rejected: PromiseSettledResult<GiftPaymentWorkerResult> = {
    status: "rejected",
    reason: new Error("database unavailable"),
  };

  it.each([
    {
      name: "deferred webhook, idle sweep",
      results: [fulfilled("RETRY"), fulfilled("IDLE")],
      kind: "RETRY",
    },
    {
      name: "deferred webhook, failed sweep",
      results: [fulfilled("RETRY"), rejected],
      kind: "RETRY",
    },
    {
      name: "posted webhook, failed sweep",
      results: [fulfilled("POSTED"), rejected],
      kind: "POSTED",
    },
    {
      name: "failed defer, observed sweep",
      results: [fulfilled("UNRESOLVED"), fulfilled("OBSERVED")],
      kind: "OBSERVED",
    },
    {
      name: "idle webhook, failed sweep",
      results: [fulfilled("IDLE"), rejected],
      kind: "CLAIM_FAILED",
    },
    {
      name: "failed claim, idle sweep",
      results: [fulfilled("CLAIM_FAILED"), fulfilled("IDLE")],
      kind: "CLAIM_FAILED",
    },
    {
      name: "failed defer, idle sweep",
      results: [fulfilled("UNRESOLVED"), fulfilled("IDLE")],
      kind: "UNRESOLVED",
    },
    {
      name: "deferred webhook, failed claim",
      results: [fulfilled("RETRY"), fulfilled("CLAIM_FAILED")],
      kind: "RETRY",
    },
    {
      name: "deferred webhook, observed sweep",
      results: [fulfilled("RETRY"), fulfilled("OBSERVED")],
      kind: "OBSERVED",
    },
    {
      name: "failed claim, deferred sweep",
      results: [fulfilled("CLAIM_FAILED"), fulfilled("RETRY")],
      kind: "RETRY",
    },
    {
      name: "both idle",
      results: [fulfilled("IDLE"), fulfilled("IDLE")],
      kind: "IDLE",
    },
    {
      name: "both failed",
      results: [rejected, rejected],
      kind: "CLAIM_FAILED",
    },
  ] as const)("reports $kind for $name", ({ results, kind }) => {
    expect(combineGiftPaymentWorkerResults(results)).toEqual({ kind });
  });
});

describe("auxiliary check queues", () => {
  const fulfilled = <T>(value: T) =>
    ({ status: "fulfilled", value }) as const satisfies PromiseSettledResult<T>;
  const rejected = {
    status: "rejected",
    reason: new Error("relation does not exist"),
  } as const satisfies PromiseSettledResult<never>;

  it("ignores failures of the auxiliary queues when combining results", () => {
    expect(
      combineGiftPaymentWorkerResults(
        [fulfilled({ kind: "IDLE" }), fulfilled({ kind: "IDLE" })],
        [rejected, fulfilled({ kind: "CLAIM_FAILED" })],
      ),
    ).toEqual({ kind: "IDLE" });
    expect(
      combineGiftPaymentWorkerResults(
        [fulfilled({ kind: "IDLE" }), fulfilled({ kind: "IDLE" })],
        [fulfilled({ kind: "OBSERVED" }), rejected],
      ),
    ).toEqual({ kind: "OBSERVED" });
    // Inbox and reconciliation keep their semantics.
    expect(
      combineGiftPaymentWorkerResults(
        [rejected, fulfilled({ kind: "IDLE" })],
        [fulfilled({ kind: "IDLE" })],
      ),
    ).toEqual({ kind: "CLAIM_FAILED" });
  });

  it("drops a failed auxiliary deadline but propagates a failed primary one", () => {
    const onAuxiliaryFailure = vi.fn();
    expect(
      combineGiftPaymentDeadlines(
        [fulfilled(500), fulfilled(null)],
        [rejected, fulfilled(300)],
        onAuxiliaryFailure,
      ),
    ).toBe(300);
    expect(onAuxiliaryFailure).toHaveBeenCalledOnce();
    expect(
      combineGiftPaymentDeadlines([fulfilled(null)], [rejected], () => {}),
    ).toBeNull();
    expect(() =>
      combineGiftPaymentDeadlines([rejected], [fulfilled(1)], () => {}),
    ).toThrow("relation does not exist");
  });

  it("logs a failed or rejected auxiliary claim without personal data", async () => {
    const observe = vi.fn();
    const isolated = isolateAuxiliaryQueue(
      {
        processNext: vi
          .fn<() => Promise<{ kind: "CLAIM_FAILED" | "IDLE" }>>()
          .mockResolvedValueOnce({ kind: "CLAIM_FAILED" })
          .mockRejectedValueOnce(new Error("relation does not exist"))
          .mockResolvedValue({ kind: "IDLE" }),
        nextDueAt: async () => null,
      },
      { queue: "card_settlement", observe },
    );
    await isolated.processNext();
    await isolated.processNext();
    await isolated.processNext();
    expect(observe.mock.calls).toEqual([
      [
        {
          level: "warn",
          event: "check_queue_claim_failed",
          operation: "card_settlement",
          errorCode: "CLAIM_FAILED",
        },
      ],
      [
        {
          level: "warn",
          event: "check_queue_claim_failed",
          operation: "card_settlement",
          errorCode: "CLAIM_FAILED",
        },
      ],
    ]);
  });

  it("defers the deadline of an auxiliary queue whose last claim failed", async () => {
    const now = Date.now();
    const queue = {
      processNext: vi
        .fn<() => Promise<{ kind: "IDLE" | "CLAIM_FAILED" }>>()
        .mockResolvedValueOnce({ kind: "CLAIM_FAILED" })
        .mockResolvedValue({ kind: "IDLE" }),
      nextDueAt: vi.fn(async () => now - 1_000),
    };
    const isolated = isolateAuxiliaryQueue(queue);
    expect(await isolated.processNext()).toEqual({ kind: "CLAIM_FAILED" });
    expect(await isolated.nextDueAt()).toBeGreaterThanOrEqual(
      now + AUXILIARY_QUEUE_RETRY_MS,
    );
    await isolated.processNext();
    expect(await isolated.nextDueAt()).toBe(now - 1_000);
  });

  describe("in the loop", () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it("honors the inbox deadline without backing off when only a new queue fails", async () => {
      const inboxDueAt = Date.now() + 70;
      const inbox = vi.fn(async () => ({ kind: "IDLE" as const }));
      const failing = isolateAuxiliaryQueue({
        processNext: async () => {
          throw new Error("relation does not exist");
        },
        nextDueAt: async () => {
          throw new Error("relation does not exist");
        },
      });
      const loop = createGiftPaymentWorkerLoop({
        worker: {
          async processNextReceivedPayment() {
            return combineGiftPaymentWorkerResults(
              await Promise.allSettled([inbox()]),
              await Promise.allSettled([failing.processNext()]),
            );
          },
        },
        async nextDueAt() {
          return combineGiftPaymentDeadlines(
            await Promise.allSettled([Promise.resolve(inboxDueAt)]),
            await Promise.allSettled([failing.nextDueAt()]),
            () => {},
          );
        },
        idleDelayMs: 1_000,
        retryDelayMs: 20,
        maxRetryDelayMs: 500,
      });
      loop.start();
      await vi.advanceTimersByTimeAsync(0);
      expect(inbox).toHaveBeenCalledTimes(1);
      // A backoff would run the next cycle after 20 ms.
      await vi.advanceTimersByTimeAsync(60);
      expect(inbox).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(10);
      expect(inbox).toHaveBeenCalledTimes(2);
      await loop.stop();
    });
  });
});
