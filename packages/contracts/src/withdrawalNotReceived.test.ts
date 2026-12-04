import { describe, expect, it } from "vitest";
import {
  type WithdrawalIntent,
  withdrawalIntentSchema,
  withdrawalNotReceivedResponseSchema,
} from "./index";

const processing: WithdrawalIntent = {
  id: "withdrawal-1",
  siteId: "site-1",
  amountCents: 10_000,
  feeCents: 367,
  netCents: 9_633,
  currency: "BRL",
  destinationVersion: 1,
  state: "PROCESSING",
  createdAt: "2026-12-04T12:00:00.000Z",
  updatedAt: "2026-12-04T12:00:00.000Z",
  mode: "live",
};
const report = {
  reportedAt: "2026-12-07T13:30:00.000Z",
  transferReference: "544417786",
};

describe("withdrawal not-received report contract", () => {
  it("carries the stored report on a processing withdrawal", () => {
    expect(
      withdrawalIntentSchema.parse({
        ...processing,
        notReceivedReport: report,
      }).notReceivedReport,
    ).toEqual(report);
    expect(
      withdrawalIntentSchema.safeParse({
        ...processing,
        notReceivedReport: { ...report, transferReference: null },
      }).success,
    ).toBe(true);
  });

  it.each(["COMPLETED", "FAILED", "CANCELLED", "UNKNOWN"] as const)(
    "refuses a report on a %s withdrawal",
    (state) => {
      expect(
        withdrawalIntentSchema.safeParse({
          ...processing,
          state,
          notReceivedReport: report,
        }).success,
      ).toBe(false);
    },
  );

  it("refuses extra or bank fields in the report", () => {
    expect(
      withdrawalIntentSchema.safeParse({
        ...processing,
        notReceivedReport: { ...report, bankAccount: "12345-6" },
      }).success,
    ).toBe(false);
  });

  it("answers the report of one withdrawal", () => {
    expect(
      withdrawalNotReceivedResponseSchema.parse({
        withdrawalId: "withdrawal-1",
        report,
      }),
    ).toEqual({ withdrawalId: "withdrawal-1", report });
    expect(
      withdrawalNotReceivedResponseSchema.safeParse({ report }).success,
    ).toBe(false);
  });
});
