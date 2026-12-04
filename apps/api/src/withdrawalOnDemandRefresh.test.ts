import { describe, expect, it, vi } from "vitest";
import { createWithdrawalOnDemandRefresh } from "./withdrawalOnDemandRefresh";

function setup(
  overrides: Partial<
    Parameters<typeof createWithdrawalOnDemandRefresh>[0]
  > = {},
) {
  const listInFlight = vi.fn(async (_siteId: string) => [
    { operationId: "operation-one", requestId: "request-one" },
    { operationId: "operation-two", requestId: "request-two" },
  ]);
  const consume = vi.fn(async (_operationId: string) => true);
  const reconcile = vi.fn(async (_siteId: string, _requestId: string) => {});
  const { refresh } = createWithdrawalOnDemandRefresh({
    listInFlight,
    consume,
    reconcile,
    timeoutMs: 3_000,
    ...overrides,
  });
  return { refresh, listInFlight, consume, reconcile };
}

describe("on-demand withdrawal refresh", () => {
  it("asks Pagar.me now for each in-flight withdrawal of the site", async () => {
    const s = setup();
    await expect(s.refresh("site-one")).resolves.toEqual({
      checked: 2,
      limited: 0,
    });
    expect(s.listInFlight).toHaveBeenCalledExactlyOnceWith("site-one");
    expect(s.consume.mock.calls).toEqual([
      ["operation-one"],
      ["operation-two"],
    ]);
    expect(s.reconcile.mock.calls).toEqual([
      ["site-one", "request-one"],
      ["site-one", "request-two"],
    ]);
  });

  it("answers from the database, without error, inside the per-withdrawal window", async () => {
    const s = setup();
    s.consume.mockImplementation(
      async (operationId) => operationId === "operation-two",
    );
    await expect(s.refresh("site-one")).resolves.toEqual({
      checked: 1,
      limited: 1,
    });
    expect(s.reconcile).toHaveBeenCalledExactlyOnceWith(
      "site-one",
      "request-two",
    );
  });

  it("never fails the history: an unreadable limit counts as limited, a provider error is ignored", async () => {
    const s = setup();
    s.consume.mockRejectedValueOnce(new Error("rate store down"));
    s.reconcile.mockRejectedValue(new Error("provider down"));
    await expect(s.refresh("site-one")).resolves.toEqual({
      checked: 1,
      limited: 1,
    });
    s.listInFlight.mockRejectedValueOnce(new Error("database down"));
    await expect(s.refresh("site-one")).resolves.toEqual({
      checked: 0,
      limited: 0,
    });
  });

  it("stops waiting for a slow provider after the timeout", async () => {
    vi.useFakeTimers();
    try {
      const s = setup();
      s.reconcile.mockImplementation(() => new Promise<void>(() => {}));
      const pending = s.refresh("site-one");
      await vi.advanceTimersByTimeAsync(3_000);
      await expect(pending).resolves.toEqual({ checked: 2, limited: 0 });
    } finally {
      vi.useRealTimers();
    }
  });
});
