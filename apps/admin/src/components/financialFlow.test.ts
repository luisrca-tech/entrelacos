import type { FinancialOverview } from "@entrelacos/contracts";
import { describe, expect, it } from "vitest";
import { financialFlow, purchaseNetCents } from "./financialFlow";

const overview: FinancialOverview = {
  siteId: "site-1",
  currency: "BRL",
  nominalReceivedCents: 1000,
  netReceivedCents: 881,
  processingCents: 99,
  commissionCents: 20,
  awaitingReleaseCents: 52600,
  availableCents: 581,
  pendingCommitmentsCents: 0,
  withdrawnCents: 300,
  refundedCents: 0,
  synchronizedAt: "2026-11-04T09:31:00.000Z",
  availability: "CURRENT",
  mode: "sandbox",
};

describe("financial flow", () => {
  it("splits the tracked money into the overview segments", () => {
    const flow = financialFlow(overview);
    expect(flow.segments.map(({ id, cents }) => [id, cents])).toEqual([
      ["awaiting", 52600],
      ["fees", 119],
      ["withdrawn", 300],
      ["available", 581],
    ]);
    expect(flow.totalCents).toBe(53600);
    expect(flow.releasedGrossCents).toBe(1000);
    expect(flow.netForCoupleCents).toBe(53481);
  });
  it("shows a fee Pagar.me kept on a failed withdrawal apart from what was withdrawn", () => {
    // The only money that left: the fee of a failed transfer.
    const flow = financialFlow({
      ...overview,
      withdrawnCents: 367,
      keptWithdrawalFeeCents: 367,
    });
    expect(
      flow.segments.map(({ id, label, cents }) => [id, label, cents]),
    ).toEqual([
      ["awaiting", "A liberar", 52600],
      ["fees", "Taxas", 119],
      ["withdrawn", "Já sacado", 0],
      ["keptFee", "Tarifa de saque não devolvida", 367],
      ["available", "Disponível para saque", 514],
    ]);
    // The same money as before, only named apart.
    expect(flow.totalCents).toBe(
      financialFlow({ ...overview, withdrawnCents: 367 }).totalCents,
    );
  });
  it("keeps a transferred withdrawal and its fee in Já sacado beside a kept fee", () => {
    const flow = financialFlow({
      ...overview,
      withdrawnCents: 3_367,
      keptWithdrawalFeeCents: 367,
    });
    expect(
      flow.segments
        .filter(({ id }) => id === "withdrawn" || id === "keptFee")
        .map(({ id, cents }) => [id, cents]),
    ).toEqual([
      ["withdrawn", 3_000],
      ["keptFee", 367],
    ]);
  });
  it("adds pending withdrawals and refunds only when they exist", () => {
    const flow = financialFlow({
      ...overview,
      pendingCommitmentsCents: 200,
      refundedCents: 150,
    });
    expect(flow.segments.map(({ id }) => id)).toEqual([
      "awaiting",
      "fees",
      "withdrawn",
      "pending",
      "refunded",
      "available",
    ]);
  });
  it("never turns an unknown balance into zero", () => {
    for (const availability of ["STALE", "UNKNOWN"] as const) {
      const flow = financialFlow({
        ...overview,
        availability,
        availableCents: null,
        synchronizedAt: null,
      });
      expect(flow.availableCents).toBeNull();
      expect(flow.segments.map(({ id }) => id)).not.toContain("available");
      expect(flow.totalCents).toBe(53600);
    }
  });
});

describe("purchase net amount", () => {
  it("subtracts the quoted fees from what the guest paid", () => {
    expect(
      purchaseNetCents({
        nominalCents: 1000,
        commissionCents: 20,
        processingCents: 99,
        totalCents: 1119,
      }),
    ).toBe(1000);
    expect(
      purchaseNetCents({
        nominalCents: 55000,
        commissionCents: 1052,
        processingCents: 1348,
        feeAllocation: "RECIPIENT_DEDUCTED",
        totalCents: 55000,
      }),
    ).toBe(52600);
  });
});

it("keeps funded platform adjustments out of what guests paid", () => {
  const flow = financialFlow({
    ...overview,
    netReceivedCents: 1000,
    processingCents: 150,
    platformAdjustmentOwedCents: 25,
    platformAdjustmentFundedCents: 50,
  });
  expect(flow.releasedGrossCents).toBe(1120);
  expect(flow.netForCoupleCents).toBe(53625);
});

it("accounts for the installment surcharge in combined quoted fees", () => {
  expect(
    purchaseNetCents({
      nominalCents: 10000,
      commissionCents: 200,
      processingCents: 400,
      installmentSurchargeCents: 100,
      feeAllocation: "BUYER_GROSS_UP",
      totalCents: 10600,
    }),
  ).toBe(10000);
});

const sum = (flow: ReturnType<typeof financialFlow>) =>
  flow.segments.reduce((total, { cents }) => total + cents, 0);

describe("financial flow reconciliation", () => {
  const unconfirmedDev: FinancialOverview = {
    ...overview,
    nominalReceivedCents: 15000,
    netReceivedCents: 15000,
    processingCents: 2478,
    commissionCents: 300,
    awaitingReleaseCents: 0,
    availableCents: null,
    withdrawnCents: 0,
    synchronizedAt: null,
    availability: "UNKNOWN",
  };

  it("keeps the couple's unconfirmed balance in its own segment", () => {
    const flow = financialFlow(unconfirmedDev);
    expect(
      flow.segments.map(({ id, label, cents }) => [id, label, cents]),
    ).toEqual([
      ["fees", "Taxas", 2778],
      ["withdrawn", "Já sacado", 0],
      ["unconfirmed", "Saldo ainda não confirmado", 15000],
    ]);
    expect(flow.availableCents).toBeNull();
    expect(flow.releasedGrossCents).toBe(17778);
    expect(flow.totalCents).toBe(17778);
    expect(sum(flow)).toBe(17778);
  });

  it("subtracts withdrawals, holds and refunds from the unconfirmed balance", () => {
    const flow = financialFlow({
      ...unconfirmedDev,
      availability: "STALE",
      synchronizedAt: "2026-11-04T09:31:00.000Z",
      awaitingReleaseCents: 4000,
      withdrawnCents: 3000,
      pendingCommitmentsCents: 1000,
      refundedCents: 500,
    });
    expect(flow.segments.map(({ id, cents }) => [id, cents])).toEqual([
      ["awaiting", 4000],
      ["fees", 2778],
      ["withdrawn", 3000],
      ["pending", 1000],
      ["refunded", 500],
      ["unconfirmed", 10500],
    ]);
    expect(sum(flow)).toBe(flow.releasedGrossCents + 4000);
  });

  it("keeps the provider-confirmed balance when it is current", () => {
    const flow = financialFlow({
      ...unconfirmedDev,
      withdrawnCents: 3000,
      refundedCents: 500,
      availableCents: 11500,
      synchronizedAt: "2026-11-04T09:31:00.000Z",
      availability: "CURRENT",
    });
    expect(flow.segments.map(({ id }) => id)).toEqual([
      "fees",
      "withdrawn",
      "refunded",
      "available",
    ]);
    expect(flow.segments.at(-1)).toEqual({
      id: "available",
      label: "Disponível para saque",
      cents: 11500,
    });
    expect(flow.availableCents).toBe(11500);
    expect(sum(flow)).toBe(17778);
  });

  it("counts a funded platform adjustment as tracked money beyond the gifts", () => {
    const flow = financialFlow({
      ...unconfirmedDev,
      netReceivedCents: 15050,
      platformAdjustmentFundedCents: 50,
      platformAdjustmentOwedCents: 25,
    });
    expect(flow.releasedGrossCents).toBe(17778);
    expect(flow.segments.at(-1)).toMatchObject({
      id: "unconfirmed",
      cents: 15050,
    });
    expect(flow.totalCents).toBe(17828);
  });

  it("never shows a negative unconfirmed balance", () => {
    const flow = financialFlow({
      ...unconfirmedDev,
      withdrawnCents: 16000,
    });
    expect(flow.segments.find(({ id }) => id === "unconfirmed")?.cents).toBe(0);
  });

  it.each([
    ["UNKNOWN", {}],
    ["STALE", { withdrawnCents: 2000, refundedCents: 300 }],
    ["UNKNOWN", { pendingCommitmentsCents: 1200, awaitingReleaseCents: 900 }],
    [
      "STALE",
      {
        netReceivedCents: 15100,
        platformAdjustmentFundedCents: 100,
        withdrawnCents: 700,
      },
    ],
    ["CURRENT", { withdrawnCents: 2000, availableCents: 13000 }],
    [
      "CURRENT",
      {
        withdrawnCents: 2000,
        pendingCommitmentsCents: 1000,
        refundedCents: 500,
        awaitingReleaseCents: 800,
        availableCents: 11500,
      },
    ],
  ] as const)(
    "reconciles every segment to what guests paid plus funded adjustments (%s)",
    (availability, change) => {
      const value: FinancialOverview = {
        ...unconfirmedDev,
        ...change,
        availability,
        ...(availability === "CURRENT"
          ? { synchronizedAt: "2026-11-04T09:31:00.000Z" }
          : { availableCents: null }),
      };
      const flow = financialFlow(value);
      const expected =
        flow.releasedGrossCents +
        value.awaitingReleaseCents +
        (value.platformAdjustmentFundedCents ?? 0);
      expect(sum(flow)).toBe(expected);
      expect(flow.totalCents).toBe(expected);
    },
  );
});

describe("financial flow against the provider balance", () => {
  // Dev site: three credited gifts (17778 + 15525 + 15525 = 48828 gross,
  // 3828 fees, 45000 net) while Pagar.me still holds funds as waiting_funds.
  const devGifts: FinancialOverview = {
    ...overview,
    nominalReceivedCents: 45000,
    netReceivedCents: 45000,
    processingCents: 2928,
    commissionCents: 900,
    awaitingReleaseCents: 0,
    availableCents: 0,
    pendingCommitmentsCents: 0,
    withdrawnCents: 0,
    refundedCents: 0,
    availability: "CURRENT",
  };
  const rows = (flow: ReturnType<typeof financialFlow>) =>
    flow.segments.map(({ id, label, cents }) => [id, label, cents]);

  it("keeps the unconfirmed balance when the provider balance is not current (A)", () => {
    for (const availability of ["UNKNOWN", "STALE"] as const) {
      const flow = financialFlow({
        ...devGifts,
        availability,
        availableCents: null,
      });
      expect(rows(flow)).toEqual([
        ["fees", "Taxas", 3828],
        ["withdrawn", "Já sacado", 0],
        ["unconfirmed", "Saldo ainda não confirmado", 45000],
      ]);
      expect(flow.releasedGrossCents).toBe(48828);
      expect(flow.totalCents).toBe(48828);
      expect(sum(flow)).toBe(48828);
    }
  });

  it("splits the remainder into available and what is under review (B)", () => {
    const flow = financialFlow({ ...devGifts, availableCents: 16546 });
    expect(rows(flow)).toEqual([
      ["fees", "Taxas", 3828],
      ["withdrawn", "Já sacado", 0],
      ["available", "Disponível para saque", 16546],
      ["providerPending", "Em conferência", 28454],
    ]);
    expect(flow.availableCents).toBe(16546);
    expect(flow.totalCents).toBe(48828);
    expect(sum(flow)).toBe(48828);
  });

  it("shows the whole net under review when the provider reports none of it (C)", () => {
    const flow = financialFlow(devGifts);
    expect(rows(flow)).toEqual([
      ["fees", "Taxas", 3828],
      ["withdrawn", "Já sacado", 0],
      ["available", "Disponível para saque", 0],
      ["providerPending", "Em conferência", 45000],
    ]);
    expect(flow.availableCents).toBe(0);
    expect(flow.releasedGrossCents).toBe(48828);
    expect(flow.totalCents).toBe(48828);
    expect(sum(flow)).toBe(48828);
  });

  it("never shows a ledger gap as money Pagar.me will release", () => {
    // demo-wedding, 2026-12-04: the ledger is 3 cents above the balance and
    // no card is scheduled; the gap goes to operators, not to "A liberar".
    const flow = financialFlow({
      ...devGifts,
      nominalReceivedCents: 3000,
      netReceivedCents: 3000,
      withdrawnCents: 367,
      pendingCommitmentsCents: 1000,
      availableCents: 1630,
    });
    expect(flow.toReleaseCents).toBe(0);
    expect(rows(flow).slice(-2)).toEqual([
      ["available", "Disponível para saque", 1630],
      ["providerPending", "Em conferência", 3],
    ]);
  });

  it("subtracts withdrawals, holds and refunds before splitting the remainder", () => {
    const flow = financialFlow({
      ...devGifts,
      awaitingReleaseCents: 1000,
      withdrawnCents: 10000,
      pendingCommitmentsCents: 2000,
      refundedCents: 3000,
      availableCents: 5000,
    });
    expect(flow.segments.map(({ id, cents }) => [id, cents])).toEqual([
      ["awaiting", 1000],
      ["fees", 3828],
      ["withdrawn", 10000],
      ["pending", 2000],
      ["refunded", 3000],
      ["available", 5000],
      ["providerPending", 25000],
    ]);
    expect(sum(flow)).toBe(48828 + 1000);
  });

  it("moves a credited card still held by Pagar.me into the to-release segment without double counting", () => {
    // demo-botanico: one 1x card of R$ 11,80, credited, payable pending.
    const card: FinancialOverview = {
      ...devGifts,
      nominalReceivedCents: 1180,
      netReceivedCents: 1180,
      processingCents: 0,
      commissionCents: 0,
      awaitingReleaseCents: 0,
      cardAwaitingReleaseCents: 1180,
      nextRelease: { date: "2026-12-03", amountCents: 1180 },
      allPendingSameDate: true,
      availableCents: 0,
    };
    const flow = financialFlow(card);
    expect(rows(flow)).toEqual([
      ["awaiting", "A liberar", 1180],
      ["fees", "Taxas", 0],
      ["withdrawn", "Já sacado", 0],
      ["available", "Disponível para saque", 0],
    ]);
    expect(flow.totalCents).toBe(1180);
    expect(flow.toReleaseCents).toBe(1180);
    // Without a current balance the card stays in the to-release segment.
    const unknown = financialFlow({
      ...card,
      availability: "UNKNOWN",
      availableCents: null,
    });
    expect(unknown.segments.map(({ id, cents }) => [id, cents])).toEqual([
      ["awaiting", 1180],
      ["fees", 0],
      ["withdrawn", 0],
      ["unconfirmed", 0],
    ]);
    expect(unknown.totalCents).toBe(1180);
    // Once released, Pagar.me reports it as available instead.
    const released = financialFlow({
      ...card,
      cardAwaitingReleaseCents: 0,
      nextRelease: undefined,
      allPendingSameDate: undefined,
      availableCents: 1180,
    });
    expect(released.segments.map(({ id, cents }) => [id, cents])).toEqual([
      ["fees", 0],
      ["withdrawn", 0],
      ["available", 1180],
    ]);
    expect(released.totalCents).toBe(1180);
  });

  it("caps the available segment at the ledger remainder without hiding the real balance", () => {
    const flow = financialFlow({
      ...devGifts,
      withdrawnCents: 30000,
      availableCents: 20000,
    });
    expect(flow.segments.map(({ id, cents }) => [id, cents])).toEqual([
      ["fees", 3828],
      ["withdrawn", 30000],
      ["available", 15000],
    ]);
    expect(flow.availableCents).toBe(20000);
    expect(flow.totalCents).toBe(48828);
  });

  it.each([0, 16546, 45000, 60000])(
    "reconciles to the gross plus awaiting and funded adjustments (available %i)",
    (availableCents) => {
      const value: FinancialOverview = {
        ...devGifts,
        netReceivedCents: 45100,
        platformAdjustmentFundedCents: 100,
        awaitingReleaseCents: 700,
        withdrawnCents: 1200,
        availableCents,
      };
      const flow = financialFlow(value);
      const expected = flow.releasedGrossCents + 700 + 100;
      expect(flow.releasedGrossCents).toBe(48828);
      expect(sum(flow)).toBe(expected);
      expect(flow.totalCents).toBe(expected);
    },
  );
});
