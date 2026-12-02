import { describe, expect, it } from "vitest";
import { cardReleaseStatus, latestPendingReleaseOn } from "./cardReleaseStatus";

// Captured Tuesday 2026-12-01 at 22:19 in Brasília (Wednesday 01:19 UTC):
// the São Paulo date stays Tuesday, so the release is expected Thursday.
const capturedAt = new Date("2026-12-02T01:19:00.000Z");

function stored(overrides: Record<string, unknown> = {}) {
  return {
    state: "SCHEDULED",
    expectedReleaseOn: "2026-12-03",
    releasedOn: null,
    installments: [],
    ...overrides,
  };
}

describe("couple-facing card release status", () => {
  it("maps SCHEDULED and ANTICIPATED to AWAITING_RELEASE with the stored date", () => {
    for (const state of ["SCHEDULED", "ANTICIPATED"])
      expect(cardReleaseStatus(stored({ state }), capturedAt)).toEqual({
        state: "AWAITING_RELEASE",
        expectedBy: "2026-12-03",
      });
  });

  it("maps RELEASED with its release date", () => {
    expect(
      cardReleaseStatus(
        stored({ state: "RELEASED", releasedOn: "2026-12-03" }),
        capturedAt,
      ),
    ).toEqual({
      state: "RELEASED",
      expectedBy: "2026-12-03",
      releasedOn: "2026-12-03",
    });
  });

  it("maps NOT_ANTICIPATED to DELAYED with one net amount per installment", () => {
    expect(
      cardReleaseStatus(
        stored({
          state: "NOT_ANTICIPATED",
          installments: [
            {
              installment: 2,
              amountCents: 1_700,
              anticipationFeeCents: 0,
              paymentOn: "2027-02-01",
              status: "waiting_funds",
            },
            {
              installment: 1,
              amountCents: 1_727,
              anticipationFeeCents: 27,
              paymentOn: "2027-01-04",
              status: "waiting_funds",
            },
          ],
        }),
        capturedAt,
      ),
    ).toEqual({
      state: "DELAYED",
      expectedBy: "2026-12-03",
      installments: [
        { installment: 1, recipientNetCents: 1_700, availableOn: "2027-01-04" },
        { installment: 2, recipientNetCents: 1_700, availableOn: "2027-02-01" },
      ],
    });
  });

  it("treats a V2 card without a check row as awaiting, computing the São Paulo date", () => {
    expect(cardReleaseStatus(null, capturedAt)).toEqual({
      state: "AWAITING_RELEASE",
      expectedBy: "2026-12-03",
    });
    // Friday capture: two business days later is Tuesday.
    expect(
      cardReleaseStatus(null, new Date("2026-12-04T15:00:00.000Z")),
    ).toEqual({ state: "AWAITING_RELEASE", expectedBy: "2026-12-08" });
  });

  it("drops malformed installments instead of hiding the purchase", () => {
    expect(
      cardReleaseStatus(
        stored({ state: "NOT_ANTICIPATED", installments: [{ amount: 1 }] }),
        capturedAt,
      ),
    ).toEqual({ state: "DELAYED", expectedBy: "2026-12-03" });
  });

  it("rejects an unknown stored state", () => {
    expect(() =>
      cardReleaseStatus(stored({ state: "PAID" }), capturedAt),
    ).toThrow();
  });

  it("gives the latest pending date, and none once released", () => {
    expect(
      latestPendingReleaseOn({
        state: "AWAITING_RELEASE",
        expectedBy: "2026-12-03",
      }),
    ).toBe("2026-12-03");
    expect(
      latestPendingReleaseOn({
        state: "DELAYED",
        expectedBy: "2026-12-03",
        installments: [
          { installment: 1, recipientNetCents: 1, availableOn: "2027-01-04" },
          { installment: 2, recipientNetCents: 1, availableOn: "2027-02-01" },
        ],
      }),
    ).toBe("2027-02-01");
    expect(
      latestPendingReleaseOn({
        state: "RELEASED",
        expectedBy: "2026-12-03",
        releasedOn: "2026-12-03",
      }),
    ).toBeNull();
  });
});
