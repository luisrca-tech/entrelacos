import { describe, expect, it } from "vitest";
import {
  cardReleaseStatus,
  nextReleaseSummary,
  pendingCardReleases,
} from "./cardReleaseStatus";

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
});

const installment = (
  n: number,
  paymentOn: string,
  status = "waiting_funds",
) => ({
  installment: n,
  amountCents: 197,
  anticipationFeeCents: 0,
  paymentOn,
  status,
});

describe("pending release amounts per payment", () => {
  it("gives one amount on the expected date for an anticipated card", () => {
    expect(pendingCardReleases(stored(), capturedAt, 1_180)).toEqual([
      { date: "2026-12-03", cents: 1_180 },
    ]);
    expect(pendingCardReleases(null, capturedAt, 1_180)).toEqual([
      { date: "2026-12-03", cents: 1_180 },
    ]);
  });

  it("gives one amount per unreleased installment of a non-anticipated card", () => {
    expect(
      pendingCardReleases(
        stored({
          state: "NOT_ANTICIPATED",
          installments: [
            installment(1, "2027-01-04", "paid"),
            installment(2, "2027-02-01"),
            installment(3, "2027-03-01"),
          ],
        }),
        capturedAt,
        591,
      ),
    ).toEqual([
      { date: "2027-02-01", cents: 197 },
      { date: "2027-03-01", cents: 197 },
    ]);
  });

  it("keeps the whole net on the expected date when installments are unknown", () => {
    expect(
      pendingCardReleases(
        stored({ state: "NOT_ANTICIPATED", installments: [] }),
        capturedAt,
        1_180,
      ),
    ).toEqual([{ date: "2026-12-03", cents: 1_180 }]);
  });

  it("has nothing pending once released", () => {
    expect(
      pendingCardReleases(
        stored({ state: "RELEASED", releasedOn: "2026-12-03" }),
        capturedAt,
        1_180,
      ),
    ).toEqual([]);
  });
});

describe("next release summary", () => {
  it("gives the single pending date when every amount shares it", () => {
    expect(
      nextReleaseSummary([
        { date: "2026-12-03", cents: 1_180 },
        { date: "2026-12-03", cents: 500 },
      ]),
    ).toEqual({
      nextRelease: { date: "2026-12-03", amountCents: 1_680 },
      allPendingSameDate: true,
    });
  });

  it("gives the earliest date and its amount for two cards on different dates", () => {
    expect(
      nextReleaseSummary([
        { date: "2026-12-08", cents: 2_000 },
        { date: "2026-12-03", cents: 1_180 },
      ]),
    ).toEqual({
      nextRelease: { date: "2026-12-03", amountCents: 1_180 },
      allPendingSameDate: false,
    });
  });

  it("mixes a delayed 6x card's installments with an anticipated card", () => {
    const delayed = pendingCardReleases(
      stored({
        state: "NOT_ANTICIPATED",
        installments: [
          installment(1, "2027-01-04"),
          installment(2, "2027-02-01"),
          installment(3, "2027-03-01"),
          installment(4, "2027-04-01"),
          installment(5, "2027-05-03"),
          { ...installment(6, "2027-06-01"), amountCents: 195 },
        ],
      }),
      capturedAt,
      1_180,
    );
    const anticipated = pendingCardReleases(stored(), capturedAt, 1_000);
    expect(nextReleaseSummary([...delayed, ...anticipated])).toEqual({
      nextRelease: { date: "2026-12-03", amountCents: 1_000 },
      allPendingSameDate: false,
    });
    // The delayed card alone releases a first installment in January.
    expect(nextReleaseSummary(delayed)).toEqual({
      nextRelease: { date: "2027-01-04", amountCents: 197 },
      allPendingSameDate: false,
    });
  });

  it("does not claim one date when some pending amount has no known date", () => {
    expect(
      nextReleaseSummary([
        { date: "2026-12-03", cents: 1_180 },
        { date: null, cents: 300 },
      ]),
    ).toEqual({
      nextRelease: { date: "2026-12-03", amountCents: 1_180 },
      allPendingSameDate: false,
    });
  });

  it("is null when nothing is pending or no date is known", () => {
    expect(nextReleaseSummary([])).toEqual({
      nextRelease: null,
      allPendingSameDate: false,
    });
    expect(nextReleaseSummary([{ date: null, cents: 300 }])).toEqual({
      nextRelease: null,
      allPendingSameDate: false,
    });
  });
});
