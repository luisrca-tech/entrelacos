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
      expect(cardReleaseStatus(stored({ state }), capturedAt, 1_180)).toEqual({
        state: "AWAITING_RELEASE",
        expectedBy: "2026-12-03",
      });
  });

  it("maps RELEASED with its release date", () => {
    expect(
      cardReleaseStatus(
        stored({ state: "RELEASED", releasedOn: "2026-12-03" }),
        capturedAt,
        1_180,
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
        1_180,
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
    expect(cardReleaseStatus(null, capturedAt, 1_180)).toEqual({
      state: "AWAITING_RELEASE",
      expectedBy: "2026-12-03",
    });
    // Friday capture: two business days later is Tuesday.
    expect(
      cardReleaseStatus(null, new Date("2026-12-04T15:00:00.000Z"), 1_180),
    ).toEqual({ state: "AWAITING_RELEASE", expectedBy: "2026-12-08" });
  });

  it("drops malformed installments instead of hiding the purchase", () => {
    expect(
      cardReleaseStatus(
        stored({ state: "NOT_ANTICIPATED", installments: [{ amount: 1 }] }),
        capturedAt,
        1_180,
      ),
    ).toEqual({ state: "DELAYED", expectedBy: "2026-12-03" });
  });

  it("reaches the couple as DELAYED only from a stored NOT_ANTICIPATED check", () => {
    // The classifier's late-read phase is persisted as SCHEDULED (see
    // cardSettlementRepository outcome), so it stays AWAITING_RELEASE even
    // with the receivables it read.
    const late = stored({
      state: "SCHEDULED",
      installments: [
        {
          installment: 1,
          amountCents: 1_180,
          anticipationFeeCents: 0,
          paymentOn: "2027-01-04",
          status: "waiting_funds",
        },
      ],
    });
    expect(cardReleaseStatus(late, capturedAt, 1_180).state).toBe(
      "AWAITING_RELEASE",
    );
    expect(
      ["SCHEDULED", "ANTICIPATED", "RELEASED", "NOT_ANTICIPATED"]
        .map((state) =>
          cardReleaseStatus(
            stored({ state, releasedOn: "2026-12-03" }),
            capturedAt,
            1_180,
          ),
        )
        .filter((release) => release.state === "DELAYED").length,
    ).toBe(1);
    expect(
      cardReleaseStatus(stored({ state: "NOT_ANTICIPATED" }), capturedAt, 1_180)
        .state,
    ).toBe("DELAYED");
  });

  it("rejects an unknown stored state", () => {
    expect(() =>
      cardReleaseStatus(stored({ state: "PAID" }), capturedAt, 1_180),
    ).toThrow();
  });
});

describe("card release check stored as SCHEDULED", () => {
  const receivable = (
    n: number,
    paymentOn: string,
    status = "waiting_funds",
  ) => ({
    installment: n,
    amountCents: 1_027,
    anticipationFeeCents: 0,
    paymentOn,
    status,
  });

  it("ignores the receivables it read and keeps only the expected date", () => {
    // F7: a read before the anticipation stored the original 04/01/2027
    // receivable; until the check confirms, only D+2 business days holds.
    expect(
      cardReleaseStatus(
        stored({ installments: [receivable(1, "2027-01-04")] }),
        capturedAt,
        1_000,
      ),
    ).toEqual({ state: "AWAITING_RELEASE", expectedBy: "2026-12-03" });
  });

  it("ignores receivables on different dates or partly paid", () => {
    expect(
      cardReleaseStatus(
        stored({
          installments: [
            receivable(1, "2027-01-04", "paid"),
            receivable(2, "2027-02-01"),
          ],
        }),
        capturedAt,
        1_000,
      ),
    ).toEqual({ state: "AWAITING_RELEASE", expectedBy: "2026-12-03" });
  });

  it("keeps the receivables of ANTICIPATED and NOT_ANTICIPATED checks", () => {
    const installments = [
      receivable(1, "2026-12-03"),
      receivable(2, "2027-01-04"),
    ];
    for (const [state, couple] of [
      ["ANTICIPATED", "AWAITING_RELEASE"],
      ["NOT_ANTICIPATED", "DELAYED"],
    ] as const)
      expect(
        cardReleaseStatus(stored({ state, installments }), capturedAt, 2_054),
      ).toEqual({
        state: couple,
        expectedBy: "2026-12-03",
        installments: [
          {
            installment: 1,
            recipientNetCents: 1_027,
            availableOn: "2026-12-03",
          },
          {
            installment: 2,
            recipientNetCents: 1_027,
            availableOn: "2027-01-04",
          },
        ],
      });
  });
});

describe("anticipated card read with its receivables", () => {
  const anticipated = (overrides: Record<string, unknown> = {}) =>
    stored({
      state: "ANTICIPATED",
      installments: [1, 2].map((installment) => ({
        installment,
        amountCents: 605,
        anticipationFeeCents: 0,
        paymentOn: "2026-12-03",
        status: "waiting_funds",
      })),
      ...overrides,
    });

  it("shows the credited net on the one shared date, without installments", () => {
    // 2x of R$ 6,05 anticipated together; the couple was credited R$ 11,80.
    expect(cardReleaseStatus(anticipated(), capturedAt, 1_180)).toEqual({
      state: "AWAITING_RELEASE",
      expectedBy: "2026-12-03",
    });
    expect(
      pendingCardReleases(anticipated(), capturedAt, 1_180, "2026-12-02"),
    ).toEqual([{ date: "2026-12-03", cents: 1_180 }]);
  });

  it("keeps a single other date with the credited net", () => {
    const late = anticipated({
      installments: [
        {
          installment: 1,
          amountCents: 1_207,
          anticipationFeeCents: 0,
          paymentOn: "2026-12-04",
          status: "waiting_funds",
        },
      ],
    });
    expect(cardReleaseStatus(late, capturedAt, 1_180)).toEqual({
      state: "AWAITING_RELEASE",
      expectedBy: "2026-12-03",
      installments: [
        { installment: 1, recipientNetCents: 1_180, availableOn: "2026-12-04" },
      ],
    });
  });

  it("lists the receivables only when their dates differ", () => {
    const split = anticipated({
      installments: [
        {
          installment: 1,
          amountCents: 605,
          anticipationFeeCents: 0,
          paymentOn: "2026-12-03",
          status: "waiting_funds",
        },
        {
          installment: 2,
          amountCents: 605,
          anticipationFeeCents: 0,
          paymentOn: "2027-01-04",
          status: "waiting_funds",
        },
      ],
    });
    expect(cardReleaseStatus(split, capturedAt, 1_180).installments).toEqual([
      { installment: 1, recipientNetCents: 605, availableOn: "2026-12-03" },
      { installment: 2, recipientNetCents: 605, availableOn: "2027-01-04" },
    ]);
  });
});

// "Today" in São Paulo, injected: never the real clock.
const today = "2026-12-02";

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
    expect(pendingCardReleases(stored(), capturedAt, 1_180, today)).toEqual([
      { date: "2026-12-03", cents: 1_180 },
    ]);
    expect(pendingCardReleases(null, capturedAt, 1_180, today)).toEqual([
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
        today,
      ),
    ).toEqual([
      { date: "2027-02-01", cents: 197 },
      { date: "2027-03-01", cents: 197 },
    ]);
  });

  it("keeps a past date out of the forecast", () => {
    expect(
      pendingCardReleases(
        stored({ expectedReleaseOn: "2026-11-30" }),
        capturedAt,
        1_180,
        today,
      ),
    ).toEqual([{ date: null, cents: 1_180 }]);
    expect(
      pendingCardReleases(
        stored({
          state: "NOT_ANTICIPATED",
          installments: [
            installment(1, "2026-12-01"),
            installment(2, "2027-01-04"),
          ],
        }),
        capturedAt,
        394,
        today,
      ),
    ).toEqual([
      { date: null, cents: 197 },
      { date: "2027-01-04", cents: 197 },
    ]);
  });

  it("dates a check stored as SCHEDULED only by its expected date", () => {
    // Read before the anticipation: the original 04/01/2027 receivable is no
    // forecast until the check confirms the card was not anticipated.
    const scheduled = stored({
      installments: [{ ...installment(1, "2027-01-04"), amountCents: 1_027 }],
    });
    expect(pendingCardReleases(scheduled, capturedAt, 1_000, today)).toEqual([
      { date: "2026-12-03", cents: 1_000 },
    ]);
    // Six receivables a month apart: still one amount on the expected date.
    const sixX = stored({
      installments: [
        installment(1, "2027-01-04"),
        installment(2, "2027-02-01"),
        installment(3, "2027-03-01"),
        installment(4, "2027-04-01"),
        installment(5, "2027-05-03"),
        installment(6, "2027-06-01"),
      ],
    });
    expect(pendingCardReleases(sixX, capturedAt, 1_180, today)).toEqual([
      { date: "2026-12-03", cents: 1_180 },
    ]);
  });

  it("never counts more than the credited net", () => {
    // The payable may carry the anticipation on top of the couple net.
    expect(
      pendingCardReleases(
        stored({
          state: "NOT_ANTICIPATED",
          installments: [
            { ...installment(1, "2027-01-04"), amountCents: 1_207 },
          ],
        }),
        capturedAt,
        1_180,
        today,
      ),
    ).toEqual([{ date: "2027-01-04", cents: 1_180 }]);
  });

  it("adds nothing once every installment is paid", () => {
    expect(
      pendingCardReleases(
        stored({
          state: "NOT_ANTICIPATED",
          installments: [
            installment(1, "2026-11-04", "paid"),
            installment(2, "2026-12-01", "paid"),
          ],
        }),
        capturedAt,
        394,
        today,
      ),
    ).toEqual([]);
  });

  it("keeps the whole net on the expected date when installments are unknown", () => {
    expect(
      pendingCardReleases(
        stored({ state: "NOT_ANTICIPATED", installments: [] }),
        capturedAt,
        1_180,
        today,
      ),
    ).toEqual([{ date: "2026-12-03", cents: 1_180 }]);
  });

  it("has nothing pending once released", () => {
    expect(
      pendingCardReleases(
        stored({ state: "RELEASED", releasedOn: "2026-12-03" }),
        capturedAt,
        1_180,
        today,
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
      today,
    );
    const anticipated = pendingCardReleases(stored(), capturedAt, 1_000, today);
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
