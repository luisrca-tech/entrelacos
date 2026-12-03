import type {
  FinancialOverview,
  GiftPurchaseHistoryPurchase,
} from "@entrelacos/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  anticipationPending,
  anticipationPendingInstallments,
  formatCivilDate,
  releaseBadge,
  releaseCopy,
  releasePill,
  saoPauloToday,
  toReleaseCents,
  toReleaseLine,
} from "./cardRelease";
import { financialFlow } from "./financialFlow";

// "Today" in São Paulo, injected: never the real clock.
const today = "2026-12-02";

const overview: FinancialOverview = {
  siteId: "site-a",
  currency: "BRL",
  nominalReceivedCents: 1180,
  netReceivedCents: 1180,
  processingCents: 0,
  commissionCents: 0,
  awaitingReleaseCents: 0,
  availableCents: 0,
  pendingCommitmentsCents: 0,
  withdrawnCents: 0,
  refundedCents: 0,
  synchronizedAt: "2026-12-02T12:00:00.000Z",
  availability: "CURRENT",
  mode: "live",
};

const purchase: GiftPurchaseHistoryPurchase = {
  siteId: "site-a",
  mode: "live",
  orderId: "order-a",
  quoteId: "quote-a",
  giftId: "gift-a",
  titleSnapshot: "Presente",
  method: "CREDIT_CARD",
  currency: "BRL",
  purchasedAtMicros: "100",
  destinationVersion: 1,
  policyVersion: "p1",
  binding: "AVAILABLE",
  quoted: {
    nominalCents: 1180,
    commissionCents: 24,
    processingCents: 90,
    totalCents: 1294,
  },
};
const sixInstallments = (released: number) =>
  [
    "2026-11-04",
    "2026-12-01",
    "2027-01-04",
    "2027-02-01",
    "2027-03-01",
    "2027-04-01",
  ].map((availableOn, index) => ({
    installment: index + 1,
    recipientNetCents: index === 5 ? 195 : 197,
    availableOn,
    ...(index < released ? { released: true as const } : {}),
  }));

describe("civil release dates", () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    ["2026-12-03", "03/12"],
    ["2026-12-31", "31/12"],
    ["2027-01-04", "04/01/2027"],
    ["2025-12-30", "30/12/2025"],
  ])(
    "formats %s as %s, with the year only outside this year",
    (value, expected) => {
      expect(formatCivilDate(value, today)).toBe(expected);
    },
  );

  it("keeps the day in any runtime time zone", () => {
    for (const zone of ["America/Sao_Paulo", "UTC", "Pacific/Kiritimati"]) {
      vi.stubEnv("TZ", zone);
      expect(formatCivilDate("2026-03-01", today)).toBe("01/03");
    }
  });

  it("rejects anything but a YYYY-MM-DD civil date", () => {
    expect(() => formatCivilDate("2026-12-03T00:00:00Z", today)).toThrow();
    expect(() => formatCivilDate("2026-02-30", today)).toThrow();
  });

  it("reads today on the São Paulo calendar", () => {
    // 01:30 UTC on the 3rd is still the 2nd in São Paulo.
    expect(saoPauloToday(new Date("2026-12-03T01:30:00.000Z"))).toBe(
      "2026-12-02",
    );
  });
});

describe("release pill", () => {
  it("forecasts a future date and never a past one", () => {
    const awaiting = (expectedBy: string) =>
      releasePill(
        { ...purchase, settlement: { state: "AWAITING_RELEASE", expectedBy } },
        today,
      );
    // The same term and words as the table badge.
    expect(awaiting("2026-12-03")).toBe("A liberar · até\u00a003/12");
    expect(awaiting("2026-12-02")).toBe("A liberar · até\u00a002/12");
    expect(awaiting("2026-11-30")).toBe("A liberar");
  });

  it("dates a 1x card Pagar.me did not anticipate by its receivable", () => {
    expect(
      releasePill(
        {
          ...purchase,
          settlement: {
            state: "DELAYED",
            expectedBy: "2026-12-03",
            installments: [
              {
                installment: 1,
                recipientNetCents: 1180,
                availableOn: "2027-01-04",
              },
            ],
          },
        },
        today,
      ),
    ).toBe("A liberar · até\u00a004/01/2027");
  });

  it("says installments only when there is more than one, with the next upcoming date", () => {
    const delayed = (
      installments: ReturnType<typeof sixInstallments>,
      state: "DELAYED" | "AWAITING_RELEASE" = "DELAYED",
    ) =>
      releasePill(
        {
          ...purchase,
          installmentCount: 6,
          settlement: { state, expectedBy: "2026-11-03", installments },
        },
        today,
      );
    expect(delayed(sixInstallments(2))).toBe(
      "Liberação em parcelas · próxima em\u00a004/01/2027",
    );
    // Unpaid 04/11 and 01/12 are past: no forecast, the next future one is.
    expect(delayed(sixInstallments(0))).toBe(
      "Liberação em parcelas · próxima em\u00a004/01/2027",
    );
    // This year's date has no year.
    expect(
      delayed(
        sixInstallments(0).map((item, index) =>
          index === 2 ? { ...item, availableOn: "2026-12-30" } : item,
        ),
      ),
    ).toBe("Liberação em parcelas · próxima em\u00a030/12");
    // Nothing upcoming: no date at all.
    expect(
      delayed(
        sixInstallments(0).map((item) => ({
          ...item,
          availableOn: "2026-11-30",
        })),
      ),
    ).toBe("Liberação em parcelas");
    // Anticipated receivables on different dates are never "até <first date>".
    expect(delayed(sixInstallments(2), "AWAITING_RELEASE")).toBe(
      "Liberação em parcelas · próxima em\u00a004/01/2027",
    );
  });

  it("is available once every receivable with money is paid", () => {
    const paid = {
      ...purchase,
      settlement: {
        state: "DELAYED" as const,
        expectedBy: "2026-11-03",
        installments: [
          {
            installment: 1,
            recipientNetCents: 1180,
            availableOn: "2026-11-04",
            released: true as const,
          },
          // A zero-amount payable never holds anything.
          { installment: 2, recipientNetCents: 0, availableOn: "2026-12-30" },
        ],
      },
    };
    expect(releasePill(paid, today)).toBe("Disponível para saque");
    expect(releaseBadge(paid, today)).toBeNull();
  });

  it("does not repeat the release date once released", () => {
    expect(
      releasePill(
        {
          ...purchase,
          settlement: {
            state: "RELEASED",
            expectedBy: "2026-11-27",
            releasedOn: "2026-11-27",
          },
        },
        today,
      ),
    ).toBe("Disponível para saque");
  });
});

describe("per-gift release badge", () => {
  it("carries each gift's own date", () => {
    expect(
      releaseBadge(
        {
          ...purchase,
          settlement: { state: "AWAITING_RELEASE", expectedBy: "2026-12-03" },
        },
        today,
      ),
    ).toBe("A liberar · até\u00a003/12");
  });

  it("moves to the next unpaid installment once earlier ones are paid", () => {
    const delayed = (released: number) =>
      releaseBadge(
        {
          ...purchase,
          installmentCount: 6,
          settlement: {
            state: "DELAYED",
            expectedBy: "2026-11-03",
            installments: sixInstallments(released),
          },
        },
        today,
      );
    expect(delayed(2)).toBe("A liberar · próxima em\u00a004/01/2027");
    expect(delayed(3)).toBe("A liberar · próxima em\u00a001/02/2027");
  });

  it("drops a past date instead of forecasting it", () => {
    expect(
      releaseBadge(
        {
          ...purchase,
          settlement: { state: "AWAITING_RELEASE", expectedBy: "2026-11-30" },
        },
        today,
      ),
    ).toBe("A liberar");
  });

  it("has no badge once released or for Pix", () => {
    expect(
      releaseBadge(
        {
          ...purchase,
          settlement: {
            state: "RELEASED",
            expectedBy: "2026-12-03",
            releasedOn: "2026-12-03",
          },
        },
        today,
      ),
    ).toBeNull();
    expect(releaseBadge({ ...purchase, method: "PIX" }, today)).toBeNull();
  });
});

describe("card not yet confirmed by the release check", () => {
  // A 1x card captured 01/12: the API sends only the D+2 business days date
  // while the check is SCHEDULED, never the original 04/01/2027 receivable.
  const scheduled = {
    ...purchase,
    settlement: {
      state: "AWAITING_RELEASE" as const,
      expectedBy: "2026-12-03",
    },
  };

  it("is dated by the expected release before the deadline", () => {
    expect(releaseBadge(scheduled, "2026-12-02")).toBe(
      "A liberar · até\u00a003/12",
    );
    expect(releasePill(scheduled, "2026-12-02")).toBe(
      "A liberar · até\u00a003/12",
    );
    expect(anticipationPending(scheduled)).toBe(false);
  });

  it("has no date once the deadline passed while still unconfirmed", () => {
    expect(releaseBadge(scheduled, "2026-12-05")).toBe("A liberar");
    expect(releasePill(scheduled, "2026-12-05")).toBe("A liberar");
  });

  it("shows the long receivable date only once Pagar.me did not anticipate", () => {
    const notAnticipated = {
      ...purchase,
      settlement: {
        state: "DELAYED" as const,
        expectedBy: "2026-12-03",
        installments: [
          {
            installment: 1,
            recipientNetCents: 1000,
            availableOn: "2027-01-04",
          },
        ],
      },
    };
    expect(releaseBadge(notAnticipated, "2026-12-05")).toBe(
      "A liberar · até\u00a004/01/2027",
    );
    expect(anticipationPending(notAnticipated)).toBe(true);
    expect(releaseCopy.anticipation.pill).toBe("Antecipação pendente");
  });
});

describe("to-release line", () => {
  it("adds the credited card still held by Pagar.me to the uncredited amount", () => {
    expect(
      toReleaseCents({
        ...overview,
        nominalReceivedCents: 2180,
        netReceivedCents: 2180,
        awaitingReleaseCents: 500,
        cardAwaitingReleaseCents: 1180,
      }),
    ).toBe(1680);
    expect(toReleaseCents(overview)).toBe(0);
  });

  it("is one computation shared by the flow bar, the balance line and the totals", () => {
    // Pagar.me already released R$ 7,00 of a card our check still holds:
    // the API discounted it (the held figure it sends is 31,80 − 7,00).
    const value: FinancialOverview = {
      ...overview,
      nominalReceivedCents: 3180,
      netReceivedCents: 3180,
      awaitingReleaseCents: 300,
      cardAwaitingReleaseCents: 2480,
      availableCents: 700,
      nextRelease: { date: "2026-12-03", amountCents: 1180 },
      allPendingSameDate: false,
    };
    const flow = financialFlow(value);
    const awaiting = flow.segments.find(({ id }) => id === "awaiting");
    expect(toReleaseCents(value)).toBe(2780);
    expect(flow.toReleaseCents).toBe(2780);
    expect(awaiting?.cents).toBe(2780);
    expect(toReleaseLine(value, today)?.text).toContain(
      "A liberar R$\u00a027,80",
    );
  });

  it("keeps held card money while a requested withdrawal is not yet debited", () => {
    // R$ 100 available, R$ 50 card held, R$ 100 withdrawal REQUESTED.
    const value: FinancialOverview = {
      ...overview,
      nominalReceivedCents: 15000,
      netReceivedCents: 15000,
      pendingCommitmentsCents: 10000,
      cardAwaitingReleaseCents: 5000,
      availableCents: 10000,
      nextRelease: { date: "2026-12-20", amountCents: 5000 },
      allPendingSameDate: true,
    };
    expect(toReleaseCents(value)).toBe(5000);
    expect(toReleaseLine(value, today)).toEqual({
      text: "A liberar R$\u00a050,00",
      showDates: true,
    });
    expect(
      financialFlow(value).segments.map(({ id, cents }) => [id, cents]),
    ).toEqual([
      ["awaiting", 5000],
      ["fees", 0],
      ["withdrawn", 0],
      ["pending", 10000],
      ["available", 0],
    ]);
  });

  it("states no date for the total when every pending amount shares one, and links to each gift's date", () => {
    expect(
      toReleaseLine(
        {
          ...overview,
          cardAwaitingReleaseCents: 1180,
          nextRelease: { date: "2026-12-03", amountCents: 1180 },
          allPendingSameDate: true,
        },
        today,
      ),
    ).toEqual({
      text: "A liberar R$\u00a011,80",
      showDates: true,
    });
  });

  it("states no date for the total when pending amounts have different dates, and links to each gift's date", () => {
    expect(
      toReleaseLine(
        {
          ...overview,
          nominalReceivedCents: 3180,
          netReceivedCents: 3180,
          cardAwaitingReleaseCents: 3180,
          nextRelease: { date: "2027-01-04", amountCents: 1180 },
          allPendingSameDate: false,
        },
        today,
      ),
    ).toEqual({
      text: "A liberar R$\u00a031,80",
      showDates: true,
    });
  });

  it("does not link to dates when the only known date is already past", () => {
    expect(
      toReleaseLine(
        {
          ...overview,
          cardAwaitingReleaseCents: 1180,
          nextRelease: { date: "2026-12-01", amountCents: 1180 },
          allPendingSameDate: true,
        },
        today,
      ),
    ).toEqual({ text: "A liberar R$\u00a011,80", showDates: false });
  });

  it("shows only the amount when no date is known, and nothing at zero", () => {
    expect(
      toReleaseLine(
        {
          ...overview,
          nominalReceivedCents: 0,
          netReceivedCents: 0,
          awaitingReleaseCents: 1180,
        },
        today,
      ),
    ).toEqual({ text: "A liberar R$\u00a011,80", showDates: false });
    expect(toReleaseLine(overview, today)).toBeNull();
  });
});

describe("anticipation pending", () => {
  // Contract DELAYED is only ever a stored NOT_ANTICIPATED check.
  it("is shown for a card Pagar.me did not anticipate, 1x or in installments", () => {
    const oneX = {
      ...purchase,
      settlement: {
        state: "DELAYED" as const,
        expectedBy: "2026-12-03",
        installments: [
          {
            installment: 1,
            recipientNetCents: 1180,
            availableOn: "2027-01-04",
          },
        ],
      },
    };
    const sixX = {
      ...purchase,
      installmentCount: 6,
      settlement: {
        state: "DELAYED" as const,
        expectedBy: "2026-11-03",
        installments: sixInstallments(2),
      },
    };
    expect(anticipationPending(oneX)).toBe(true);
    expect(anticipationPending(sixX)).toBe(true);
    expect(anticipationPendingInstallments(oneX.settlement)).toBe(1);
    expect(anticipationPendingInstallments(sixX.settlement)).toBe(6);
    // Unknown receivables: one release.
    expect(
      anticipationPendingInstallments({
        state: "DELAYED",
        expectedBy: "2026-12-03",
      }),
    ).toBe(1);
  });

  it("is not shown while awaiting (scheduled or anticipated), released or Pix", () => {
    for (const settlement of [
      { state: "AWAITING_RELEASE" as const, expectedBy: "2026-12-03" },
      // Anticipated receivables on different dates reach here as awaiting.
      {
        state: "AWAITING_RELEASE" as const,
        expectedBy: "2026-11-03",
        installments: sixInstallments(0),
      },
      {
        state: "RELEASED" as const,
        expectedBy: "2026-12-03",
        releasedOn: "2026-12-03",
      },
    ])
      expect(anticipationPending({ ...purchase, settlement })).toBe(false);
    expect(anticipationPending({ ...purchase, method: "PIX" })).toBe(false);
  });

  it("is not shown once every receivable with money is paid", () => {
    expect(
      anticipationPending({
        ...purchase,
        settlement: {
          state: "DELAYED",
          expectedBy: "2026-11-03",
          installments: sixInstallments(6),
        },
      }),
    ).toBe(false);
  });
});
