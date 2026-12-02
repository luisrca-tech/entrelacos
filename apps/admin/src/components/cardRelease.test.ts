import type {
  FinancialOverview,
  GiftPurchaseHistoryPurchase,
} from "@entrelacos/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  formatCivilDate,
  releaseBadge,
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
    expect(awaiting("2026-12-03")).toBe(
      "Aguardando liberação · prevista até 03/12",
    );
    expect(awaiting("2026-12-02")).toBe(
      "Aguardando liberação · prevista até 02/12",
    );
    expect(awaiting("2026-11-30")).toBe("Aguardando liberação");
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
    ).toBe("Aguardando liberação · prevista até 04/01/2027");
  });

  it("says installments only when there is more than one", () => {
    expect(
      releasePill(
        {
          ...purchase,
          installmentCount: 6,
          settlement: {
            state: "DELAYED",
            expectedBy: "2026-11-03",
            installments: sixInstallments(2),
          },
        },
        today,
      ),
    ).toBe("Liberação em parcelas");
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
    ).toBe("A liberar · até 03/12");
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
    expect(delayed(2)).toBe("A liberar · próxima em 04/01/2027");
    expect(delayed(3)).toBe("A liberar · próxima em 01/02/2027");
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
    // Pagar.me already released R$ 7,00 of a card our check still holds.
    const value: FinancialOverview = {
      ...overview,
      nominalReceivedCents: 3180,
      netReceivedCents: 3180,
      awaitingReleaseCents: 300,
      cardAwaitingReleaseCents: 3180,
      availableCents: 700,
      nextRelease: { date: "2026-12-03", amountCents: 1180 },
      allPendingSameDate: false,
    };
    const flow = financialFlow(value);
    const awaiting = flow.segments.find(({ id }) => id === "awaiting");
    expect(toReleaseCents(value)).toBe(2780);
    expect(flow.toReleaseCents).toBe(2780);
    expect(awaiting?.cents).toBe(2780);
    expect(toReleaseLine(value, today)?.text).toContain("A liberar R$ 27,80");
  });

  it("states one date when every pending amount shares it", () => {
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
      text: "A liberar R$ 11,80 · previsto até 03/12",
      showDates: false,
    });
  });

  it("states only the next release when pending amounts have different dates", () => {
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
      text: "A liberar R$ 31,80 · próxima liberação R$ 11,80 em 04/01/2027",
      showDates: true,
    });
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
    ).toEqual({ text: "A liberar R$ 11,80", showDates: false });
    expect(toReleaseLine(overview, today)).toBeNull();
  });
});
