import type { FinancialOverview } from "@entrelacos/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  formatCivilDate,
  releaseBadge,
  toReleaseCents,
  toReleaseLine,
} from "./cardRelease";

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

describe("civil release dates", () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    ["2026-12-03", "03/12"],
    ["2027-01-01", "01/01"],
    ["2026-12-31", "31/12"],
  ])("formats %s as %s without a time zone shift", (value, expected) => {
    expect(formatCivilDate(value)).toBe(expected);
  });

  it("keeps the day in any runtime time zone", () => {
    for (const zone of ["America/Sao_Paulo", "UTC", "Pacific/Kiritimati"]) {
      vi.stubEnv("TZ", zone);
      expect(formatCivilDate("2026-03-01")).toBe("01/03");
    }
  });

  it("rejects anything but a YYYY-MM-DD civil date", () => {
    expect(() => formatCivilDate("2026-12-03T00:00:00Z")).toThrow();
    expect(() => formatCivilDate("2026-02-30")).toThrow();
  });
});

describe("to-release line", () => {
  it("adds the credited card still held by Pagar.me to the uncredited amount", () => {
    expect(
      toReleaseCents({
        ...overview,
        awaitingReleaseCents: 500,
        cardAwaitingReleaseCents: 1180,
      }),
    ).toBe(1680);
    expect(toReleaseCents(overview)).toBe(0);
  });

  it("states one date when every pending amount shares it", () => {
    expect(
      toReleaseLine({
        ...overview,
        cardAwaitingReleaseCents: 1180,
        nextRelease: { date: "2026-12-03", amountCents: 1180 },
        allPendingSameDate: true,
      }),
    ).toEqual({
      text: "A liberar R$\u00a011,80 · previsto até 03/12",
      showDates: false,
    });
  });

  it("states only the next release when pending amounts have different dates", () => {
    expect(
      toReleaseLine({
        ...overview,
        cardAwaitingReleaseCents: 3180,
        nextRelease: { date: "2026-12-03", amountCents: 1180 },
        allPendingSameDate: false,
      }),
    ).toEqual({
      text: "A liberar R$\u00a031,80 · próxima liberação R$\u00a011,80 em 03/12",
      showDates: true,
    });
  });

  it("shows only the amount when no date is known, and nothing at zero", () => {
    expect(toReleaseLine({ ...overview, awaitingReleaseCents: 1180 })).toEqual({
      text: "A liberar R$\u00a011,80",
      showDates: false,
    });
    expect(toReleaseLine(overview)).toBeNull();
  });
});

describe("per-gift release badge", () => {
  const purchase = {
    siteId: "site-a",
    mode: "live" as const,
    orderId: "order-a",
    quoteId: "quote-a",
    giftId: "gift-a",
    titleSnapshot: "Presente",
    method: "CREDIT_CARD" as const,
    currency: "BRL" as const,
    purchasedAtMicros: "100",
    destinationVersion: 1,
    policyVersion: "p1",
    binding: "AVAILABLE" as const,
    quoted: {
      nominalCents: 1180,
      commissionCents: 24,
      processingCents: 90,
      totalCents: 1294,
    },
  };

  it("carries each gift's own date", () => {
    expect(
      releaseBadge({
        ...purchase,
        settlement: { state: "AWAITING_RELEASE", expectedBy: "2026-12-03" },
      }),
    ).toBe("A liberar · até 03/12");
    expect(
      releaseBadge({
        ...purchase,
        settlement: {
          state: "DELAYED",
          expectedBy: "2026-12-03",
          installments: [
            {
              installment: 1,
              recipientNetCents: 197,
              availableOn: "2027-01-04",
              released: true,
            },
            {
              installment: 2,
              recipientNetCents: 197,
              availableOn: "2027-02-01",
            },
          ],
        },
      }),
    ).toBe("A liberar · próxima em 01/02");
  });

  it("has no badge once released or for Pix", () => {
    expect(
      releaseBadge({
        ...purchase,
        settlement: {
          state: "RELEASED",
          expectedBy: "2026-12-03",
          releasedOn: "2026-12-03",
        },
      }),
    ).toBeNull();
    expect(releaseBadge({ ...purchase, method: "PIX" })).toBeNull();
  });
});
