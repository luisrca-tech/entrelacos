import { financialOverviewSchema } from "@entrelacos/contracts";
import { describe, expect, it, vi } from "vitest";
import {
  type FinancialOverviewInput,
  FinancialOverviewServiceError,
  loadFinancialOverview,
  type StoredFinancialTotalsSnapshot,
} from "./financialOverview";
import type { ProviderBalanceObservation } from "./pagarmeWithdrawalClient";

const now = new Date("2026-10-12T12:00:00.000Z");
const binding = {
  provider: "PAGARME" as const,
  siteId: "site-1",
  accountBindingId: "account-1",
  accountReference: "remote-account-1",
  environment: "sandbox" as const,
};
const totals = {
  nominalReceivedCents: 10_000,
  netReceivedCents: 10_000,
  processingCents: 355,
  commissionCents: 200,
  awaitingReleaseCents: 1_700,
  pendingCommitmentsCents: 1_200,
  withdrawnCents: 2_000,
  refundedCents: 500,
};

function observation(
  overrides: Partial<ProviderBalanceObservation> = {},
): ProviderBalanceObservation {
  return {
    source: "provider",
    ...binding,
    currency: "BRL",
    observedAt: new Date(now),
    balanceCents: 7_300,
    ...overrides,
  };
}

function fixture() {
  const snapshot: StoredFinancialTotalsSnapshot = {
    binding: { ...binding },
    currency: "BRL",
    totals: { ...totals },
    observedAt: new Date("2026-10-12T11:59:00.000Z"),
    lastBalanceObservation: null,
    unresolvedFinancialEventCount: 0,
  };
  const loadStoredTotals = vi.fn().mockResolvedValue(snapshot);
  const getBalance = vi.fn().mockResolvedValue(observation());
  const checkBalanceConsistency = vi
    .fn()
    .mockImplementation(async (account, observedAt) => ({
      binding: { ...account },
      balanceObservedAt: new Date(observedAt),
      checkedAt: new Date(now),
      unresolvedFinancialEventCount: 0,
      balanceEffectsAfterObservationCount: 0,
    }));
  const input: FinancialOverviewInput = {
    mode: "sandbox",
    binding: { ...binding },
    repository: { loadStoredTotals, checkBalanceConsistency },
    providerBalance: { getBalance },
    now: () => new Date(now),
    freshnessMs: 60_000,
  };
  return {
    input,
    snapshot,
    loadStoredTotals,
    getBalance,
    checkBalanceConsistency,
  };
}

async function unavailable(action: Promise<unknown>) {
  const error = await action.catch((error: unknown) => error);
  expect(error).toBeInstanceOf(FinancialOverviewServiceError);
  expect(error).toMatchObject({
    status: 503,
    code: "FINANCIAL_OVERVIEW_UNAVAILABLE",
    message: "Financial overview is unavailable",
  });
  expect(error).not.toHaveProperty("cause");
  return error;
}

describe("stored financial overview projection", () => {
  it.each(["account.one", "account:one"])(
    "reads canonical local financial account ID %s without relaxing the site ID",
    async (accountBindingId) => {
      const { input, snapshot, getBalance } = fixture();
      input.binding.accountBindingId = accountBindingId;
      snapshot.binding.accountBindingId = accountBindingId;
      getBalance.mockResolvedValueOnce(observation({ accountBindingId }));
      expect(await loadFinancialOverview(input)).toMatchObject({
        ...totals,
        availableCents: 7300,
        availability: "CURRENT",
      });
    },
  );
  it("does not publish a stale balance as CURRENT when an actual debit completes during the GET", async () => {
    const { input, snapshot, getBalance, checkBalanceConsistency } = fixture();
    getBalance.mockImplementationOnce(async () => {
      expect(snapshot.unresolvedFinancialEventCount).toBe(0);
      checkBalanceConsistency.mockResolvedValueOnce({
        binding: { ...binding },
        balanceObservedAt: new Date(now),
        checkedAt: new Date(now),
        unresolvedFinancialEventCount: 0,
        balanceEffectsAfterObservationCount: 1,
      });
      return observation();
    });
    expect(await loadFinancialOverview(input)).toMatchObject({
      ...totals,
      availableCents: null,
      availability: "UNKNOWN",
    });
    expect(checkBalanceConsistency).toHaveBeenCalledExactlyOnceWith(
      binding,
      now,
    );
  });

  it("requires an explicit post-fetch consistency port before claiming CURRENT", async () => {
    const { input } = fixture();
    delete input.repository.checkBalanceConsistency;
    expect(await loadFinancialOverview(input)).toMatchObject({
      ...totals,
      availableCents: null,
      availability: "UNKNOWN",
    });
  });

  it.each([
    null,
    { unresolvedFinancialEventCount: 1 },
    { balanceEffectsAfterObservationCount: undefined },
    { balanceEffectsAfterObservationCount: -1 },
    { balanceEffectsAfterObservationCount: 0.5 },
    { binding: { ...binding, accountReference: "other_remote" } },
    { balanceObservedAt: new Date(now.getTime() - 1) },
    { checkedAt: new Date(now.getTime() - 1) },
    { checkedAt: new Date(now.getTime() + 1) },
  ])(
    "suppresses availability on missing, inconsistent or later scoped proof: %j",
    async (changes) => {
      const { input, checkBalanceConsistency } = fixture();
      checkBalanceConsistency.mockResolvedValueOnce(
        changes === null
          ? null
          : {
              binding: { ...binding },
              balanceObservedAt: new Date(now),
              checkedAt: new Date(now),
              unresolvedFinancialEventCount: 0,
              balanceEffectsAfterObservationCount: 0,
              ...changes,
            },
      );
      expect(await loadFinancialOverview(input)).toMatchObject({
        ...totals,
        availableCents: null,
        availability: "UNKNOWN",
      });
    },
  );

  it("keeps actual historical totals readable when post-fetch revalidation is unavailable", async () => {
    const { input, checkBalanceConsistency } = fixture();
    checkBalanceConsistency.mockRejectedValueOnce(
      new Error("private SQL/provider credential"),
    );
    const result = await loadFinancialOverview(input);
    expect(result).toMatchObject({
      ...totals,
      availableCents: null,
      availability: "UNKNOWN",
    });
    expect(JSON.stringify(result)).not.toContain("credential");
  });

  it("rechecks balance freshness after the asynchronous consistency read", async () => {
    const { input, checkBalanceConsistency } = fixture();
    let current = now.getTime();
    input.now = () => new Date(current);
    checkBalanceConsistency.mockImplementationOnce(async () => {
      current += 60_001;
      return {
        binding: { ...binding },
        balanceObservedAt: new Date(now),
        checkedAt: new Date(current),
        unresolvedFinancialEventCount: 0,
        balanceEffectsAfterObservationCount: 0,
      };
    });
    expect(await loadFinancialOverview(input)).toMatchObject({
      ...totals,
      availableCents: null,
      availability: "STALE",
    });
  });

  it("does not relax Date-only consistency evidence into arbitrary timestamp text", async () => {
    const { input, checkBalanceConsistency } = fixture();
    checkBalanceConsistency.mockResolvedValueOnce({
      binding: { ...binding },
      balanceObservedAt: now.toISOString(),
      checkedAt: new Date(now),
      unresolvedFinancialEventCount: 0,
      balanceEffectsAfterObservationCount: 0,
    });
    expect(await loadFinancialOverview(input)).toMatchObject({
      availableCents: null,
      availability: "UNKNOWN",
    });
  });

  it("rejects a consistency snapshot taken before the provider GET completed", async () => {
    const { input, getBalance, checkBalanceConsistency } = fixture();
    let current = now.getTime();
    input.now = () => new Date(current);
    getBalance.mockImplementationOnce(async () => {
      current += 1000;
      return observation();
    });
    checkBalanceConsistency.mockResolvedValueOnce({
      binding: { ...binding },
      balanceObservedAt: new Date(now),
      checkedAt: new Date(now),
      unresolvedFinancialEventCount: 0,
      balanceEffectsAfterObservationCount: 0,
    });
    expect(await loadFinancialOverview(input)).toMatchObject({
      ...totals,
      availableCents: null,
      availability: "UNKNOWN",
    });
  });

  it("suppresses current available funds while unresolved financial events preserve the actual historical totals", async () => {
    const { input, snapshot, getBalance } = fixture();
    snapshot.unresolvedFinancialEventCount = 2;
    getBalance.mockImplementationOnce(async () => {
      snapshot.unresolvedFinancialEventCount = 0;
      return observation();
    });
    const result = await loadFinancialOverview(input);
    expect(result).toEqual({
      siteId: "site-1",
      currency: "BRL",
      ...totals,
      availableCents: null,
      synchronizedAt: now.toISOString(),
      availability: "UNKNOWN",
      mode: "sandbox",
    });
    expect(result).not.toHaveProperty("unresolvedFinancialEventCount");
  });

  it.each([
    undefined,
    null,
    -1,
    0.5,
    Number.NaN,
    Number.MAX_SAFE_INTEGER + 1,
    "0",
  ])(
    "rejects missing or invalid unresolved financial event count without provider access: %j",
    async (count) => {
      const { input, snapshot, loadStoredTotals, getBalance } = fixture();
      loadStoredTotals.mockResolvedValueOnce({
        ...snapshot,
        unresolvedFinancialEventCount: count,
      });
      await unavailable(loadFinancialOverview(input));
      expect(getBalance).not.toHaveBeenCalled();
    },
  );

  it("requires unresolved financial event count to be explicitly present instead of assuming zero", async () => {
    const { input, snapshot, loadStoredTotals, getBalance } = fixture();
    const { unresolvedFinancialEventCount: _count, ...missing } = snapshot;
    loadStoredTotals.mockResolvedValueOnce(missing);
    await unavailable(loadFinancialOverview(input));
    expect(getBalance).not.toHaveBeenCalled();
  });

  it("keeps unresolved financial history readable while disabled without provider initialization", async () => {
    const { input, snapshot, getBalance } = fixture();
    input.mode = "disabled";
    snapshot.unresolvedFinancialEventCount = 1;
    snapshot.lastBalanceObservation = observation({
      observedAt: new Date("2026-10-12T11:00:00.000Z"),
    });
    expect(await loadFinancialOverview(input)).toMatchObject({
      ...totals,
      mode: "disabled",
      availableCents: null,
      availability: "UNKNOWN",
      synchronizedAt: "2026-10-12T11:00:00.000Z",
    });
    expect(getBalance).not.toHaveBeenCalled();
  });

  it("returns complete stored totals and independently observed current provider balance", async () => {
    const { input, loadStoredTotals, getBalance } = fixture();
    const result = await loadFinancialOverview(input);
    expect(result).toEqual({
      siteId: "site-1",
      currency: "BRL",
      ...totals,
      availableCents: 7_300,
      synchronizedAt: now.toISOString(),
      availability: "CURRENT",
      mode: "sandbox",
    });
    expect(financialOverviewSchema.safeParse(result).success).toBe(true);
    expect(loadStoredTotals).toHaveBeenCalledExactlyOnceWith(binding);
    expect(getBalance).toHaveBeenCalledExactlyOnceWith(binding);
  });

  it("publishes the fee kept on a failed withdrawal as part of what was debited", async () => {
    const { input, snapshot } = fixture();
    snapshot.totals = { ...totals, keptWithdrawalFeeCents: 367 };
    const result = await loadFinancialOverview(input);
    expect(result).toMatchObject({
      withdrawnCents: 2_000,
      keptWithdrawalFeeCents: 367,
    });
    expect(financialOverviewSchema.safeParse(result).success).toBe(true);
  });

  it("refuses a kept withdrawal fee above what was debited", async () => {
    const { input, snapshot } = fixture();
    snapshot.totals = { ...totals, keptWithdrawalFeeCents: 2_001 };
    await expect(loadFinancialOverview(input)).rejects.toThrow();
  });

  it("keeps explicitly stored zero totals and actual zero provider balance known", async () => {
    const { input, snapshot, getBalance } = fixture();
    snapshot.totals = {
      nominalReceivedCents: 0,
      netReceivedCents: 0,
      processingCents: 0,
      commissionCents: 0,
      awaitingReleaseCents: 0,
      pendingCommitmentsCents: 0,
      withdrawnCents: 0,
      refundedCents: 0,
    };
    getBalance.mockResolvedValueOnce(observation({ balanceCents: 0 }));
    expect(await loadFinancialOverview(input)).toMatchObject({
      ...snapshot.totals,
      availableCents: 0,
      availability: "CURRENT",
    });
  });

  it("allows stored historical reads after deactivation without a READY or withdrawal grant", async () => {
    const { input, snapshot, getBalance } = fixture();
    input.mode = "disabled";
    snapshot.lastBalanceObservation = observation({
      observedAt: new Date("2026-10-12T11:00:00.000Z"),
    });
    const result = await loadFinancialOverview(input);
    expect(result).toEqual({
      siteId: "site-1",
      currency: "BRL",
      ...totals,
      availableCents: null,
      synchronizedAt: "2026-10-12T11:00:00.000Z",
      availability: "UNKNOWN",
      mode: "disabled",
    });
    expect(getBalance).not.toHaveBeenCalled();
  });

  it("does not query the provider or fabricate synchronization in disabled mode without earlier evidence", async () => {
    const { input, getBalance } = fixture();
    input.mode = "disabled";
    expect(await loadFinancialOverview(input)).toMatchObject({
      availableCents: null,
      synchronizedAt: null,
      availability: "UNKNOWN",
    });
    expect(getBalance).not.toHaveBeenCalled();
  });

  it("does not initialize an unused provider reader for a disabled historical read", async () => {
    const { input } = fixture();
    input.mode = "disabled";
    const touched = vi.fn(() => {
      throw new Error("provider credential must not be loaded");
    });
    input.providerBalance = Object.defineProperty({}, "getBalance", {
      get: touched,
    }) as NonNullable<FinancialOverviewInput["providerBalance"]>;
    expect(await loadFinancialOverview(input)).toMatchObject({
      mode: "disabled",
      availability: "UNKNOWN",
      availableCents: null,
    });
    expect(touched).not.toHaveBeenCalled();
  });

  it.each(["missing", "error", "no port"])(
    "keeps balance unknown when %s has no previous trusted observation",
    async (scenario) => {
      const { input, getBalance } = fixture();
      if (scenario === "missing") getBalance.mockResolvedValueOnce(null);
      if (scenario === "error")
        getBalance.mockRejectedValueOnce(
          new Error("access_token=secret; payer=private"),
        );
      if (scenario === "no port") input.providerBalance = undefined;
      const result = await loadFinancialOverview(input);
      expect(result).toEqual({
        siteId: "site-1",
        currency: "BRL",
        ...totals,
        availableCents: null,
        synchronizedAt: null,
        availability: "UNKNOWN",
        mode: "sandbox",
      });
      expect(JSON.stringify(result)).not.toMatch(
        /access_token|secret|payer|private/,
      );
    },
  );

  it.each(["missing", "error"])(
    "keeps the actual last synchronization but no cached available funds after provider %s",
    async (scenario) => {
      const { input, snapshot, getBalance } = fixture();
      snapshot.lastBalanceObservation = observation({
        observedAt: new Date("2026-10-12T11:59:55.000Z"),
        balanceCents: 1,
      });
      if (scenario === "missing") getBalance.mockResolvedValueOnce(null);
      else getBalance.mockRejectedValueOnce(new Error("private"));
      expect(await loadFinancialOverview(input)).toMatchObject({
        availableCents: null,
        synchronizedAt: "2026-10-12T11:59:55.000Z",
        availability: "STALE",
      });
    },
  );

  it("returns fresh actual provider funds independently of awaiting release and pending commitments", async () => {
    const { input, snapshot, getBalance } = fixture();
    snapshot.totals.pendingCommitmentsCents = 100_000;
    snapshot.totals.awaitingReleaseCents = 20_000;
    getBalance.mockResolvedValueOnce(observation({ balanceCents: 7_300 }));
    expect(await loadFinancialOverview(input)).toMatchObject({
      availableCents: 7_300,
      pendingCommitmentsCents: 100_000,
      awaitingReleaseCents: 20_000,
    });
  });

  it("does not count a card Pagar.me already released as both available and to be released", async () => {
    const { input, snapshot, getBalance } = fixture();
    // One credited card of R$ 11,80: the release check still says pending,
    // but the provider balance already includes it.
    snapshot.totals = {
      ...snapshot.totals,
      netReceivedCents: 1_180,
      awaitingReleaseCents: 0,
      pendingCommitmentsCents: 0,
      withdrawnCents: 0,
      refundedCents: 0,
      cardAwaitingReleaseCents: 1_180,
      nextRelease: { date: "2026-10-14", amountCents: 1_180 },
      allPendingSameDate: true,
    };
    getBalance.mockResolvedValueOnce(observation({ balanceCents: 1_180 }));
    const overview = await loadFinancialOverview(input);
    expect(overview.availableCents).toBe(1_180);
    expect(overview.cardAwaitingReleaseCents ?? 0).toBe(0);
    expect(overview.nextRelease ?? null).toBeNull();
    // A payable is released whole: a balance below it means it is still
    // held, never that a part of it was released.
    getBalance.mockResolvedValueOnce(observation({ balanceCents: 400 }));
    expect((await loadFinancialOverview(input)).cardAwaitingReleaseCents).toBe(
      1_180,
    );
  });

  it("shows only scheduled cards to be released and reports a ledger gap to operators", async () => {
    // demo-wedding, 2026-12-04: the ledger kept a 3-cent card shortfall
    // above the Pagar.me balance and the 2x card (R$ 10,00, still SCHEDULED
    // for 10:00) had already landed. "A liberar" showed R$ 0,03 of no card.
    const { input, snapshot, getBalance } = fixture();
    const reportBalanceGap = vi.fn(async () => {});
    input.reportBalanceGap = reportBalanceGap;
    snapshot.totals = {
      ...snapshot.totals,
      netReceivedCents: 3_000,
      awaitingReleaseCents: 0,
      pendingCommitmentsCents: 0,
      withdrawnCents: 1_000 + 367,
      refundedCents: 0,
      cardAwaitingReleaseCents: 1_000,
      nextRelease: { date: "2026-12-04", amountCents: 1_000 },
      allPendingSameDate: true,
      releaseSchedule: [{ date: "2026-12-04", cents: 1_000, card: true }],
    };
    getBalance.mockResolvedValueOnce(observation({ balanceCents: 1_630 }));
    const overview = await loadFinancialOverview(input);
    expect(overview.availableCents).toBe(1_630);
    expect(overview.cardAwaitingReleaseCents ?? 0).toBe(0);
    expect(overview).not.toHaveProperty("nextRelease");
    expect(reportBalanceGap).toHaveBeenCalledExactlyOnceWith(input.binding, {
      shortfallCents: 3,
      ledgerAvailableCents: 1_633,
      providerAvailableCents: 1_630,
      scheduledCardCents: 0,
    });
    // Still held: the 2x card stays to be released, the gap is the same.
    getBalance.mockResolvedValueOnce(observation({ balanceCents: 630 }));
    expect((await loadFinancialOverview(input)).cardAwaitingReleaseCents).toBe(
      1_000,
    );
    expect(reportBalanceGap).toHaveBeenLastCalledWith(input.binding, {
      shortfallCents: 3,
      ledgerAvailableCents: 633,
      providerAvailableCents: 630,
      scheduledCardCents: 1_000,
    });
  });

  it("reports no gap when Pagar.me holds at least what the ledger says", async () => {
    const { input, snapshot, getBalance } = fixture();
    const reportBalanceGap = vi.fn(async () => {});
    input.reportBalanceGap = reportBalanceGap;
    snapshot.totals = {
      ...snapshot.totals,
      netReceivedCents: 2_000,
      awaitingReleaseCents: 0,
      pendingCommitmentsCents: 0,
      withdrawnCents: 0,
      refundedCents: 0,
      cardAwaitingReleaseCents: 1_000,
      releaseSchedule: [{ date: "2026-10-20", cents: 1_000, card: true }],
    };
    // A card priced on the worst case nets the couple a few cents more.
    getBalance.mockResolvedValueOnce(observation({ balanceCents: 1_002 }));
    expect((await loadFinancialOverview(input)).cardAwaitingReleaseCents).toBe(
      1_000,
    );
    getBalance.mockResolvedValueOnce(observation({ balanceCents: 2_000 }));
    expect(
      (await loadFinancialOverview(input)).cardAwaitingReleaseCents ?? 0,
    ).toBe(0);
    // No gap: the caller closes an alert a previous gap opened.
    expect(reportBalanceGap.mock.calls).toEqual([
      [input.binding, null],
      [input.binding, null],
    ]);
  });

  it("caps the held releases at the card total the repository credited", async () => {
    const { input, snapshot, getBalance } = fixture();
    snapshot.totals = {
      ...snapshot.totals,
      netReceivedCents: 1_500,
      awaitingReleaseCents: 0,
      pendingCommitmentsCents: 0,
      withdrawnCents: 0,
      refundedCents: 0,
      // A payment's pending items sum above its credited net.
      cardAwaitingReleaseCents: 1_000,
      releaseSchedule: [
        { date: "2026-10-13", cents: 600, card: true },
        { date: "2026-10-20", cents: 600, card: true },
      ],
    };
    getBalance.mockResolvedValueOnce(observation({ balanceCents: 900 }));
    const overview = await loadFinancialOverview(input);
    expect(overview.cardAwaitingReleaseCents).toBe(600);
    expect(overview.nextRelease).toEqual({
      date: "2026-10-20",
      amountCents: 600,
    });
  });

  it("answers the overview when the gap report fails", async () => {
    const { input, snapshot, getBalance } = fixture();
    input.reportBalanceGap = vi.fn(async () => {
      throw new Error("alert store down");
    });
    snapshot.totals = {
      ...snapshot.totals,
      netReceivedCents: 1_000,
      awaitingReleaseCents: 0,
      pendingCommitmentsCents: 0,
      withdrawnCents: 0,
      refundedCents: 0,
    };
    getBalance.mockResolvedValueOnce(observation({ balanceCents: 900 }));
    expect(await loadFinancialOverview(input)).toMatchObject({
      availableCents: 900,
      availability: "CURRENT",
    });
  });

  it.each([
    // demo-wedding: the R$ 10,00 transfer is already out of R$ 16,30.
    { outstanding: undefined, available: 1_630 },
    // A R$ 10,00 withdrawal Pagar.me has not received is still inside it.
    { outstanding: 1_000, available: 630 },
    { outstanding: 2_000, available: 0 },
  ])(
    "shows as available the balance minus outstanding holds $outstanding",
    async ({ outstanding, available }) => {
      const { input, snapshot, getBalance } = fixture();
      snapshot.totals = {
        ...snapshot.totals,
        netReceivedCents: 2_630,
        awaitingReleaseCents: 0,
        pendingCommitmentsCents: 1_000,
        withdrawnCents: 0,
        refundedCents: 0,
        ...(outstanding === undefined
          ? {}
          : {
              unsentWithdrawalCents: outstanding,
              outstandingWithdrawalHoldCents: outstanding,
            }),
      };
      getBalance.mockResolvedValueOnce(observation({ balanceCents: 1_630 }));
      const overview = await loadFinancialOverview(input);
      expect(overview).toMatchObject({
        availableCents: available,
        availability: "CURRENT",
      });
      expect(overview).not.toHaveProperty("outstandingWithdrawalHoldCents");
    },
  );

  it("keeps held card money when a requested withdrawal is not yet debited by Pagar.me", async () => {
    const { input, snapshot, getBalance } = fixture();
    // R$ 100 available (Pix), R$ 50 card still held, R$ 100 withdrawal
    // REQUESTED: Pagar.me still reports the R$ 100 as available.
    snapshot.totals = {
      ...snapshot.totals,
      netReceivedCents: 15_000,
      awaitingReleaseCents: 0,
      pendingCommitmentsCents: 10_000,
      unsentWithdrawalCents: 10_000,
      withdrawnCents: 0,
      refundedCents: 0,
      cardAwaitingReleaseCents: 5_000,
      nextRelease: { date: "2026-10-20", amountCents: 5_000 },
      allPendingSameDate: true,
      releaseSchedule: [{ date: "2026-10-20", cents: 5_000, card: true }],
    };
    getBalance.mockResolvedValueOnce(observation({ balanceCents: 10_000 }));
    const overview = await loadFinancialOverview(input);
    expect(overview.cardAwaitingReleaseCents).toBe(5_000);
    expect(overview.nextRelease).toEqual({
      date: "2026-10-20",
      amountCents: 5_000,
    });
    expect(overview.allPendingSameDate).toBe(true);
    // Internal facts never reach the couple-facing contract.
    expect(overview).not.toHaveProperty("unsentWithdrawalCents");
    expect(overview).not.toHaveProperty("releaseSchedule");
  });

  it("drops the date and amount of a card Pagar.me already released from the next release", async () => {
    const { input, snapshot, getBalance } = fixture();
    // Two cards: R$ 10 due 13/10 (already in the balance, our check still
    // pending) and R$ 20 due 20/10; plus R$ 3 not yet credited on 25/10.
    snapshot.totals = {
      ...snapshot.totals,
      netReceivedCents: 3_000,
      awaitingReleaseCents: 300,
      pendingCommitmentsCents: 0,
      withdrawnCents: 0,
      refundedCents: 0,
      cardAwaitingReleaseCents: 3_000,
      nextRelease: { date: "2026-10-13", amountCents: 1_000 },
      allPendingSameDate: false,
      releaseSchedule: [
        { date: "2026-10-20", cents: 2_000, card: true },
        { date: "2026-10-13", cents: 1_000, card: true },
        { date: "2026-10-25", cents: 300, card: false },
      ],
    };
    getBalance.mockResolvedValueOnce(observation({ balanceCents: 1_000 }));
    const overview = await loadFinancialOverview(input);
    expect(overview.cardAwaitingReleaseCents).toBe(2_000);
    expect(overview.nextRelease).toEqual({
      date: "2026-10-20",
      amountCents: 2_000,
    });
    expect(overview.allPendingSameDate).toBe(false);
    // Only the uncredited payment remains once both cards are in the balance.
    getBalance.mockResolvedValueOnce(observation({ balanceCents: 3_000 }));
    const released = await loadFinancialOverview(input);
    expect(released.cardAwaitingReleaseCents ?? 0).toBe(0);
    expect(released.nextRelease).toEqual({
      date: "2026-10-25",
      amountCents: 300,
    });
    expect(released.allPendingSameDate).toBe(true);
  });

  it("treats the card total as one release when no schedule says which", async () => {
    const { input, snapshot, getBalance } = fixture();
    snapshot.totals = {
      ...snapshot.totals,
      netReceivedCents: 3_000,
      awaitingReleaseCents: 0,
      pendingCommitmentsCents: 0,
      withdrawnCents: 0,
      refundedCents: 0,
      cardAwaitingReleaseCents: 3_000,
      nextRelease: { date: "2026-10-13", amountCents: 1_000 },
      allPendingSameDate: false,
    };
    getBalance.mockResolvedValueOnce(observation({ balanceCents: 1_000 }));
    const overview = await loadFinancialOverview(input);
    expect(overview.cardAwaitingReleaseCents).toBe(3_000);
    expect(overview.nextRelease).toEqual({
      date: "2026-10-13",
      amountCents: 1_000,
    });
    getBalance.mockResolvedValueOnce(observation({ balanceCents: 2_500 }));
    const released = await loadFinancialOverview(input);
    expect(released.cardAwaitingReleaseCents ?? 0).toBe(0);
    expect(released).not.toHaveProperty("nextRelease");
    expect(released).not.toHaveProperty("allPendingSameDate");
  });

  it("marks stale fetched evidence with its actual timestamp and suppresses its amount", async () => {
    const { input, getBalance } = fixture();
    getBalance.mockResolvedValueOnce(
      observation({ observedAt: new Date("2026-10-12T11:58:59.999Z") }),
    );
    expect(await loadFinancialOverview(input)).toMatchObject({
      availableCents: null,
      synchronizedAt: "2026-10-12T11:58:59.999Z",
      availability: "STALE",
    });
  });

  it("accepts the exact injected freshness boundary", async () => {
    const { input, getBalance } = fixture();
    getBalance.mockResolvedValueOnce(
      observation({ observedAt: new Date("2026-10-12T11:59:00.000Z") }),
    );
    expect(await loadFinancialOverview(input)).toMatchObject({
      availableCents: 7_300,
      synchronizedAt: "2026-10-12T11:59:00.000Z",
      availability: "CURRENT",
    });
  });

  it("rechecks the clock after provider await so an observation that expired in flight cannot be CURRENT", async () => {
    const { input, getBalance } = fixture();
    let current = new Date(now);
    input.now = () => new Date(current);
    getBalance.mockImplementationOnce(async () => {
      current = new Date("2026-10-12T12:01:00.001Z");
      return observation();
    });
    expect(await loadFinancialOverview(input)).toMatchObject({
      availableCents: null,
      synchronizedAt: now.toISOString(),
      availability: "STALE",
    });
  });

  it.each([
    { source: "browser" },
    { provider: "OTHER" },
    { siteId: "other-site" },
    { accountBindingId: "other-local-account" },
    { accountReference: "other-remote-account" },
    { environment: "live" },
    { currency: "USD" },
    { balanceCents: undefined },
    { balanceCents: null },
    { balanceCents: -1 },
    { balanceCents: 1.5 },
    { balanceCents: 2_147_483_648 },
    { balanceCents: Number.NaN },
    { observedAt: new Date("invalid") },
    { observedAt: new Date(-8_640_000_000_000_000) },
    { observedAt: now.toISOString() },
    { observedAt: new Date(now.getTime() + 1) },
    { accessToken: "secret" },
  ])(
    "never marks malformed, future or foreign provider evidence current: %j",
    async (overrides) => {
      const { input, getBalance } = fixture();
      getBalance.mockResolvedValueOnce({ ...observation(), ...overrides });
      const result = await loadFinancialOverview(input);
      expect(result).toMatchObject({
        availableCents: null,
        synchronizedAt: null,
        availability: "UNKNOWN",
      });
      expect(financialOverviewSchema.safeParse(result).success).toBe(true);
    },
  );

  it("falls back only to a valid stored observation when the new provider observation has foreign scope", async () => {
    const { input, snapshot, getBalance } = fixture();
    snapshot.lastBalanceObservation = observation({
      observedAt: new Date("2026-10-12T11:57:00.000Z"),
    });
    getBalance.mockResolvedValueOnce(observation({ siteId: "other-site" }));
    expect(await loadFinancialOverview(input)).toMatchObject({
      availableCents: null,
      synchronizedAt: "2026-10-12T11:57:00.000Z",
      availability: "STALE",
    });
  });

  it("does not regress the last synchronization or expose an older amount when a fetched observation predates retained evidence", async () => {
    const { input, snapshot, getBalance } = fixture();
    snapshot.lastBalanceObservation = observation({
      observedAt: new Date("2026-10-12T11:59:55.000Z"),
    });
    getBalance.mockResolvedValueOnce(
      observation({
        observedAt: new Date("2026-10-12T11:59:50.000Z"),
        balanceCents: 1,
      }),
    );
    expect(await loadFinancialOverview(input)).toMatchObject({
      availableCents: null,
      synchronizedAt: "2026-10-12T11:59:55.000Z",
      availability: "STALE",
    });
  });

  it.each([
    { siteId: "foreign" },
    { accountBindingId: "foreign" },
    { accountReference: "foreign" },
    { environment: "live" },
    { source: "browser" },
    { currency: "USD" },
    { observedAt: new Date(now.getTime() + 1) },
    { observedAt: new Date("invalid") },
    { balanceCents: -1 },
    { private: "secret" },
  ])(
    "ignores an invalid retained observation without claiming synchronization: %j",
    async (overrides) => {
      const { input, snapshot, getBalance } = fixture();
      Object.assign(snapshot, {
        lastBalanceObservation: { ...observation(), ...overrides },
      });
      getBalance.mockResolvedValueOnce(null);
      expect(await loadFinancialOverview(input)).toMatchObject({
        availableCents: null,
        synchronizedAt: null,
        availability: "UNKNOWN",
      });
    },
  );

  it.each([
    null,
    { binding: { ...binding, siteId: "other-site" } },
    { binding: { ...binding, accountBindingId: "other-account" } },
    { binding: { ...binding, accountReference: "other-remote" } },
    { binding: { ...binding, environment: "live" } },
    { currency: "USD" },
    { observedAt: new Date("invalid") },
    { observedAt: new Date(now.getTime() + 1) },
    { lastBalanceObservation: undefined },
    { totals: { nominalReceivedCents: 1 } },
    { totals: { ...totals, pendingCommitmentsCents: undefined } },
    { totals: { ...totals, netReceivedCents: -1 } },
    { totals: { ...totals, processingCents: 0.5 } },
    { totals: { ...totals, refundedCents: 2_147_483_648 } },
    { totals: { ...totals, accountReference: "private" } },
    { credentials: "private" },
  ])(
    "rejects missing, foreign or incomplete stored totals without provider access: %j",
    async (overrides) => {
      const { input, snapshot, loadStoredTotals, getBalance } = fixture();
      loadStoredTotals.mockResolvedValueOnce(
        overrides === null ? null : { ...snapshot, ...overrides },
      );
      const error = await unavailable(loadFinancialOverview(input));
      expect(JSON.stringify(error)).not.toContain("private");
      expect(getBalance).not.toHaveBeenCalled();
    },
  );

  it("sanitizes repository failures and never fills missing totals with zeros", async () => {
    const { input, loadStoredTotals, getBalance } = fixture();
    loadStoredTotals.mockRejectedValueOnce(
      new Error("postgresql://user:secret@private; payer=private"),
    );
    const error = await unavailable(loadFinancialOverview(input));
    expect(String(error)).not.toMatch(/postgresql|secret|payer|private/);
    expect(getBalance).not.toHaveBeenCalled();
  });

  it.each([
    [
      "mode mismatch",
      (i: FinancialOverviewInput) => {
        i.mode = "live";
      },
    ],
    [
      "unknown mode",
      (i: FinancialOverviewInput) => {
        Object.assign(i, { mode: "browser" });
      },
    ],
    [
      "invalid identity",
      (i: FinancialOverviewInput) => {
        i.binding.siteId = "site/foreign";
      },
    ],
    [
      "unknown provider",
      (i: FinancialOverviewInput) => {
        Object.assign(i.binding, { provider: "OTHER" });
      },
    ],
    [
      "missing remote account",
      (i: FinancialOverviewInput) => {
        i.binding.accountReference = "";
      },
    ],
    [
      "extra account claim",
      (i: FinancialOverviewInput) => {
        Object.assign(i.binding, { approved: true });
      },
    ],
    [
      "zero freshness",
      (i: FinancialOverviewInput) => {
        i.freshnessMs = 0;
      },
    ],
    [
      "fractional freshness",
      (i: FinancialOverviewInput) => {
        i.freshnessMs = 0.5;
      },
    ],
    [
      "unbounded freshness",
      (i: FinancialOverviewInput) => {
        i.freshnessMs = 300_001;
      },
    ],
    [
      "invalid clock",
      (i: FinancialOverviewInput) => {
        i.now = () => new Date("invalid");
      },
    ],
  ])(
    "rejects unsafe server input before querying stored totals: %s",
    async (_name, change) => {
      const { input, loadStoredTotals, getBalance } = fixture();
      change(input);
      await unavailable(loadFinancialOverview(input));
      expect(loadStoredTotals).not.toHaveBeenCalled();
      expect(getBalance).not.toHaveBeenCalled();
    },
  );

  it("accepts live mode only with exact stored and observed live bindings", async () => {
    const { input, snapshot, getBalance } = fixture();
    input.mode = "live";
    input.binding.environment = "live";
    snapshot.binding.environment = "live";
    getBalance.mockResolvedValueOnce(observation({ environment: "live" }));
    expect(await loadFinancialOverview(input)).toMatchObject({
      mode: "live",
      availability: "CURRENT",
      availableCents: 7_300,
    });
  });

  it.each(["repository", "provider"])(
    "fails closed when the clock becomes invalid or rewinds after %s await",
    async (phase) => {
      for (const later of [new Date("invalid"), new Date(now.getTime() - 1)]) {
        const { input, snapshot, loadStoredTotals, getBalance } = fixture();
        let current = new Date(now);
        input.now = () => new Date(current);
        if (phase === "repository")
          loadStoredTotals.mockImplementationOnce(async () => {
            current = later;
            return snapshot;
          });
        else
          getBalance.mockImplementationOnce(async () => {
            current = later;
            return observation();
          });
        await unavailable(loadFinancialOverview(input));
      }
    },
  );

  it("captures scope, policy and complete stored totals across awaits", async () => {
    const { input, snapshot, loadStoredTotals, getBalance } = fixture();
    loadStoredTotals.mockImplementationOnce(async () => {
      input.binding.siteId = "foreign";
      input.mode = "live";
      input.freshnessMs = 300_001;
      return snapshot;
    });
    getBalance.mockImplementationOnce(async () => {
      snapshot.totals.netReceivedCents = -1;
      return observation();
    });
    expect(await loadFinancialOverview(input)).toMatchObject({
      siteId: "site-1",
      mode: "sandbox",
      netReceivedCents: 10_000,
      availability: "CURRENT",
    });
    expect(getBalance).toHaveBeenCalledExactlyOnceWith(binding);
  });
});
